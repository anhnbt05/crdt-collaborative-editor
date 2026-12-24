import type { FormEvent } from 'react';
import { Check, ImagePlus, RotateCcw } from 'lucide-react';
import { BACKGROUNDS, type PersonalWorkspace } from '../../../../../shared/workspace';
import { IMAGE_TYPES } from '../../../../../shared/images';
import Button from '../../../shared/ui/Button';
import FormField from '../../../shared/ui/FormField';
import { THEMES } from '../../../shared/theme/themes';
import { useWorkspaceAppearance } from '../hooks/useWorkspaceAppearance';

const names = {
  default: 'Mặc định',
  linen: 'Vải lanh',
  sage: 'Xanh lá',
  lavender: 'Oải hương',
  ocean: 'Đại dương',
  peach: 'Đào',
};
export default function WorkspaceAppearance({
  value,
  busy,
  onSave,
  onClearFeedback,
}: {
  value: PersonalWorkspace;
  busy: boolean;
  onSave: (value: PersonalWorkspace) => Promise<PersonalWorkspace | null>;
  onClearFeedback: () => void;
}) {
  const { draft, setDraft, uploading, error, preview, dirty, upload, selectBackground, reset, save } =
    useWorkspaceAppearance(value, onSave);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy && !uploading) void save();
  };
  return (
    <form className="workspace-settings" onSubmit={submit} aria-busy={busy || uploading}>
      <section className="workspace-settings-card">
        <h2>Thông tin workspace</h2>
        <FormField
          label="Tên workspace"
          maxLength={80}
          required
          disabled={busy}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </section>
      <section className="workspace-settings-card">
        <h2>Chủ đề giao diện</h2>
        <div className="theme-cards">
          {THEMES.map((theme) => (
            <Button
              key={theme.id}
              className={draft.theme === theme.id ? 'theme-card is-selected' : 'theme-card'}
              disabled={busy}
              aria-pressed={draft.theme === theme.id}
              onClick={() => setDraft({ ...draft, theme: theme.id })}
            >
              <span
                className="theme-card-preview"
                aria-hidden="true"
                style={{ background: theme.swatches[0], color: theme.swatches[2] }}
              >
                <span style={{ background: theme.swatches[1] }} />
                Aa
              </span>
              <span>{theme.label}</span>
              {draft.theme === theme.id && <Check size={15} aria-hidden="true" />}
            </Button>
          ))}
        </div>
      </section>
      <section className="workspace-settings-card">
        <h2>Nền workspace</h2>
        <p>Chọn nền để xem trước, rồi bấm Lưu thay đổi để áp dụng.</p>
        <div className="background-options">
          {BACKGROUNDS.map((background) => (
            <Button
              key={background}
              className={`background-option workspace-bg-${background}`}
              aria-label={names[background]}
              aria-pressed={draft.background === background && !draft.backgroundImage}
              disabled={busy}
              onClick={() => selectBackground(background)}
            >
              {draft.background === background && !draft.backgroundImage && (
                <Check size={20} aria-hidden="true" />
              )}
            </Button>
          ))}
        </div>
        <div
          className={`workspace-background-preview workspace-bg-${draft.background}`}
          style={
            preview
              ? { backgroundImage: `url("${preview}")` }
              : undefined
          }
        >
          <span>Bản xem trước workspace</span>
        </div>
        <label className="background-upload">
          <ImagePlus size={18} aria-hidden="true" />
          <span>{uploading ? 'Đang tải ảnh…' : 'Tải ảnh nền của bạn'}</span>
          <input
            type="file"
            accept={IMAGE_TYPES.join(',')}
            disabled={busy}
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        <small>PNG, JPEG, WebP hoặc GIF, tối đa 5 MiB.</small>
      </section>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="workspace-settings-actions">
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => { reset(true); onClearFeedback(); }}
        >
          <RotateCcw size={16} aria-hidden="true" />
          Đặt lại mặc định
        </Button>
        <div className="workspace-settings-submit">
          <Button variant="ghost" disabled={busy || (!dirty && !uploading)}
            onClick={() => { reset(); onClearFeedback(); }}>
            Hoàn tác
          </Button>
          <Button variant="primary" type="submit" disabled={busy || uploading}>
            {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
          </Button>
        </div>
      </div>
    </form>
  );
}
