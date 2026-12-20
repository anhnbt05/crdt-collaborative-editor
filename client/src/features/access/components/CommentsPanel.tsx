import { useEffect, useState } from 'react';
import { canComment, type DocumentAccess } from '../../../../../shared/access';
import { accessRequest } from '../../../shared/access/session';
import Button from '../../../shared/ui/Button';
import { docPath, errorMessage } from '../model/presentation';

type Comment = { id: string; author: string; text: string; createdAt: number };
export function CommentsPanel({ doc, access }: { doc: string; access: DocumentAccess }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () =>
      accessRequest<Comment[]>(docPath(doc, 'comments'))
        .then((value) => {
          if (live) setComments(value);
        })
        .catch(() => {});
    void load();
    const timer = window.setInterval(load, 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [doc]);
  return (
    <section className="access-card">
      <h2>Nhận xét tài liệu</h2>
      {comments.map((c) => (
        <article key={c.id}>
          <strong>{c.author}</strong>
          <p>{c.text}</p>
        </article>
      ))}
      {canComment(access.role) && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError('');
            try {
              setComments(await accessRequest<Comment[]>(docPath(doc, 'comments'), { text }));
              setText('');
            } catch (cause) {
              setError(errorMessage(cause));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Nhận xét
            <textarea required maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <Button type="submit" disabled={busy || !text.trim()}>Gửi nhận xét</Button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
