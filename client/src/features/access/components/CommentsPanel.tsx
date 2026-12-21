import { useEffect, useRef, useState } from 'react';
import { MessageSquareText, Send } from 'lucide-react';
import { canComment, type DocumentAccess } from '../../../../../shared/access';
import Button from '../../../shared/ui/Button';
import Avatar from '../../../shared/ui/Avatar';
import EmptyState from '../../../shared/ui/EmptyState';
import FeedbackMessage from '../../../shared/ui/FeedbackMessage';
import LoadingStatus from '../../../shared/components/LoadingStatus';
import { useDocumentComments } from '../hooks/useDocumentComments';
import '../collaboration.css';

const commentTime = new Intl.DateTimeFormat('vi', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
export function CommentsPanel({ doc, access }: { doc: string; access: DocumentAccess }) {
  const state = useDocumentComments(doc);
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const firstLoad = useRef(true);
  useEffect(() => {
    if (!state.isPending && state.comments.length && firstLoad.current) {
      firstLoad.current = false;
      end.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [state.isPending, state.comments.length]);
  async function submit() {
    if (await state.submit(text.trim())) {
      setText('');
      requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'nearest' }));
    }
  }
  return (
    <section className="access-card comments-card">
      <header className="collaboration-heading">
        <h2>Nhận xét tài liệu</h2>
      </header>
      <div className="comments-thread" aria-label="Danh sách nhận xét" aria-busy={state.isPending}>
        {state.isPending ? (
          <LoadingStatus>Đang tải nhận xét…</LoadingStatus>
        ) : state.comments.length ? (
          <>
            {state.hasNextPage && (
              <Button
                className="comments-load-more"
                variant="ghost"
                disabled={state.isFetchingNextPage}
                onClick={() => void state.fetchNextPage()}
              >
                {state.isFetchingNextPage ? 'Đang tải…' : 'Xem nhận xét cũ hơn'}
              </Button>
            )}
            <div className="comments-list">
              {state.comments.map((comment) => (
                <article className="comment-entry" key={comment.id}>
                  <Avatar name={comment.author} small />
                  <div className="comment-content">
                    <div className="comment-meta">
                      <strong>{comment.author}</strong>
                      <time dateTime={new Date(comment.createdAt).toISOString()}>
                        {commentTime.format(comment.createdAt)}
                      </time>
                    </div>
                    <p>{comment.text}</p>
                  </div>
                </article>
              ))}
            </div>
          </>
        ) : (
          !state.error && (
            <EmptyState
              className="comments-empty"
              icon={<MessageSquareText size={24} strokeWidth={1.5} />}
              title="Chưa có nhận xét"
            >
              {canComment(access.role) && <p>Bắt đầu cuộc trao đổi ngay bên dưới.</p>}
            </EmptyState>
          )
        )}
        <div ref={end} />
      </div>
      {state.error && (
        <div className="comments-feedback">
          <FeedbackMessage error>{state.error}</FeedbackMessage>
        </div>
      )}
      {canComment(access.role) ? (
        <form
          className="comment-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="visually-hidden" htmlFor="document-comment">
            Nhận xét
          </label>
          <textarea
            id="document-comment"
            rows={3}
            placeholder="Viết nhận xét của bạn…"
            required
            maxLength={4000}
            disabled={state.busy}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                (event.ctrlKey || event.metaKey) &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                if (text.trim() && !state.busy) event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="comment-composer-actions">
            <span>Ctrl / ⌘ + Enter để gửi</span>
            <Button type="submit" variant="primary" disabled={state.busy || !text.trim()}>
              <Send size={15} aria-hidden="true" />
              {state.busy ? 'Đang gửi…' : 'Gửi nhận xét'}
            </Button>
          </div>
        </form>
      ) : (
        <p className="comments-readonly">Bạn có thể đọc nhận xét với quyền người xem.</p>
      )}
    </section>
  );
}
