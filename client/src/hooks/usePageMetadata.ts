import { useEffect } from 'react';

const HOME_TITLE = 'SyncWrite · Cùng viết, cùng hoàn thành';

/** Document content and titles never become public social metadata. */
export function usePageMetadata(docId: string, title: string) {
  useEffect(() => {
    document.title = docId ? `${title} · SyncWrite` : HOME_TITLE;
    document.querySelector('meta[name="robots"]')?.setAttribute('content', docId ? 'noindex, nofollow' : 'index, follow');
  }, [docId, title]);
}
