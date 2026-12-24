import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '../../access/model/presentation';
import { answerInvitation, removeDocument, renameDocument, saveWorkspace } from '../api/workspaceApi';
import { workspaceQueryKeys } from '../api/workspaceQueryKeys';
import type { PersonalWorkspace, WorkspaceOverview } from '../../../../../shared/workspace';

type ActionResult<T> = { success: true; value: T } | { success: false };

export function useWorkspaceActions(userId: string) {
  const client = useQueryClient();
  const key = workspaceQueryKeys.overview(userId);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const noticeDuration = 5000;

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), noticeDuration);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function clearFeedback() {
    setError('');
    setNotice('');
  }

  async function perform<T>(
    work: () => Promise<T>,
    message: string,
    { refreshData = true }: { refreshData?: boolean } = {},
  ): Promise<ActionResult<T>> {
    if (pending.current) return { success: false };
    pending.current = true;
    setBusy(true);
    clearFeedback();
    try {
      const value = await work();
      if (refreshData) await client.invalidateQueries({ queryKey: key });
      setNotice(message);
      return { success: true, value };
    } catch (cause) {
      setError(errorMessage(cause));
      return { success: false };
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function save(value: PersonalWorkspace): Promise<PersonalWorkspace | null> {
    const result = await perform(async () => {
      const saved = await saveWorkspace(value);
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<WorkspaceOverview>(key, current =>
        current ? { ...current, workspace: saved } : current);
      return saved;
    }, 'Đã lưu workspace của bạn.', { refreshData: false });
    return result.success ? result.value : null;
  }

  async function remove(id: string) {
    const result = await perform(
      () => removeDocument(id),
      'Đã xóa tài liệu trên máy chủ. Bản sao lưu trên thiết bị vẫn được giữ.',
    );
    return result.success;
  }

  async function rename(id: string, title: string) {
    const result = await perform(() => renameDocument(id, title), 'Đã đổi tên tài liệu.');
    return result.success;
  }

  async function answer(id: string, accept: boolean) {
    const result = await perform(
      () => answerInvitation(id, accept),
      accept ? 'Đã nhận lời mời cộng tác.' : 'Đã từ chối lời mời.',
    );
    return result.success;
  }

  return { busy, error, notice, noticeDuration, clearFeedback, save, remove, rename, answer };
}
