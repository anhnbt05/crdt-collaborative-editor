import type { Page } from '@playwright/test';
import type { Account, DocumentAccess } from '../../../shared/access';
import type {
  DocumentComment,
  WorkspaceOverview,
  WorkspaceDocument,
} from '../../../shared/workspace';

export const uiOwner: Account = {
  id: '00000000-0000-4000-8000-000000000011',
  name: 'Linh Nguyễn',
  email: 'linh@syncwrite.invalid',
  systemRole: 'user',
};
export const uiDocument = {
  id: '00000000-0000-4000-8000-000000000021',
  title: 'Kế hoạch cho một khởi đầu mới',
  ownerName: uiOwner.name,
  role: 'owner' as const,
  updatedAt: Date.UTC(2026, 11, 21, 7, 30),
};
export async function mockCollaborationUi(
  page: Page,
  theme: string,
  role: DocumentAccess['role'] = 'owner',
) {
  const changes: object[] = [];
  let failComment = false;
  let data: DocumentAccess = {
    role,
    owner: uiOwner,
    linkRole: null,
    collaborators: [
      {
        account: {
          id: '00000000-0000-4000-8000-000000000012',
          name: 'Minh Trần',
          email: 'minh@syncwrite.invalid',
        },
        role: 'editor',
      },
    ],
    invitations: [
      {
        email: 'ha.nguyen@syncwrite.invalid',
        role: 'viewer',
        expires: Date.now() + 86400000,
        delivery: 'sent',
      },
    ],
  };
  const documents: WorkspaceDocument[] = [
    uiDocument,
    {
      ...uiDocument,
      id: '00000000-0000-4000-8000-000000000022',
      title: 'Những ghi chú trong tuần',
    },
    {
      ...uiDocument,
      id: '00000000-0000-4000-8000-000000000023',
      title: 'Một góc dành cho ý tưởng',
    },
  ];
  const comments: DocumentComment[] = [
    {
      id: 'c1',
      author: 'Minh Trần',
      authorUserId: '00000000-0000-4000-8000-000000000012',
      text: 'Mình đã thêm phần mục tiêu. Bạn xem lại giúp mình nhé.',
      createdAt: Date.UTC(2026, 11, 21, 7, 20),
    },
    {
      id: 'c2',
      author: uiOwner.name,
      authorUserId: uiOwner.id,
      text: 'Ổn rồi, chúng mình sẽ cùng hoàn thiện phần tiếp theo.',
      createdAt: Date.UTC(2026, 11, 21, 7, 35),
    },
  ];
  const overview: WorkspaceOverview = {
    workspace: {
      id: 'workspace-ui',
      name: 'Góc viết của Linh',
      theme,
      background: 'default',
      backgroundImage: null,
      revision: 0,
    },
    documents: [],
    invitations: [
      {
        id: 'i1',
        documentId: 'another-document',
        title: 'Ghi chú buổi họp',
        sender: 'Minh Trần',
        role: 'editor',
        expires: Date.now() + 86400000,
      },
    ],
    notifications: [
      {
        id: 'n1',
        documentId: 'another-document',
        title: 'Minh Trần đã mời bạn cộng tác',
        read: false,
        createdAt: Date.UTC(2026, 11, 21, 7, 20),
      },
    ],
  };
  await page.addInitScript((theme) => localStorage.setItem('crdt-editor:theme', theme), theme);
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      const body = route.request().method() === 'POST' ? route.request().postDataJSON() : undefined;
      if (url.pathname === '/api/auth/session')
        return route.fulfill({
          json: {
            enabled: true,
            account: uiOwner,
            workspace: overview.workspace,
            features: { managedAuth: true, workspace: true, email: true, google: true },
          },
        });
      if (url.pathname === '/api/workspace') {
        if (body)
          Object.assign(overview.workspace, body, { revision: overview.workspace.revision + 1 });
        return route.fulfill({ json: body ? overview.workspace : overview });
      }
      if (url.pathname === '/api/workspace/documents')
        return route.fulfill({
          json: {
            items: documents.filter((document) =>
              document.title.includes(url.searchParams.get('search') || ''),
            ),
            nextCursor: null,
          },
        });
      if (url.pathname === '/api/workspace/invitations' && body) {
        overview.invitations = overview.invitations.filter((invitation) => invitation.id !== body.id);
        return route.fulfill({ json: { success: true } });
      }
      if (url.pathname === '/api/documents/access') {
        if (body) {
          changes.push(body);
          if ('linkRole' in body) data = { ...data, linkRole: body.linkRole };
          else if (body.email && body.role)
            data = {
              ...data,
              invitations: [
                ...(data.invitations || []).filter((entry) => entry.email !== body.email),
                {
                  email: body.email,
                  role: body.role,
                  expires: Date.now() + 86400000,
                  delivery: body.notify === false ? 'disabled' : 'pending',
                },
              ],
              invitationToken: 'synthetic-private-invitation',
              invitationNotification: body.notify === false ? 'disabled' : 'queued',
            };
          else if (body.email)
            data = {
              ...data,
              invitations: data.invitations?.filter((entry) => entry.email !== body.email),
              collaborators: data.collaborators?.filter(
                (entry) => entry.account.email !== body.email,
              ),
              invitationToken: undefined,
            };
        }
        return route.fulfill({ json: data });
      }
      if (url.pathname === '/api/documents/comments') {
        if (body) {
          if (failComment) return route.fulfill({ status: 503, json: { error: 'request-failed' } });
          comments.push({
            id: `c${comments.length + 1}`,
            author: uiOwner.name,
            text: body.text,
            createdAt: Date.now(),
          });
        }
        return route.fulfill({ json: { items: comments, nextCursor: null } });
      }
      return route.continue();
    },
  );
  return {
    changes,
    failComment: (value: boolean) => {
      failComment = value;
    },
  };
}
