import { useCallback, useState } from 'react';
import { ArrowDown, Bot, MessageCircle, Trash2, X } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { useAssistant } from '../hooks/useAssistant';
import { useConversationScroll } from '../hooks/useConversationScroll';
import ChatComposer from './ChatComposer';
import StreamingText from './StreamingText';
import ContextNotice from './ContextNotice';
import ResetConversationDialog from './ResetConversationDialog';
import { assistantMessages as copy } from '../model/messages';
import type { AssistantPanelProps } from './AssistantPanel';
import ActionPreview from './ActionPreview';
import WebSources from './WebSources';

export default function Conversation({
  onClose,
  owner,
  documentId,
  documentTitle,
  onOpenDocument,
  onApprovalBusyChange,
}: AssistantPanelProps & {
  onClose: () => void;
  onApprovalBusyChange: (busy: boolean) => void;
}) {
  const chat = useAssistant(owner, documentId);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const onActionBusy = useCallback(
    (busy: boolean) => {
      setApprovalBusy(busy);
      onApprovalBusyChange(busy);
    },
    [onApprovalBusyChange],
  );
  const controlsDisabled = chat.busy || chat.loading || approvalBusy;
  const [resetRequested, setResetRequested] = useState(false);
  const scroll = useConversationScroll(chat.conversationId);
  return (
    <>
      <section
        id="ai-conversation-panel"
        className="ai-panel"
        role="dialog"
        aria-modal="false"
        aria-labelledby="ai-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header className="ai-panel-header">
          <div className="ai-panel-identity">
            <span className="ai-header-avatar" aria-hidden="true">
              <Bot size={18} />
            </span>
            <div className="ai-panel-heading">
              <h2 id="ai-title">{copy.title}</h2>
              <p>{copy.subtitle}</p>
            </div>
          </div>
          <div className="ai-header-actions">
            <Button
              iconOnly
              variant="unstyled"
              aria-label={copy.clear}
              title={copy.clear}
              disabled={controlsDisabled}
              onClick={() => setResetRequested(true)}
            >
              <Trash2 size={16} />
            </Button>
            <Button
              iconOnly
              variant="unstyled"
              disabled={approvalBusy}
              aria-label={copy.close}
              title={copy.close}
              onClick={onClose}
            >
              <X size={18} />
            </Button>
          </div>
        </header>
        {chat.session?.document_tools && documentId && (
          <p className="ai-document-context" title={documentTitle}>
            Đang dùng tài liệu: <strong>{documentTitle}</strong>
          </p>
        )}
        <div className="ai-message-area">
          <div
            className="ai-messages"
            ref={scroll.viewport}
            onScroll={scroll.trackScroll}
            aria-label={copy.conversation}
            aria-busy={chat.busy}
          >
            <div className="ai-message-list" ref={scroll.content}>
              {chat.loading && (
                <p className="ai-empty" role="status">
                  {copy.loading}
                </p>
              )}
              {!chat.loading && chat.messages.length === 0 && (
                <div className="ai-empty">
                  <span className="ai-empty-icon">
                    <MessageCircle size={24} strokeWidth={1.5} />
                  </span>
                  <p className="ai-empty-title">{copy.empty}</p>
                  <p>{copy.emptyDescription}</p>
                </div>
              )}
              {chat.messages.map((message) => (
                <article
                  key={message.id}
                  className={`ai-message ai-message--${message.role}`}
                  aria-label={
                    message.role === 'user' ? copy.user : copy.assistant
                  }
                >
                  <span className="ai-message-label">
                    {message.role === 'user' ? copy.user : copy.assistant}
                  </span>
                  {message.image && (
                    <img
                      className="ai-sent-image"
                      src={message.image}
                      alt={copy.sentImage}
                    />
                  )}
                  <div className="ai-message-text">
                    {message.state === 'streaming' && !message.content ? (
                      <span
                        className="ai-thinking"
                        role="status"
                        aria-label={copy.thinking}
                      >
                        <span />
                        <span />
                        <span />
                      </span>
                    ) : (
                      <StreamingText
                        text={message.content}
                        streaming={message.state === 'streaming'}
                        formatted={message.role === 'assistant'}
                      />
                    )}
                  </div>
                  <WebSources sources={message.webSources ?? []} />
                  {message.state === 'stopped' && <small>{copy.stopped}</small>}
                  {message.state === 'failed' && (
                    <small>{copy.interrupted}</small>
                  )}
                  {message.actions?.map((action) => (
                    <ActionPreview
                      key={action.id}
                      action={action}
                      disabled={controlsDisabled}
                      onOpen={onOpenDocument}
                      onBusyChange={onActionBusy}
                    />
                  ))}
                </article>
              ))}
              {chat.showContextNotice && (
                <ContextNotice
                  disabled={controlsDisabled}
                  onContinue={chat.continueConversation}
                  onStartNew={() => setResetRequested(true)}
                />
              )}
            </div>
          </div>
          {scroll.showLatest && (
            <Button
              className="ai-scroll-latest"
              aria-label={copy.scrollToLatest}
              onClick={scroll.scrollToLatest}
            >
              <ArrowDown size={14} /> {copy.latest}
            </Button>
          )}
        </div>
        {chat.error && (
          <div className="ai-error" role="alert">
            <p>{chat.error}</p>
            {!chat.session && (
              <Button onClick={() => void chat.retry()}>{copy.retry}</Button>
            )}
          </div>
        )}
        {chat.session && !chat.session.model_configured && (
          <p className="ai-error" role="status">
            {copy.notConfigured}
          </p>
        )}
        <ChatComposer
          key={chat.conversationId}
          enabled={
            !chat.loading && !approvalBusy && !!chat.session?.model_configured
          }
          busy={chat.busy}
          historyTtl={chat.session?.history_ttl_seconds}
          onSend={(text, image) => {
            scroll.scrollToLatest();
            void chat.send(text, image);
          }}
          onStop={chat.stop}
        />
      </section>
      {resetRequested && (
        <ResetConversationDialog
          busy={chat.loading}
          onCancel={() => setResetRequested(false)}
          onConfirm={() =>
            void chat.clear().then(() => setResetRequested(false))
          }
        />
      )}
    </>
  );
}
