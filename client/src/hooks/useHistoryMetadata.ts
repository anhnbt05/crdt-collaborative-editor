import { useEffect, useRef, useState } from 'react';
import type { HistoryMetadataUpdate } from '../../../shared/historyMetadata';
import type { HistoryEntry } from '../history/historyModel';
import {
  HistoryApiError,
  listHistory,
  MISSING_SNAPSHOT_MESSAGE,
  updateHistoryMetadata,
  type HistoryMetadataPatch,
} from '../history/historyApi';

interface HistoryMetadataOptions {
  docName: string;
  entry: HistoryEntry;
  onUpdated: (result: HistoryMetadataUpdate) => void;
}

export function useHistoryMetadata({ docName, entry, onUpdated }: HistoryMetadataOptions) {
  const [base, setBase] = useState(entry);
  const [name, setName] = useState(entry.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [missing, setMissing] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const nameLength = [...name.trim()].length;

  const update = async (patch: HistoryMetadataPatch) => {
    if (busy || missing) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await updateHistoryMetadata(docName, base.id, base.metadataVersion, patch, controller.signal);
      if (controller.signal.aborted) return;
      onUpdated({ entry: data.entry, cleanupFailed: data.cleanupFailed });
      setConfirming(false);
      if (data.entry) {
        setBase({ ...base, ...data.entry });
        if (patch.name !== undefined) setName(data.entry.name);
      } else setMissing(true);
      setNotice(
        data.cleanupFailed
          ? 'Metadata đã được lưu, nhưng chưa dọn hết file cũ. Hãy kiểm tra lịch sử; không cần lặp lại thao tác bỏ ghim.'
          : !data.entry
            ? 'Đã bỏ ghim. Phiên bản đã được dọn khỏi lịch sử.'
            : patch.name !== undefined
              ? 'Đã lưu tên phiên bản.'
              : data.entry.pinned
                ? 'Đã ghim phiên bản.'
                : 'Đã bỏ ghim phiên bản.',
      );
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof HistoryApiError && cause.reason === 'unpin-confirmation-required') {
          setConfirming(true);
          return;
        }
        if (cause instanceof HistoryApiError && cause.status === 404) setMissing(true);
        setError(cause instanceof Error ? cause.message : 'Không lưu được thông tin phiên bản.');
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const reload = async () => {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const entries = await listHistory(
        docName,
        controller.signal,
        'Không tải được metadata. Hãy kiểm tra kết nối và thử lại.',
      );
      if (controller.signal.aborted) return;
      const current = entries.find((item) => item.id === base.id);
      if (!current) {
        setMissing(true);
        throw new Error(MISSING_SNAPSHOT_MESSAGE);
      }
      onUpdated({ entry: current });
      setName((draft) => (draft === base.name ? current.name : draft));
      setBase(current);
      setConfirming(false);
      setNotice('Đã tải lại metadata. Hãy xem lại bản nhập trước khi lưu.');
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Không tải được metadata.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return { base, name, setName, busy, error, notice, confirming, setConfirming, missing, nameLength, update, reload };
}
