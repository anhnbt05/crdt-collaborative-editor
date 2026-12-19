import { useState } from 'react';
import { downloadMarkdown, downloadText } from '../../../shared/utils/download';
import { draftContent, encodeDraftBackup } from '../infrastructure/draftBackup';
import { recoveryMessage } from '../model/recoveryMessages';
import type { useCollaboration } from './useCollaboration';

export type RecoverySession = Pick<ReturnType<typeof useCollaboration>,
  'activeDraft' | 'backups' | 'compatibility' | 'error' | 'openServerCopy' | 'problem' | 'ydoc'>;

export function useDraftRecovery(session: RecoverySession, docName: string, docTitle: string) {
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const blocked = session.compatibility === 'blocked';
  const canUpdate = blocked && session.problem !== 'deleted';

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thực hiện được. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  }

  const backups = session.backups.map((reference, index) => {
    // Only the active draft can have unsaved edits in memory.
    const live = reference.database === session.activeDraft?.database ? session.ydoc ?? undefined : undefined;
    return {
      id: reference.database,
      number: index + 1,
      markdown: () => run(async () => {
        const content = await draftContent(reference, live);
        downloadMarkdown(content, `${docTitle}-ban-sao-${index + 1}`);
      }),
      recovery: () => run(async () => {
        const data = await encodeDraftBackup(docName, reference, live);
        downloadText('crdt-editor-draft-backup.json', data, 'application/json');
      }),
    };
  });

  return {
    backups,
    blocked,
    busy,
    canUpdate,
    canOpenServerCopy: canUpdate && session.problem !== 'storage',
    openServerCopy: () => run(session.openServerCopy),
    message: recoveryMessage(session.problem, blocked),
    error: actionError || session.error,
  };
}
