import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccessSession } from '../../../shared/access/session';
import { errorMessage } from '../../access/model/presentation';
import { getWorkspace } from '../api/workspaceApi';
import { workspaceQueryKeys } from '../api/workspaceQueryKeys';
import { useTheme } from '../../../shared/theme/ThemeContext';
import { isThemeId } from '../../../shared/theme/themes';
import { useWorkspaceActions } from './useWorkspaceActions';
import { useWorkspaceDocuments, type WorkspaceSection } from './useWorkspaceDocuments';

export type { WorkspaceSection } from './useWorkspaceDocuments';

export function usePersonalWorkspace() {
  const { session } = useAccessSession();
  const userId = session.account!.id;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: workspaceQueryKeys.overview(userId),
    queryFn: ({ signal }) => getWorkspace(signal),
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: false,
  });
  const [section, changeSection] = useState<WorkspaceSection>('mine');
  const documents = useWorkspaceDocuments(userId, section);
  const actions = useWorkspaceActions(userId);
  const { setTheme } = useTheme();
  const savedTheme = query.data?.workspace.theme;

  useEffect(() => {
    if (isThemeId(savedTheme)) setTheme(savedTheme);
  }, [savedTheme, setTheme]);

  useEffect(
    () => () => {
      const queryKey = workspaceQueryKeys.overview(userId);
      void client.cancelQueries({ queryKey });
      client.removeQueries({ queryKey });
    },
    [client, userId],
  );

  return {
    ...query,
    ...documents,
    ...actions,
    error: actions.error || (documents.error ? errorMessage(documents.error) : ''),
    section,
    setSection: (value: WorkspaceSection) => {
      changeSection(value);
      actions.clearFeedback();
      documents.resetPages();
    },
  };
}
