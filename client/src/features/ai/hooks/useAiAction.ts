import { useEffect, useRef, useState } from 'react';
import { decideAiAction } from '../api/chatApi';
import { useQueryClient } from '@tanstack/react-query';

export function useAiAction(
  id: string,
  expiresAt: number,
  onBusyChange: (busy: boolean) => void,
) {
  const queries = useQueryClient();
  const [documentId, setDocumentId] = useState<string>();
  const [status, setStatus] = useState<
    | 'pending'
    | 'busy'
    | 'applied'
    | 'cancelled'
    | 'expired'
    | 'conflict'
    | 'failed'
  >('pending');
  const operation = useRef<AbortController | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(
      () =>
        setStatus((current) => (current === 'pending' ? 'expired' : current)),
      Math.max(0, expiresAt * 1000 - Date.now()),
    );
    return () => {
      clearTimeout(timer);
      operation.current?.abort();
    };
  }, [expiresAt]);
  async function decide(accept: boolean) {
    if (status !== 'pending' || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setStatus('busy');
    onBusyChange(true);
    try {
      const document = await decideAiAction(id, accept, controller.signal);
      if (controller.signal.aborted) return;
      setStatus(accept ? 'applied' : 'cancelled');
      setDocumentId(document);
      if (accept) {
        void queries.invalidateQueries({ queryKey: ['workspace'] });
        window.dispatchEvent(new Event('syncwrite-access-changed'));
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const code = error instanceof Error ? error.message : '';
      setStatus(
        code === 'document_changed' || code === 'document_access_denied'
          ? 'conflict'
          : code === 'action_missing_or_expired'
            ? 'expired'
            : 'failed',
      );
    } finally {
      if (operation.current === controller) operation.current = null;
      onBusyChange(false);
    }
  }
  return { status, decide, documentId };
}
