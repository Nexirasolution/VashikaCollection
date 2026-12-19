import { IMAGE_WIDTHS } from './imageWidths';

export default function r2Loader({ src, width }) {
  // Already a concrete file (external image, svg, gif, old uploads): leave untouched
  if (/\.[a-z0-9]{2,5}(\?.*)?$/i.test(src)) return src;

  const w = IMAGE_WIDTHS.find((x) => x >= width) ?? IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1];
  return `${src}/${w}.webp`;
}