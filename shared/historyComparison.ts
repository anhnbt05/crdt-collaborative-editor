export interface ComparisonSource {
  id: string;
  timestamp: number;
  authors: string[];
  fontId: string;
  name?: string;
  pinned?: boolean;
}

export interface HistoryComparison {
  from: ComparisonSource;
  to: ComparisonSource;
  html: string;
  hasChanges: boolean;
  liveRevision: string | null;
}
