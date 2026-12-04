export interface ComparisonSource {
  id: string;
  timestamp: number;
  authors: string[];
  fontId: string;
}

export interface HistoryComparison {
  from: ComparisonSource;
  to: ComparisonSource;
  html: string;
  hasChanges: boolean;
  liveRevision: string | null;
}
