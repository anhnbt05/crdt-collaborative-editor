export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_WIDTH = 4096;
export const MAX_DOCUMENT_IMAGES = 100;
export const MAX_DOCUMENT_IMAGE_BYTES = 50 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export const IMAGE_PATH = /^\/api\/images\/[a-f0-9]{64}\/[a-f0-9]{64}\.(png|jpg|gif|webp)$/;

export function imageAlignment(value: unknown): 'left' | 'center' | 'right' {
  return value === 'center' || value === 'right' ? value : 'left';
}

export function imageWidth(value: unknown): number | null {
  const width = Number(value);
  return Number.isInteger(width) && width > 0 && width <= MAX_IMAGE_WIDTH ? width : null;
}

export function isDocumentImageSource(value: unknown): value is string {
  return typeof value === 'string' && IMAGE_PATH.test(value);
}
