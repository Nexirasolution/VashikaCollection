export function getSizePrice(variant, size) {
  const entry = variant?.sizes?.find((s) => s.size === size);
  return Number(entry?.price) > 0 ? Number(entry.price) : Number(variant?.price) || 0;
}
