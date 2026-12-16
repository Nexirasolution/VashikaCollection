import mongoose from 'mongoose';
import Product from '@/models/Product';
import Combo from '@/models/Combo';

// Total cart weight in grams. Products with no weight use the fallback.
export async function getCartWeight(items, fallback) {
  const valid = (id) => mongoose.Types.ObjectId.isValid(id);
  const lines = [];
  for (const i of items || []) {
    const qty = Math.max(0, Number(i.qty) || 0);
    if (i.isCombo && valid(i.comboId)) {
      const combo = await Combo.findById(i.comboId).lean();
      for (const sub of combo?.products || []) lines.push({ id: String(sub.product), qty });
    } else if (valid(i.productId)) {
      lines.push({ id: String(i.productId), qty });
    }
  }
  const products = await Product.find({ _id: { $in: lines.map((l) => l.id) } }).select('weight').lean();
  const weights = new Map(products.map((p) => [String(p._id), p.weight]));
  return lines.reduce((sum, l) => sum + l.qty * (weights.get(l.id) || Number(fallback) || 0), 0);
}
