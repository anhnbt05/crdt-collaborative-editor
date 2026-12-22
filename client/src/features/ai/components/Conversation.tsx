import { useEffect, useRef, useState } from 'react';
import { Bot, MessageCircle, Trash2, X } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { useAssistant } from '../hooks/useAssistant';
import ChatComposer from './ChatComposer';
import StreamingText from './StreamingText';
import ContextNotice from './ContextNotice';
import ResetConversationDialog from './ResetConversationDialog';
import { assistantMessages as copy } from '../model/messages';

export default function Conversation({ onClose }: { onClose: () => void }) {
  const chat = useAssistant();
  const [resetRequested, setResetRequested] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [chat.messages, chat.showContextNotice]);
  return (
    <>
      <section
        id="ai-conversation-panel"
        className="ai-panel"
        role="dialog"
        aria-modal="false"
        aria-labelledby="ai-title"
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header className="ai-panel-header">
          <div className="ai-panel-identity">
            <span className="ai-header-avatar" aria-hidden="true"><Bot size={18} /></span>
            <h2 id="ai-title">{copy.title}</h2>
          </div>
          <div className="ai-header-actions">
            <Button
              iconOnly variant="unstyled" aria-label={copy.clear} title={copy.clear}
              disabled={chat.busy || chat.loading} onClick={() => setResetRequested(true)}
            >
              <Trash2 size={16} />
            </Button>
            <Button iconOnly variant="unstyled" aria-label={copy.close} title={copy.close} onClick={onClose}>
              <X size={18} />
            </Button>
          </div>
        </header>
        <div className="ai-messages" ref={scroll} aria-label={copy.conversation} aria-busy={chat.busy}>
          {chat.loading && <p className="ai-empty" role="status">{copy.loading}</p>}
          {!chat.loading && chat.messages.length === 0 && (
            <div className="ai-empty"><MessageCircle size={26} /><p>{copy.empty}</p></div>
          )}
          {chat.messages.map(message => (
            <article
              key={message.id}
              className={`ai-message ai-message--${message.role}`}
              aria-label={message.role === 'user' ? copy.user : copy.assistant}
            >
              <span className="ai-message-label">{message.role === 'user' ? copy.user : copy.assistant}</span>
              {message.image && <img className="ai-sent-image" src={message.image} alt={copy.sentImage} />}
              <div className="ai-message-text">
                <StreamingText
                  text={message.content}
                  streaming={message.state === 'streaming'}
                  formatted={message.role === 'assistant'}
                />
              </div>
              {message.state === 'stopped' && <small>{copy.stopped}</small>}
              {message.state === 'failed' && <small>{copy.interrupted}</small>}
            </article>
          ))}
          {chat.showContextNotice && (
            <ContextNotice
              disabled={chat.busy || chat.loading}
              onContinue={chat.continueConversation}
              onStartNew={() => setResetRequested(true)}
            />
          )}
        </div>
        {chat.error && (
          <div className="ai-error" role="alert">
            <p>{chat.error}</p>
            {!chat.session && <Button onClick={() => void chat.retry()}>{copy.retry}</Button>}
          </div>
        )}
        {chat.session && !chat.session.model_configured && (
          <p className="ai-error" role="status">{copy.notConfigured}</p>
        )}
        <ChatComposer
          key={chat.conversationId}
          enabled={!chat.loading && !!chat.session?.model_configured}
          busy={chat.busy}
          historyTtl={chat.session?.history_ttl_seconds}
          onSend={chat.send}
          onStop={chat.stop}
        />
      </section>
      {resetRequested && (
        <ResetConversationDialog
          busy={chat.loading}
          onCancel={() => setResetRequested(false)}
          onConfirm={() => void chat.clear().then(() => setResetRequested(false))}
        />
      )}
    </>
  );
}
