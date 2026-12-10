export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_IMAGES = 100;
export const MAX_DOCUMENT_IMAGE_BYTES = 50 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export const IMAGE_PATH = /^\/api\/images\/[a-f0-9]{64}\/[a-f0-9]{64}\.(png|jpg|gif|webp)$/;

export function isDocumentImageSource(value: unknown): value is string {
  return typeof value === 'string' && IMAGE_PATH.test(value);
}
