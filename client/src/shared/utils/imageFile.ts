import { IMAGE_TYPES, MAX_IMAGE_BYTES } from '../../../../shared/images';

export function imageFileError(file: Pick<File, 'type' | 'size'>, types: readonly string[] = IMAGE_TYPES) {
  if (!types.includes(file.type) || !file.size) return 'invalid_image';
  if (file.size > MAX_IMAGE_BYTES) return 'body_too_large';
  return null;
}
