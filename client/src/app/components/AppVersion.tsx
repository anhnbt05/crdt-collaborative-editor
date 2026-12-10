import Button from '../../shared/ui/Button';
import PanelActionButton from '../../shared/ui/PanelActionButton';
import { useState } from 'react';
import { Check, Copy, RefreshCw, X } from 'lucide-react';
import { useDismissiblePopover } from '../../shared/hooks/useDismissiblePopover';
import type { useAppUpdate } from '../hooks/useAppUpdate';
import BrandLogo from '../../shared/components/BrandLogo';

export default function AppVersion({ update }: { update: ReturnType<typeof useAppUpdate> }) {
  const { open, setOpen, containerRef, popoverRef } = useDismissiblePopover();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const version = __APP_RELEASE__.version?.trim() || 'Không xác định';
  const build = __APP_RELEASE__.buildId?.trim() || 'Không xác định';
  const environment = __APP_RELEASE__.development ? 'Development' : 'Production';

  const copyVersion = async () => {
    try {
      await navigator.clipboard.writeText(`SyncWrite ${version}\nBuild: ${build}\n${environment}`);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  };

  const updateButton = (
    <PanelActionButton primary disabled={update.updating} onClick={() => void update.update()}>
      <RefreshCw size={14} aria-hidden="true" />
      {update.updating ? 'Đang lưu và cập nhật…' : 'Cập nhật'}
    </PanelActionButton>
  );

  return (
    <div className="app-version-wrapper" ref={containerRef}>
      <Button
        variant="unstyled"
        className="brand-mark"
        aria-label="Phiên bản ứng dụng"
        title="Phiên bản ứng dụng"
        aria-expanded={open}
        aria-controls="app-version-details"
        onClick={() => setOpen((value) => !value)}
      >
        <BrandLogo className="brand-logo-img" />
        {update.available && <span className="release-update-dot" />}
      </Button>
      {open && (
        <div
          id="app-version-details"
          className="release-popover"
          ref={popoverRef}
          role="region"
          aria-label="Thông tin phiên bản ứng dụng"
        >
          <strong>SyncWrite</strong>
          <span className="release-environment">{environment}</span>
          <dl>
            <div>
              <dt>Phiên bản ứng dụng</dt>
              <dd data-testid="app-release-version">{version}</dd>
            </div>
            <div>
              <dt>Mã build</dt>
              <dd data-testid="app-release-build">{build}</dd>
            </div>
          </dl>
          <p>Thông tin của bản đang mở, khác với lịch sử nội dung tài liệu.</p>
          <PanelActionButton onClick={() => void copyVersion()}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Đã sao chép' : 'Sao chép phiên bản'}
          </PanelActionButton>
          {copyError && <p role="alert">Không sao chép được. Bạn có thể chọn thông tin ở trên để sao chép.</p>}
          {update.available && (
            <div className="release-popover-update">
              <strong>Có bản cập nhật</strong>
              {updateButton}
            </div>
          )}
          {update.error && <p role="alert">{update.error}</p>}
        </div>
      )}
      {update.available && !update.dismissed && !open && (
        <section className="release-update-banner" aria-label="Cập nhật ứng dụng">
          <div className="release-update-heading">
            <strong role="status">Có bản cập nhật</strong>
            <Button
              variant="unstyled"
              className="release-dismiss-btn"
              aria-label="Đóng thông báo cập nhật"
              disabled={update.updating}
              onClick={() => update.setDismissed(true)}
            >
              <X size={16} />
            </Button>
          </div>
          <p>Ứng dụng sẽ lưu bản nháp trên thiết bị trước khi tải lại.</p>
          {update.error && <p role="alert">{update.error}</p>}
          <div className="release-update-actions">
            <PanelActionButton disabled={update.updating} onClick={() => update.setDismissed(true)}>
              Để sau
            </PanelActionButton>
            {updateButton}
          </div>
        </section>
      )}
    </div>
  );
}
