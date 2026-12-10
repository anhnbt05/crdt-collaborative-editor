type ImageStorageErrorReason = 'image-too-large' | 'unsupported-image' | 'document-image-limit' | 'image-not-found';

export class ImageStorageError extends Error {
  constructor(readonly reason: ImageStorageErrorReason) {
    super(reason);
  }
}
