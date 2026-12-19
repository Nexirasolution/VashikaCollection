// Accepts an old URL string OR the new { base, blurDataURL, width, height } object.
export function imgSrc(i) {
  if (!i) return '';
  return typeof i === 'string' ? i : i.base || i.url || '';
}

// Spread onto <Image>. Adds the blur placeholder only when one exists.
export function blurProps(i) {
  return i && typeof i === 'object' && i.blurDataURL
    ? { placeholder: 'blur', blurDataURL: i.blurDataURL }
    : {};
}