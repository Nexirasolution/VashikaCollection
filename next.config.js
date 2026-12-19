/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    loader: 'custom',
    loaderFile: './lib/r2Loader.js',
    // Keep in sync with IMAGE_WIDTHS
    deviceSizes: [320, 640, 1024, 1536, 2048],
    imageSizes: [64, 128, 256],
    // No remotePatterns needed: Next never fetches or optimizes anything itself
  },
  compress: true,
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true },
  // Needed so the native sharp binary isn't bundled
  // Next 15+:
  serverExternalPackages: ['sharp'],
  // Next 14 instead: experimental: { serverComponentsExternalPackages: ['sharp'] },
};

module.exports = nextConfig;