import type { FormEvent } from 'react';
import { Check, ImagePlus, RotateCcw } from 'lucide-react';
import { BACKGROUNDS, type PersonalWorkspace } from '../../../../../shared/workspace';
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
}: {
  value: PersonalWorkspace;
  busy: boolean;
  onSave: (value: PersonalWorkspace) => Promise<boolean>;
}) {
  const { draft, setDraft, uploading, error, upload } = useWorkspaceAppearance(value);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onSave(draft);
  };
  return (
    <form className="workspace-settings" onSubmit={submit}>
      <section className="workspace-settings-card">
        <h2>Thông tin workspace</h2>
        <FormField
          label="Tên workspace"
          maxLength={80}
          required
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
        <p>Nền chỉ áp dụng cho workspace.</p>
        <div className="background-options">
          {BACKGROUNDS.map((background) => (
            <Button
              key={background}
              className={`background-option workspace-bg-${background}`}
              aria-label={names[background]}
              aria-pressed={draft.background === background && !draft.backgroundImage}
              onClick={() => setDraft({ ...draft, background, backgroundImage: null })}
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
            draft.backgroundImage
              ? { backgroundImage: `url("${draft.backgroundImage}")` }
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
            accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={uploading || busy}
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
          disabled={busy || uploading}
          onClick={() =>
            setDraft({ ...value, theme: 'light', background: 'default', backgroundImage: null })
          }
        >
          <RotateCcw size={16} aria-hidden="true" />
          Đặt lại mặc định
        </Button>
        <Button variant="primary" type="submit" disabled={busy || uploading}>
          {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
        </Button>
      </div>
    </form>
  );
}
