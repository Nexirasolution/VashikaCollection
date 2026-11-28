// Sizes are optional on a variant. Drop blank size rows, and when no sizes
// remain keep the variant-level `stock`; when sizes exist, stock is per size
// and the variant-level stock is zeroed so it can't be double counted.
export function normalizeVariants(variants) {
  if (!Array.isArray(variants)) return variants;
  return variants.map((v) => {
    const sizes = (Array.isArray(v.sizes) ? v.sizes : [])
      .filter((s) => s?.size && String(s.size).trim())
      .map((s) => ({ ...s, size: String(s.size).trim(), stock: Number(s.stock) || 0 }));
    return {
      ...v,
      sizes,
      stock: sizes.length ? 0 : Math.max(0, Number(v.stock) || 0),
    };
  });
}