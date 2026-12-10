import type { HistoryMetadata } from '../../../../../shared/historyMetadata';

export interface HistoryEntry extends HistoryMetadata {
  id: string;
  timestamp: number;
  size: number;
  authors: string[];
  kind: 'edit' | 'restore';
}

export const GROUP_MS = 10 * 60 * 1000;

export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
