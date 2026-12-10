import type { onRequestPayload } from '@hocuspocus/server';
import {
  readContractParameters,
  readRestoreGeneration,
  type CollaborationContract,
} from '../../../../shared/compatibility';
import { MAX_IMAGE_BYTES } from '../../../../shared/images';
import { ImageStorageError } from '../../domain/imageErrors';
import type { ImageStore } from '../../application/ports/imageStore';
import { replyJson, requireHttpMethod } from './httpResponse';
import { readRequestBody, RequestError, requireDocumentName } from '../security/requestSecurity';
import type { VersionHistoryService } from '../../application/services/versionHistory';

interface ImageHttpDependencies {
  images: ImageStore;
  versions: Pick<VersionHistoryService<unknown>, 'ready' | 'requireGeneration' | 'isRestoring'>;
  validateContract: (contract: CollaborationContract | null, docId: string) => void;
}

const IMAGE_ERROR_STATUS = {
  'image-too-large': 413,
  'unsupported-image': 415,
  'document-image-limit': 413,
  'image-not-found': 404,
} as const;

/** Runs behind the shared HTTP Origin/rate guards; storage stays independent of transport. */
export function createImageHttpHandler({ images, versions, validateContract }: ImageHttpDependencies) {
  return async ({ request, response, instance }: onRequestPayload, url: URL): Promise<void> => {
    try {
      if (url.pathname.startsWith('/api/images/')) {
        requireHttpMethod(request, response, 'GET');
        const image = await images.load(url.pathname);
        response.writeHead(200, {
          'Content-Type': image.contentType,
          'Content-Length': image.bytes.length,
          'Cache-Control': 'private, max-age=31536000, immutable',
          'Content-Security-Policy': "default-src 'none'",
        });
        response.end(image.bytes);
        throw undefined;
      }

      if (url.pathname === '/api/images') {
        requireHttpMethod(request, response, 'POST');
        const docId = url.searchParams.get('doc') || '';
        requireDocumentName(docId);
        const validateUpload = async () => {
          const document = instance.documents.get(docId);
          if (!document || document.isLoading || versions.isRestoring(docId))
            throw new RequestError(409, 'open-document-required');
          validateContract(readContractParameters(url.searchParams), docId);
          await versions.ready(docId);
          const parameter = url.searchParams.get('restoreGeneration') || '';
          const generation = /^(0|[1-9]\d*)$/.test(parameter) ? readRestoreGeneration(Number(parameter)) : null;
          if (generation === null) throw new RequestError(409, 'invalid-restore-generation');
          versions.requireGeneration(docId, generation);
        };
        await validateUpload();
        if (request.headers['content-encoding']) throw new RequestError(415, 'unsupported-image');
        const bytes = await readRequestBody(request, MAX_IMAGE_BYTES, 'image-too-large');
        await validateUpload();
        // No await between this final tombstone check and registering the storage write.
        validateContract(readContractParameters(url.searchParams), docId);
        const src = await images.store(
          docId,
          bytes,
          request.headers['content-type']?.split(';')[0].trim().toLowerCase() || '',
        );
        await validateUpload();
        replyJson(response, { src }, 201);
      }
    } catch (error) {
      if (error instanceof ImageStorageError) throw new RequestError(IMAGE_ERROR_STATUS[error.reason], error.reason);
      throw error;
    }
  };
}
