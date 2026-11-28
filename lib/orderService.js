import crypto from 'crypto';
import Order from '@/models/Order';
import Product from '@/models/Product';
import Coupon from '@/models/Coupon';
import { genOrderNumber } from '@/lib/utils';
import { buildOrderItemsAndTotals, OrderError } from '@/lib/orderCalc';

// Deducts stock for one variant line.
// - size given: decrement that size (same behaviour as before).
// - no size: take stock from the variant's sizes in order until `qty`
//   is covered, so no single size is pushed below zero.
// soldCount is incremented once per line either way.
async function deductVariantStock(productId, variantId, size, qty) {
  if (size) {
    await Product.updateOne(
      { _id: productId, 'variants._id': variantId, 'variants.sizes.size': size },
      { $inc: { 'variants.$[v].sizes.$[s].stock': -qty, soldCount: qty } },
      { arrayFilters: [{ 'v._id': variantId }, { 's.size': size }] }
    );
    return;
  }

  const product = await Product.findById(productId).select('variants').lean();
  const variant = product?.variants?.find((v) => String(v._id) === String(variantId));

  let remaining = qty;
  for (const s of variant?.sizes || []) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, s.stock || 0);
    if (take <= 0) continue;
    await Product.updateOne(
      { _id: productId, 'variants._id': variantId },
      { $inc: { 'variants.$[v].sizes.$[s].stock': -take } },
      { arrayFilters: [{ 'v._id': variantId }, { 's.size': s.size }] }
    );
    remaining -= take;
  }

  await Product.updateOne({ _id: productId }, { $inc: { soldCount: qty } });
}

// Shared by both the client-side "fast path" (/api/orders) and the
// Razorpay webhook. Idempotent on razorpayOrderId — whichever caller
// runs first creates the order; the other gets the existing one back.
//
// opts.skipSignatureVerification: true when called from the webhook,
// which is already authenticated via the webhook's own HMAC signature
// (see /api/payment/webhook) rather than the order/payment signature
// pair Razorpay hands to the browser.
export async function createOrderIdempotent(payload, opts = {}) {
  const {
    items, customer, shippingAddress, couponCode, paymentMethod,
    razorpayOrderId, razorpayPaymentId, razorpaySignature
  } = payload;

  if (!items?.length) throw new OrderError('Cart is empty');
  if (!customer?.name || !customer?.phone) throw new OrderError('Name and phone are required');

  if (razorpayOrderId) {
    const existing = await Order.findOne({ razorpayOrderId });
    if (existing) return { order: existing, created: false };
  }

  if (paymentMethod === 'razorpay') {
    if (!razorpayOrderId || !razorpayPaymentId) {
      throw new OrderError('Missing Razorpay payment identifiers');
    }
    if (!opts.skipSignatureVerification) {
      if (!razorpaySignature) throw new OrderError('Missing payment verification data');
      const expected = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '')
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');
      if (expected !== razorpaySignature) throw new OrderError('Payment verification failed');
    }
  }

  const { orderItems, stockUpdateItems, subtotal, discount, appliedCoupon, shippingFee, total } =
    await buildOrderItemsAndTotals(items, couponCode);

  let order;
  try {
    order = await Order.create({
      orderNumber: genOrderNumber(),
      items: orderItems,
      customer,
      shippingAddress,
      subtotal,
      discount,
      couponCode: appliedCoupon,
      shippingFee,
      total,
      paymentMethod: paymentMethod || 'cod',
      paymentStatus: paymentMethod === 'razorpay' ? 'paid' : 'pending',
      razorpayOrderId,
      razorpayPaymentId
    });
  } catch (err) {
    // Race: client path and webhook both tried to create the same order
    // at the same instant. The unique index on razorpayOrderId rejects
    // the loser — treat that as "already created" rather than an error.
    if (err.code === 11000 && razorpayOrderId) {
      const existing = await Order.findOne({ razorpayOrderId });
      if (existing) return { order: existing, created: false };
    }
    throw err;
  }

  if (appliedCoupon) {
    await Coupon.updateOne({ code: appliedCoupon }, { $inc: { usedCount: 1 } });
  }

  for (const entry of stockUpdateItems) {
    if (entry.isCombo) {
      for (const sub of entry.comboProducts) {
        await deductVariantStock(sub.product, sub.variantId, sub.size, entry.qty);
      }
      continue;
    }

    await deductVariantStock(entry.productId, entry.variantId, entry.size, entry.qty);

    // Pant/shawl stock lives on the product document itself (not nested
    // under a variant), so each is decremented with its own targeted
    // update, only when that add-on was actually selected on this line.
    if (entry.pantOptionId) {
      await Product.updateOne(
        { _id: entry.productId, 'pantOptions._id': entry.pantOptionId },
        { $inc: { 'pantOptions.$.stock': -entry.qty } }
      );
    }
    if (entry.shawlOptionId) {
      await Product.updateOne(
        { _id: entry.productId, 'shawlOptions._id': entry.shawlOptionId },
        { $inc: { 'shawlOptions.$.stock': -entry.qty } }
      );
    }
  }

  return { order, created: true };
}