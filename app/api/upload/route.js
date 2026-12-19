import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { IMAGE_WIDTHS } from '@/lib/imageWidths';

export const runtime = 'nodejs';

const MAX_BYTES = 15 * 1024 * 1024; // 15 MB
const IMMUTABLE = 'public, max-age=31536000, immutable';

// Formats we re-encode. GIF/SVG/others are stored as-is.
const PROCESSABLE = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/tiff',
]);

const r2 = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

const put = (Key, Body, ContentType) =>
  r2.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key,
      Body,
      ContentType,
      CacheControl: IMMUTABLE, // keys are UUIDs, so content never changes
    })
  );

export async function POST(req) {
  const formData = await req.formData();
  const file = formData.get('file');
  const rawFolder = formData.get('folder') || 'uploads';

  if (!file || typeof file === 'string') {
    return NextResponse.json({ error: 'No file' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'File too large' }, { status: 413 });
  }

  const folder = String(rawFolder).replace(/[^a-zA-Z0-9_-]/g, '') || 'uploads';
  const buffer = Buffer.from(await file.arrayBuffer());
  const id = randomUUID();
  const publicBase = process.env.R2_PUBLIC_URL;

  try {
    // ---------- Images: resize + WebP + blur placeholder ----------
    if (PROCESSABLE.has(file.type)) {
      // rotate() applies EXIF orientation; output strips metadata (incl. GPS) by default
      const base = sharp(buffer, { failOn: 'none' }).rotate();

      const variants = await Promise.all(
        IMAGE_WIDTHS.map(async (w) => {
          const { data, info } = await base
            .clone()
            .resize({ width: w, withoutEnlargement: true })
            .webp({ quality: 80, effort: 4 })
            .toBuffer({ resolveWithObject: true });
          return { w, data, info };
        })
      );

      const blur = await base
        .clone()
        .resize({ width: 16 })
        .webp({ quality: 40 })
        .toBuffer();
      const blurDataURL = `data:image/webp;base64,${blur.toString('base64')}`;

      const prefix = `${folder}/${id}`;
      await Promise.all(
        variants.map((v) => put(`${prefix}/${v.w}.webp`, v.data, 'image/webp'))
      );

      const largest = variants[variants.length - 1];

      return NextResponse.json({
        type: 'image',
        base: `${publicBase}/${prefix}`, // pass this to <Image src=...>
        url: `${publicBase}/${prefix}/${largest.w}.webp`, // direct full-size URL
        publicId: prefix,
        keys: variants.map((v) => `${prefix}/${v.w}.webp`),
        width: largest.info.width,
        height: largest.info.height,
        blurDataURL,
      });
    }

    // ---------- Everything else: store as-is ----------
    const ext = file.name?.includes('.')
      ? file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '')
      : '';
    const key = `${folder}/${id}${ext ? `.${ext}` : ''}`;
    await put(key, buffer, file.type || 'application/octet-stream');

    return NextResponse.json({
      type: 'file',
      url: `${publicBase}/${key}`,
      publicId: key,
      keys: [key],
    });
  } catch (err) {
    console.error('Upload failed:', err);
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
  }
}