import mongoose from 'mongoose';

const VariantSchema = new mongoose.Schema(
  {
    color: { type: String, default: '' },
    colorHex: { type: String, default: '#000000' },
    images: [{ type: String }],
    price: { type: Number, required: true },
    compareAtPrice: { type: Number, default: 0 },

    // Sizes are OPTIONAL. If this array is empty, the variant has no sizes
    // (sarees, dupattas, some jewellery...) and `stock` below is used.
    sizes: [
      {
        size: { type: String, required: true },
        stock: { type: Number, default: 0 },
        price: { type: Number, default: 0 }, // 0 = use variant price
        sku: { type: String }
      }
    ],

    // Stock for variants WITHOUT sizes. Ignored when `sizes` has entries.
    stock: { type: Number, default: 0 }
  },
  { _id: true }
);

// A single named add-on option (e.g. "Cotton Palazzo", "Bandhani Shawl").
// `price` is an ADDITIONAL amount added on top of the variant price when
// this option is picked — not a standalone price.
const AddonOptionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    image: { type: String, default: '' },
    price: { type: Number, default: 0 },
    stock: { type: Number, default: 0 },
    sku: { type: String, default: '' }
  },
  { _id: true }
);

const ProductSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    sku: { type: String, required: true, unique: true, trim: true, uppercase: true },
    description: { type: String, default: '' },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    fabric: { type: String, default: '' },
    tags: [{ type: String }],
    variants: [VariantSchema],

    // One or more optional size chart images. If empty, the storefront
    // falls back to this product's category.sizeChart instead.
    sizeChart: [{ type: String }],

    // One or more optional product videos. Shown on the storefront PDP below
    // the image gallery. Uploaded through the same /api/upload endpoint as
    // images — Cloudinary's resource_type: 'auto' stores it as a video asset.
    videos: [{ type: String }],

    // Product-level (not per-variant) sleeve/zip options.
    sleeveOptions: [{ type: String, enum: ['Full Sleeve', 'Half Sleeve', 'Elbow Sleeve', 'Sleeveless'] }],
    zipOptions: [{ type: String, enum: ['With Zip', 'Without Zip'] }],

    // Optional add-ons — customer picks at most one of each (or none).
    pantOptions: [AddonOptionSchema],
    shawlOptions: [AddonOptionSchema],

    // When true, the storefront shows a highlighted "Ready to Ship" badge
    // below the product title.
    isReadyToShip: { type: Boolean, default: false },

    weight: { type: Number, default: 0, min: 0 }, // grams per piece
    basePrice: { type: Number, required: true }, // used for listing/sorting
    rating: { type: Number, default: 0 },
    reviewCount: { type: Number, default: 0 },
    isBestSeller: { type: Boolean, default: false },
    isTopSeller: { type: Boolean, default: false },
    isActiveSeller: { type: Boolean, default: true },
    isFeatured: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    soldCount: { type: Number, default: 0 },
    seoTitle: String,
    seoDescription: String
  },
  { timestamps: true }
);

ProductSchema.index({ name: 'text', description: 'text', tags: 'text' });

export default mongoose.models.Product || mongoose.model('Product', ProductSchema);