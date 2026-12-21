import { useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { getComments, postComment } from '../api/commentsApi';
import { useAccessSession } from '../../../shared/access/session';
import { errorMessage } from '../model/presentation';

export function useDocumentComments(doc: string) {
  const { session } = useAccessSession();
  const client = useQueryClient();
  const key = ['comments', session.account?.id || 'guest', doc];
  const query = useInfiniteQuery({
    queryKey: key,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => getComments(doc, pageParam, signal),
    getNextPageParam: (page) => page.nextCursor || undefined,
    refetchInterval: 60_000,
    refetchOnMount: 'always',
    staleTime: 30_000,
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return {
    ...query,
    comments: [...(query.data?.pages || [])].reverse().flatMap((page) => page.items),
    busy,
    error: error || (query.error ? errorMessage(query.error) : ''),
    async submit(text: string) {
      if (busy) return false;
      setBusy(true);
      setError('');
      try {
        await postComment(doc, text);
        await client.invalidateQueries({ queryKey: key });
        return true;
      } catch (cause) {
        setError(errorMessage(cause));
        return false;
      } finally {
        setBusy(false);
      }
    },
  };
}
