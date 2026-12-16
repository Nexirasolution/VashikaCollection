import { NextResponse } from 'next/server';
import { dbConnect } from '@/lib/mongodb';
import Product from '@/models/Product';
import Category from '@/models/Category';
import slugify from 'slugify';
import { requireAdmin } from '@/lib/apiAuth';

// POST /api/products/bulk
// body: {
//   category, skuPrefix, description, fabric,
//   price, compareAtPrice,
//   sizes: [{ size, stock, price }] // OPTIONAL; price 0/blank = use `price`
//   stock: number                   // used ONLY when `sizes` is empty
//   images: [url, ...], tags, isReadyToShip, sizeChart: [url, ...],
//   sleeveOptions: [...], zipOptions: [...]
// }
// Creates ONE product per image. Title comes from the category name + number,
// SKU from the admin-typed code + number. Pant/Shawl add-ons are set later on
// each product's edit page.
export const POST = requireAdmin(async (req) => {
  try {
    await dbConnect();
    const body = await req.json();

    const {
      category,
      skuPrefix,
      description = '',
      fabric = '',
      price,
      compareAtPrice = 0,
      sizes = [],
      stock,
      images = [],
      tags = [],
      isReadyToShip = false,
      sizeChart = [],
      sleeveOptions = [],
      zipOptions = [],
      weight,
    } = body;

    if (!category) {
      return NextResponse.json({ error: 'Category is required' }, { status: 400 });
    }
    if (!skuPrefix?.trim()) {
      return NextResponse.json({ error: 'SKU code is required' }, { status: 400 });
    }
    if (!Array.isArray(images) || images.length === 0) {
      return NextResponse.json({ error: 'At least one image is required' }, { status: 400 });
    }
    if (!price || Number(price) <= 0) {
      return NextResponse.json({ error: 'Price is required' }, { status: 400 });
    }

    if (!(Number(weight) > 0)) {
      return NextResponse.json({ error: 'Weight per piece is required' }, { status: 400 });
    }

    // Sizes are OPTIONAL. Keep only rows that actually have a size name.
    const sizeEntries = (Array.isArray(sizes) ? sizes : [])
      .filter((s) => s?.size && String(s.size).trim())
      .map((s) => ({
        size: String(s.size).trim(),
        stock: Number(s.stock) || 0,
        price: Math.max(0, Number(s.price) || 0), // 0 = use variant price
      }));

    // With no sizes, a plain stock number is required instead.
    let variantStock = 0;
    if (sizeEntries.length === 0) {
      const parsed = Number(stock);
      if (stock === undefined || stock === null || stock === '' || Number.isNaN(parsed) || parsed < 0) {
        return NextResponse.json(
          { error: 'Enter stock for at least one size, or a plain stock quantity if the product has no sizes' },
          { status: 400 }
        );
      }
      variantStock = parsed;
    }

    // Listing/sorting price: the cheapest price a customer can actually pay.
    const basePrice = sizeEntries.length
      ? Math.min(...sizeEntries.map((s) => s.price || Number(price)))
      : Number(price);

    // Accept either an array of image URLs or a single legacy string.
    const sizeChartImages = Array.isArray(sizeChart)
      ? sizeChart.filter(Boolean)
      : (sizeChart ? [sizeChart] : []);

    // Validate sleeve/zip options against the schema's allowed enum values.
    const ALLOWED_SLEEVE = ['Full Sleeve', 'Half Sleeve', 'Elbow Sleeve', 'Sleeveless'];
    const ALLOWED_ZIP = ['With Zip', 'Without Zip'];
    const sleeveOptionsClean = Array.isArray(sleeveOptions)
      ? sleeveOptions.filter((s) => ALLOWED_SLEEVE.includes(s))
      : [];
    const zipOptionsClean = Array.isArray(zipOptions)
      ? zipOptions.filter((z) => ALLOWED_ZIP.includes(z))
      : [];

    const cat = await Category.findById(category);
    if (!cat) return NextResponse.json({ error: 'Category not found' }, { status: 404 });

    // Title code: derived from the category name
    const titleCode = (cat.name || 'PRODUCT')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!titleCode) {
      return NextResponse.json(
        { error: 'Category name must contain letters/numbers to generate a title' },
        { status: 400 }
      );
    }

    // SKU code: admin-typed short code, e.g. "MT"
    const skuCode = skuPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!skuCode) {
      return NextResponse.json({ error: 'SKU code must contain letters/numbers' }, { status: 400 });
    }

    // Continue title numbering from the highest existing TITLECODE### in this category
    const existingTitles = await Product.find({
      category: cat._id,
      name: { $regex: `^${titleCode}\\d+$`, $options: 'i' },
    }).select('name');

    let maxTitleNum = 0;
    const titleNumRe = new RegExp(`^${titleCode}(\\d+)$`, 'i');
    for (const p of existingTitles) {
      const match = p.name.match(titleNumRe);
      if (match) maxTitleNum = Math.max(maxTitleNum, parseInt(match[1], 10));
    }

    // Continue SKU numbering from the highest existing SKUCODE### (global)
    const existingSkus = await Product.find({
      sku: { $regex: `^${skuCode}\\d+$`, $options: 'i' },
    }).select('sku');

    let maxSkuNum = 0;
    const skuNumRe = new RegExp(`^${skuCode}(\\d+)$`, 'i');
    for (const p of existingSkus) {
      const match = p.sku?.match(skuNumRe);
      if (match) maxSkuNum = Math.max(maxSkuNum, parseInt(match[1], 10));
    }

    const created = [];
    const errors = [];

    for (let i = 0; i < images.length; i++) {
      const titleNum = maxTitleNum + i + 1;
      const name = `${titleCode}${String(titleNum).padStart(3, '0')}`;
      const slug = slugify(name, { lower: true });

      const skuNum = maxSkuNum + i + 1;
      const sku = `${skuCode}${String(skuNum).padStart(3, '0')}`;

      try {
        const slugTaken = await Product.findOne({ slug });
        if (slugTaken) {
          errors.push({ name, error: 'A product with this generated name/slug already exists — skipped' });
          continue;
        }

        const skuTaken = await Product.findOne({ sku });
        if (skuTaken) {
          errors.push({ name, error: `Generated SKU ${sku} already exists — skipped` });
          continue;
        }

        const variant = {
          color: '',
          colorHex: '#000000',
          images: [images[i]],
          price: Number(price),
          compareAtPrice: Number(compareAtPrice) || 0,
          sizes: sizeEntries.map((s) => ({ ...s })), // [] when the product has no sizes
          stock: sizeEntries.length ? 0 : variantStock,
        };

        const product = await Product.create({
          name,
          slug,
          sku,
          description,
          category: cat._id,
          fabric,
          tags,
          variants: [variant],
          basePrice,
          isReadyToShip: !!isReadyToShip,
          sizeChart: sizeChartImages,
          sleeveOptions: sleeveOptionsClean,
          zipOptions: zipOptionsClean,
          weight: Number(weight),
        });

        created.push({ id: product._id, name: product.name, sku: product.sku });
      } catch (err) {
        errors.push({ name, error: err.message });
      }
    }

    return NextResponse.json(
      { createdCount: created.length, created, errors },
      { status: created.length ? 201 : 400 }
    );
  } catch (err) {
    console.error('POST /api/products/bulk error:', err);
    return NextResponse.json({ error: err.message || 'Bulk upload failed' }, { status: 500 });
  }
});