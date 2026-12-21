import type { ReactNode } from 'react';
import type { ApplicationUpdate } from '../../../shared/model/applicationUpdate';
import Button from '../../../shared/ui/Button';
import PanelActionButton from '../../../shared/ui/PanelActionButton';
import { useDraftRecovery, type RecoverySession } from '../hooks/useDraftRecovery';

interface DraftRecoveryProps {
  docName: string;
  docTitle: string;
  session: RecoverySession;
  appUpdate: ApplicationUpdate;
  open: boolean;
  onClose: () => void;
}

interface DownloadActionsProps {
  backups: ReturnType<typeof useDraftRecovery>['backups'];
  format: 'markdown' | 'recovery';
  disabled: boolean;
  children?: ReactNode;
}

function DownloadActions({ backups, format, disabled, children }: DownloadActionsProps) {
  return (
    <div className="draft-recovery-actions">
      {backups.map((backup) => (
        <PanelActionButton key={backup.id} disabled={disabled} onClick={backup[format]}>
          {format === 'markdown'
            ? `Tải bản sao lưu ${backup.number} (.md)`
            : `Tải dữ liệu Yjs ${backup.number} (.json)`}
        </PanelActionButton>
      ))}
      {children}
    </div>
  );
}

export default function DraftRecovery({
  docName,
  docTitle,
  session,
  appUpdate,
  open,
  onClose,
}: DraftRecoveryProps) {
  const recovery = useDraftRecovery(session, docName, docTitle);
  const { backups, blocked, busy, message } = recovery;
  const error = recovery.error || appUpdate.error;

  return (
    <section
      id="draft-backups"
      aria-label="Bảo vệ bản nháp"
      hidden={!blocked && !open}
      className={blocked ? 'draft-recovery' : 'draft-recovery compact'}
    >
      {blocked ? (
        <h2>{message.title}</h2>
      ) : (
        <Button variant="unstyled" className="draft-toggle" onClick={onClose}>
          Bản sao lưu ({backups.length}). Thu gọn
        </Button>
      )}
      <p>{message.body}</p>
      <DownloadActions backups={backups} format="markdown" disabled={busy}>
        {recovery.canOpenServerCopy && (
          <PanelActionButton
            disabled={busy || appUpdate.updating}
            onClick={recovery.openServerCopy}
          >
            Mở bản trên máy chủ
          </PanelActionButton>
        )}
        {recovery.canUpdate && (
          <PanelActionButton
            primary
            disabled={busy || appUpdate.updating}
            onClick={() => void appUpdate.update()}
          >
            {appUpdate.updating ? 'Đang lưu và cập nhật…' : 'Cập nhật ứng dụng'}
          </PanelActionButton>
        )}
      </DownloadActions>
      {backups.length > 0 && (
        <details className="draft-advanced">
          <summary>Dữ liệu khôi phục nâng cao</summary>
          <p>Tệp Yjs giữ cả nội dung mà Markdown không hỗ trợ. Dùng khi cần khôi phục kỹ thuật.</p>
          <DownloadActions backups={backups} format="recovery" disabled={busy} />
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
