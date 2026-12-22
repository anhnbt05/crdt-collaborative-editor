import { useLayoutEffect, useRef, type FormEvent } from 'react';
import { Clock3, ImagePlus, Send, Square, Table2, X } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { useChatComposer } from '../hooks/useChatComposer';
import { CHAT_IMAGE_TYPES, MAX_MESSAGE_LENGTH } from '../model/composer';
import { assistantMessages as copy } from '../model/messages';

interface ChatComposerProps {
  enabled: boolean;
  busy: boolean;
  historyTtl?: number;
  onSend: (text: string, image?: string) => void;
  onStop: () => void;
}

export default function ChatComposer({ enabled, busy, historyTtl, onSend, onStop }: ChatComposerProps) {
  const draft = useChatComposer();
  const picker = useRef<HTMLInputElement>(null);
  const canSend = enabled && !busy && !draft.reading && !!draft.content;

  useLayoutEffect(() => {
    const element = draft.field.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [draft.input, draft.field]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSend) return;
    onSend(draft.content, draft.image);
    draft.reset();
  }

  return (
    <form className="ai-composer" onSubmit={submit}>
      {draft.error && <div className="ai-error" role="alert">{draft.error}</div>}
      <div className="ai-composer-field">
        {draft.image && (
          <div className="ai-attachment">
            <img src={draft.image} alt={copy.attachment} />
            <small>{copy.imagePrivacy}</small>
            <Button iconOnly variant="unstyled" aria-label={copy.removeImage} onClick={draft.removeImage}>
              <X size={16} />
            </Button>
          </div>
        )}
        <textarea
          ref={draft.field}
          aria-label={copy.inputLabel}
          aria-describedby="ai-input-help"
          placeholder={copy.placeholder}
          value={draft.input}
          maxLength={MAX_MESSAGE_LENGTH}
          rows={1}
          disabled={!enabled}
          onPaste={draft.paste}
          onChange={event => draft.changeInput(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
          }}
        />
        <div className="ai-composer-actions">
          <div className="ai-composer-tools">
            <input
              type="file"
              hidden
              ref={picker}
              accept={CHAT_IMAGE_TYPES.join(',')}
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) draft.attach(file);
                event.target.value = '';
              }}
            />
            <Button iconOnly variant="ghost" disabled={!enabled || draft.reading} aria-label={copy.attach}
              title={copy.imageHelp} onClick={() => picker.current?.click()}>
              <ImagePlus size={16} />
            </Button>
            <Button iconOnly variant="ghost" disabled={!enabled} aria-label={copy.insertTable}
              title={copy.tableHelp} onClick={draft.insertTemplate}>
              <Table2 size={16} />
            </Button>
          </div>
          {busy ? (
            <Button iconOnly className="ai-send" aria-label={copy.stopLabel} title={copy.stop} onClick={onStop}>
              <Square size={14} />
            </Button>
          ) : (
            <Button iconOnly className="ai-send" type="submit" variant="primary"
              aria-label={copy.send} title={copy.send} disabled={!canSend}>
              <Send size={16} />
            </Button>
          )}
        </div>
      </div>
      <small className="ai-composer-meta" title={copy.inputHelp}>
        <Clock3 size={11} aria-hidden="true" />
        <span>{copy.temporaryHistory} {historyTtl === undefined ? copy.notConnected : copy.retention(Math.round(historyTtl / 3600))}</span>
      </small>
      <span className="ai-visually-hidden" id="ai-input-help">{copy.inputHelp}</span>
    </form>
  );
}
