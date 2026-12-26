// Presigned uploads to any S3-compatible bucket (Cloudflare R2, AWS S3, Supabase Storage).
const crypto = require('node:crypto');
const { HttpError, bad, text, int } = require('./validate');

const MAX_BYTES = 25 * 1024 * 1024;
const FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];

function config() {
  if (!process.env.STORAGE_BUCKET_CONFIG) return null;
  let value;
  try { value = JSON.parse(process.env.STORAGE_BUCKET_CONFIG); } catch { value = {}; }
  const needed = ['bucket', 'accessKeyId', 'secretAccessKey'];
  if (needed.some((key) => !value[key])) {
    throw new HttpError(500, `STORAGE_BUCKET_CONFIG must be JSON with ${needed.join(', ')}`);
  }
  return value;
}

function clientFor(settings) {
  const { S3Client } = require('@aws-sdk/client-s3');
  return new S3Client({
    region: settings.region || 'auto',
    endpoint: settings.endpoint,
    forcePathStyle: Boolean(settings.endpoint),
    credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
}

// Uploaded files get a link that expires after 10 minutes, so the bucket can stay private.
async function downloadUrl(resource) {
  const settings = resource.storage_key && resource.file_url.endsWith(resource.storage_key) ? config() : null;
  if (!settings) return resource.file_url;
  const { GetObjectCommand } = require('@aws-sdk/client-s3');
  const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
  return getSignedUrl(clientFor(settings), new GetObjectCommand({ Bucket: settings.bucket, Key: resource.storage_key }), { expiresIn: 600 });
}

async function presignUpload(input) {
  const settings = config();
  if (!settings) throw new HttpError(503, 'File uploads are not configured. Paste an https link instead.');
  const contentType = FILE_TYPES.includes(input.contentType) ? input.contentType : bad('Only PDF, PNG or JPEG files');
  const size = int(input.size, 'File size', { max: MAX_BYTES });
  const safeName = text(input.fileName, 'File name').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80);
  const key = `resources/${crypto.randomUUID()}-${safeName}`;

  const { PutObjectCommand } = require('@aws-sdk/client-s3');
  const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
  const client = clientFor(settings);
  const command = new PutObjectCommand({ Bucket: settings.bucket, Key: key, ContentType: contentType, ContentLength: size });
  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: 300,
    signableHeaders: new Set(['content-type', 'content-length']),
  });
  const base = settings.publicBaseUrl || (settings.endpoint
    ? `${settings.endpoint.replace(/\/$/, '')}/${settings.bucket}`
    : `https://${settings.bucket}.s3.${settings.region}.amazonaws.com`);
  return { uploadUrl, key, fileUrl: `${base.replace(/\/$/, '')}/${key}` };
}

module.exports = { presignUpload, downloadUrl };
