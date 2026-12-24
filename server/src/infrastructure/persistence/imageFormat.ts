import { MAX_IMAGE_BYTES } from '../../../../shared/images';
import { ImageStorageError } from '../../domain/imageErrors';

export const imageContentTypes = {
  png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
} as const;
export type ImageExtension = keyof typeof imageContentTypes;

function extensionOf(bytes: Buffer): ImageExtension | null {
  if (bytes.length >= 24
    && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    && bytes.toString('ascii', 12, 16) === 'IHDR') return 'png';
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpg';
  if (bytes.length >= 13 && /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) return 'gif';
  if (bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF'
    && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export function validatedImage(input: Uint8Array, contentType: string) {
  const bytes = Buffer.from(input);
  if (bytes.length > MAX_IMAGE_BYTES) throw new ImageStorageError('image-too-large');
  const extension = extensionOf(bytes);
  if (!extension || imageContentTypes[extension] !== contentType)
    throw new ImageStorageError('unsupported-image');
  return { bytes, extension };
}
