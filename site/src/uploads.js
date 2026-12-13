// Image uploads go to R2 instead of a local disk.

export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
export const UPLOAD_MAX_TEXT = '5 MB';

const TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

/** Reads the first bytes, so a renamed file is not accepted as an image. */
export function sniffImageType(bytes) {
  if (bytes.length < 12) return '';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return '';
}

function randomName(ext) {
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('') + '.' + ext;
}

/** Saves one uploaded image and returns the path stored in the database. */
export async function saveUpload(env, file, subdir) {
  if (!file || typeof file === 'string' || !file.size) {
    throw new Error('Upload failed. Please try again.');
  }
  if (file.size > UPLOAD_MAX_BYTES) {
    throw new Error('File is too large (max ' + UPLOAD_MAX_TEXT + ').');
  }
  const buffer = new Uint8Array(await file.arrayBuffer());
  const type = sniffImageType(buffer);
  if (!TYPES[type]) {
    throw new Error('Unsupported image type.');
  }
  const key = `uploads/${subdir.replace(/^\/+|\/+$/g, '')}/${randomName(TYPES[type])}`;
  await env.FILES.put(key, buffer, { httpMetadata: { contentType: type } });
  return key;
}

export async function serveUpload(env, pathname) {
  const key = pathname.replace(/^\/+/, '');
  const object = await env.FILES.get(key);
  if (!object) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: object.httpEtag,
    },
  });
}
