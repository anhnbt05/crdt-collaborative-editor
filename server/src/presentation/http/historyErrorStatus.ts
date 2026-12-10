import type { HistoryComparisonErrorReason, HistoryMetadataErrorReason } from '../../domain/historyErrors';

export const historyMetadataStatus: Record<HistoryMetadataErrorReason, number> = {
  'invalid-metadata': 400,
  'snapshot-not-found': 404,
  'metadata-conflict': 409,
  'metadata-version-exhausted': 409,
  'pin-limit-reached': 409,
  'unpin-confirmation-required': 409,
};

export const historyComparisonStatus: Record<HistoryComparisonErrorReason, number> = {
  'invalid-sources': 400,
  'snapshot-not-found': 404,
  'unsupported-content': 422,
  'comparison-too-large': 413,
};
