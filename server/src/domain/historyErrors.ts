export type HistoryMetadataErrorReason =
  | 'invalid-metadata'
  | 'snapshot-not-found'
  | 'metadata-conflict'
  | 'metadata-version-exhausted'
  | 'pin-limit-reached'
  | 'unpin-confirmation-required';

export class HistoryMetadataError extends Error {
  constructor(readonly reason: HistoryMetadataErrorReason) {
    super(reason);
  }
}

export type HistoryComparisonErrorReason =
  | 'invalid-sources'
  | 'snapshot-not-found'
  | 'unsupported-content'
  | 'comparison-too-large';

export class HistoryComparisonError extends Error {
  constructor(readonly reason: HistoryComparisonErrorReason) {
    super(reason);
  }
}
