import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApplication } from '../../server/src/bootstrap/createApplication';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import type { MailMessage } from '../../server/src/application/ports/mail';
import type { WorkspaceOverview } from '../../shared/workspace';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';
import { EmailOutbox } from '../../server/src/infrastructure/mail/outbox';
import { PostgresDocumentSearch } from '../../server/src/infrastructure/ai/documentSearch';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { seedRichDocument } from './crdt-structure';

// CI uses a dedicated Postgres service. Local runs explicitly opt in with a test database URL.
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  'verified SQL accounts and personal workspaces',
  () => {
    let runtime: Awaited<ReturnType<typeof createApplication>>;
    let directory: string;
    const mailbox: MailMessage[] = [];
    const emails: string[] = [];
    const origin = 'http://127.0.0.1:5173';
    const password = 'Synthetic-password-123';
    const request = (path: string, cookie = '', body?: object, method = body ? 'POST' : 'GET') =>
      fetch(runtime.server.httpURL + path, {
        method,
        headers: {
          Cookie: cookie,
          Origin: origin,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: 'manual',
      });
    beforeAll(async () => {
      directory = await mkdtemp(join(tmpdir(), 'syncwrite-sql-tests-'));
      runtime = await createApplication(
        {
          port: 0,
          quiet: true,
          stopOnSignals: false,
          dataDirectory: directory,
          security: { allowedOrigins: [origin], requestsPerMinute: 6000 },
        },
        {
          DATABASE_URL: process.env.TEST_DATABASE_URL,
          BETTER_AUTH_URL: origin,
          BETTER_AUTH_SECRET: `synthetic-test-only-${randomUUID()}-${randomUUID()}`,
          GOOGLE_CLIENT_ID: 'synthetic-google-client',
          GOOGLE_CLIENT_SECRET: 'synthetic-google-secret',
        },
        {
          async send(message) {
            mailbox.push(message);
          },
        },
      );
      await runtime.server.listen();
    }, 30_000);
    afterAll(async () => {
      await runtime?.server.destroy();
      const { pool } = connectDatabase(process.env.TEST_DATABASE_URL!);
      try {
        await pool.query('delete from syncwrite.email_outbox where recipient = any($1::text[])', [
          emails,
        ]);
        await pool.query(
          'delete from syncwrite.documents where owner_id in (select id from syncwrite.users where email = any($1::text[]))',
          [emails],
        );
        await pool.query('delete from syncwrite.users where email = any($1::text[])', [emails]);
      } finally {
        await pool.end();
        if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
          throw new Error('Unsafe test cleanup target');
        await rm(directory, { recursive: true, force: true });
      }
    });
    async function signup(name: string, checkUnverified = false) {
      const email = `integration-${randomUUID()}@syncwrite.invalid`;
      emails.push(email);
      const result = checkUnverified
        ? await request('/api/auth/sign-up/email', '', {
            email,
            name,
            password,
          })
        : await runtime.access.identity.auth.api.signUpEmail({
            body: { email, name, password },
            asResponse: true,
          });
      expect(result.status).toBe(200);
      expect((await request('/api/auth/session')).status).toBe(200);
      if (checkUnverified)
        expect((await request('/api/auth/sign-in/email', '', { email, password })).status).toBe(
          403,
        );
      await runtime.mail.flush();
      await vi.waitFor(async () => {
        await runtime.mail.flush();
        expect(mailbox.some((m) => m.to === email)).toBe(true);
      });
      const mail = mailbox.find((m) => m.to === email)!;
      expect(mail?.html).toContain('>Xác nhận email</a>');
      expect(mail.html).toContain('role="presentation"');
      expect(mail.text).toContain(`Email\n${email}`);
      expect(mail.text).toContain('Hiệu lực\n1 giờ');
      expect(mail.text).toContain('Nếu bạn không tạo tài khoản SyncWrite');
      const verification = new URL(mail.html.match(/href="([^"]+)"/)![1].replaceAll('&amp;', '&'));
      const token = new URLSearchParams(verification.hash.slice(1)).get('verify')!;
      expect(
        (await request(`/api/auth/verify-email?token=${encodeURIComponent(token)}`)).status,
      ).toBe(200);
      const login = checkUnverified
        ? await request('/api/auth/sign-in/email', '', { email, password })
        : await runtime.access.identity.auth.api.signInEmail({
            body: { email, password },
            asResponse: true,
          });
      expect(login.status).toBe(200);
      const cookie = login.headers.get('set-cookie')!.split(';')[0];
      expect(cookie).toContain('session_token');
      const session = (await (await request('/api/auth/session', cookie)).json()) as {
        account: { id: string };
      };
      expect(session.account).not.toBeNull();
      return { email, cookie, id: session.account.id };
    }
    async function googleLogin(
      profile: { email: string; subject: string; verified: boolean },
      startWithHttp = false,
    ) {
      const context = await runtime.access.identity.auth.$context;
      const provider = context.socialProviders.find((candidate) => candidate.id === 'google')!;
      // Only Google's network boundary is mocked. Native state/cookie handling,
      // account linking, sessions, SQL persistence and application ACLs remain real.
      const exchange = vi.spyOn(provider, 'validateAuthorizationCode').mockResolvedValue({
        accessToken: 'synthetic-google-access-token',
        idToken: 'synthetic-provider-id-token',
        scopes: ['openid', 'email', 'profile'],
      });
      const userInfo = vi.spyOn(provider, 'getUserInfo').mockResolvedValue({
        user: {
          email: profile.email,
          emailVerified: profile.verified,
          name: 'Google profile name',
        },
        data: { sub: profile.subject, email: profile.email, email_verified: profile.verified },
      });
      try {
        const body = {
          provider: 'google' as const,
          callbackURL: origin,
          errorCallbackURL: origin,
          disableRedirect: true,
        };
        const start = startWithHttp
          ? await request('/api/auth/sign-in/social', '', body)
          : await runtime.access.identity.auth.api.signInSocial({ body, asResponse: true });
        expect(start.status).toBe(200);
        const authorization = new URL((await start.json()).url);
        const state = authorization.searchParams.get('state')!;
        expect(state).toBeTruthy();
        const stateCookie = start.headers
          .getSetCookie()
          .map((cookie) => cookie.split(';')[0])
          .join('; ');
        const response = await request(
          `/api/auth/callback/google?state=${encodeURIComponent(state)}&code=synthetic-google-code`,
          stateCookie,
        );
        expect(response.status).toBe(302);
        expect(exchange).toHaveBeenCalledOnce();
        const cookie =
          response.headers
            .getSetCookie()
            .map((entry) => entry.split(';')[0])
            .find((entry) => entry.includes('session_token=')) || '';
        return { response, cookie };
      } finally {
        exchange.mockRestore();
        userInfo.mockRestore();
      }
    }
    it('gates login on verification and creates exactly one private workspace', async () => {
      const owner = await signup('SQL Owner', true);
      const first = (await (
        await request('/api/workspace', owner.cookie)
      ).json()) as WorkspaceOverview;
      const second = (await (
        await request('/api/workspace', owner.cookie)
      ).json()) as WorkspaceOverview;
      expect(first.workspace.id).toBe(second.workspace.id);
      expect(first.documents).toEqual([]);
      expect((await request('/api/workspace')).status).toBe(401);
      const updated = await request('/api/workspace', owner.cookie, {
        ...first.workspace,
        background: 'sage',
        name: 'My calm workspace',
      });
      expect(updated.status).toBe(200);
      expect((await request('/api/workspace', owner.cookie, first.workspace)).status).toBe(409);
      expect((await request('/api/auth/sign-out', owner.cookie, {})).status).toBe(200);
      expect((await request('/api/workspace', owner.cookie)).status).toBe(401);
    }, 30_000);
    it('isolates document permissions, supports silent invitations and owner deletion', async () => {
      const owner = await signup('Document Owner');
      const peer = await signup('Document Peer');
      const created = await request('/api/documents', owner.cookie, {
        title: 'A private SQL document',
      });
      expect(created.status).toBe(201);
      const { docName: id } = (await created.json()) as { docName: string };
      const access = `/api/documents/access?doc=${id}`;
      expect((await request(access, peer.cookie)).status).toBe(403);
      expect(
        (await request(`/api/documents/${id}`, peer.cookie, { confirmation: id }, 'DELETE')).status,
      ).toBe(403);
      const before = mailbox.length;
      const invited = await request(access, owner.cookie, {
        email: peer.email,
        role: 'commenter',
        notify: false,
      });
      expect(invited.status).toBe(200);
      await runtime.mail.flush();
      expect(mailbox.length).toBe(before);
      const pending = (await (
        await request('/api/workspace', peer.cookie)
      ).json()) as WorkspaceOverview;
      expect(pending.invitations).toHaveLength(1);
      expect(pending).not.toHaveProperty('notifications');
      expect((await request('/api/workspace/notifications', peer.cookie, {})).status).toBe(404);
      expect(
        (
          await request('/api/workspace/invitations', owner.cookie, {
            id: pending.invitations[0].id,
            accept: true,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await request('/api/workspace/invitations', peer.cookie, {
            id: pending.invitations[0].id,
            accept: true,
          })
        ).status,
      ).toBe(200);
      expect(await (await request(access, peer.cookie)).json()).toEqual({
        role: 'commenter',
      });
      expect(
        (
          await request(`/api/documents/comments?doc=${id}`, peer.cookie, {
            text: 'A permitted comment',
          })
        ).status,
      ).toBe(200);
      expect((await request(access, peer.cookie, { linkRole: 'editor' })).status).toBe(403);
      expect(
        (
          await request(`/api/documents/${id}/title`, peer.cookie, {
            title: 'Denied rename',
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(`/api/documents/${id}/title`, owner.cookie, {
            title: 'Renamed through Yjs',
          })
        ).status,
      ).toBe(200);
      const renamed = (await (
        await request('/api/workspace', owner.cookie)
      ).json()) as WorkspaceOverview;
      expect(renamed.documents[0].title).toBe('Renamed through Yjs');
      const anotherEmail = `invited-${randomUUID()}@syncwrite.invalid`;
      emails.push(anotherEmail);
      const notified = await request(access, owner.cookie, {
        email: anotherEmail,
        role: 'viewer',
      });
      expect(notified.status).toBe(200);
      expect((await notified.json()).invitationNotification).toBe('queued');
      await vi.waitFor(async () => {
        await runtime.mail.flush();
        expect(mailbox.some((message) => message.to === anotherEmail)).toBe(true);
      });
      expect(
        (await request(`/api/documents/${id}`, owner.cookie, { confirmation: id }, 'DELETE'))
          .status,
      ).toBe(200);
      const dashboard = (await (
        await request('/api/workspace', owner.cookie)
      ).json()) as WorkspaceOverview;
      expect(dashboard.documents).toHaveLength(0);
      expect((await request(`/api/history?doc=${id}`, peer.cookie)).status).toBe(403);
    }, 30_000);
    it('links verified same-email Google sign-in to the existing account, workspace and documents', async () => {
      const owner = await signup('My chosen display name');
      const original = (await (
        await request('/api/workspace', owner.cookie)
      ).json()) as WorkspaceOverview;
      expect(
        (
          await request('/api/workspace', owner.cookie, {
            ...original.workspace,
            name: 'My existing workspace',
            background: 'sage',
          })
        ).status,
      ).toBe(200);
      const created = await request('/api/documents', owner.cookie, { title: 'Keep my document' });
      expect(created.status).toBe(201);
      const { docName } = await created.json();
      expect((await request('/api/auth/sign-out', owner.cookie, {})).status).toBe(200);

      const profile = { email: owner.email.toUpperCase(), subject: randomUUID(), verified: true };
      const google = await googleLogin(profile, true);
      expect(new URL(google.response.headers.get('location')!).searchParams.has('error')).toBe(
        false,
      );
      expect(google.cookie).toContain('session_token=');
      const session = await (await request('/api/auth/session', google.cookie)).json();
      expect(session.account).toMatchObject({
        id: owner.id,
        email: owner.email,
        name: 'My chosen display name',
      });
      const overview = (await (
        await request('/api/workspace', google.cookie)
      ).json()) as WorkspaceOverview;
      expect(overview.workspace).toMatchObject({
        id: original.workspace.id,
        name: 'My existing workspace',
        background: 'sage',
      });
      expect(overview.documents.map((doc) => doc.id)).toContain(docName);
      expect(
        await (await request(`/api/documents/access?doc=${docName}`, google.cookie)).json(),
      ).toMatchObject({ role: 'owner' });
      expect((await request('/api/auth/sign-out', google.cookie, {})).status).toBe(200);
      const passwordLogin = await runtime.access.identity.auth.api.signInEmail({
        body: { email: owner.email, password },
        asResponse: true,
      });
      expect(passwordLogin.status).toBe(200);
      const again = await googleLogin(profile);
      expect((await (await request('/api/auth/session', again.cookie)).json()).account.id).toBe(
        owner.id,
      );
      const { pool } = connectDatabase(process.env.TEST_DATABASE_URL!);
      try {
        expect(
          (
            await pool.query('select id from syncwrite.users where lower(email) = $1', [
              owner.email,
            ])
          ).rows,
        ).toEqual([{ id: owner.id }]);
        expect(
          (await pool.query('select id from syncwrite.workspaces where owner_id = $1', [owner.id]))
            .rowCount,
        ).toBe(1);
        expect(
          (
            await pool.query(
              'select provider_id from syncwrite.accounts where user_id = $1 order by provider_id',
              [owner.id],
            )
          ).rows,
        ).toEqual([{ provider_id: 'credential' }, { provider_id: 'google' }]);
        const tokens = (
          await pool.query(
            "select access_token,id_token from syncwrite.accounts where user_id=$1 and provider_id='google'",
            [owner.id],
          )
        ).rows[0];
        expect(tokens.access_token).toBeTruthy();
        expect(tokens.access_token).not.toBe('synthetic-google-access-token');
        expect(tokens.id_token).toBeNull();
      } finally {
        await pool.end();
      }
      const unverified = await googleLogin({ ...profile, verified: false });
      expect(new URL(unverified.response.headers.get('location')!).searchParams.get('error')).toBe(
        'email_not_verified',
      );
      expect(unverified.cookie).toBe('');
    }, 30_000);
    it('requires both local and Google email verification before linking identities', async () => {
      const owner = await signup('Verified owner');
      const unverifiedGoogle = await googleLogin({
        email: owner.email,
        subject: randomUUID(),
        verified: false,
      });
      expect(unverifiedGoogle.cookie).toBe('');
      expect(
        new URL(unverifiedGoogle.response.headers.get('location')!).searchParams.get('error'),
      ).toBeTruthy();
      const email = `unverified-${randomUUID()}@syncwrite.invalid`;
      emails.push(email);
      await runtime.access.identity.auth.api.signUpEmail({
        body: { email, name: 'Unverified local', password },
      });
      const unverifiedLocal = await googleLogin({ email, subject: randomUUID(), verified: true });
      expect(unverifiedLocal.cookie).toBe('');
      expect(
        new URL(unverifiedLocal.response.headers.get('location')!).searchParams.get('error'),
      ).toBe('account_not_linked');
      const { pool } = connectDatabase(process.env.TEST_DATABASE_URL!);
      try {
        const ids = (await pool.query('select id from syncwrite.users where email = $1', [email]))
          .rows;
        expect(ids).toHaveLength(1);
        expect(
          (
            await pool.query(
              'select id from syncwrite.accounts where provider_id = $1 and user_id = any($2::text[])',
              ['google', [owner.id, ids[0].id]],
            )
          ).rowCount,
        ).toBe(0);
      } finally {
        await pool.end();
      }
    }, 30_000);
    it('rejects self-service password recovery without generating email or revoking sessions', async () => {
      const owner = await signup('No self-service recovery');
      const mailCount = mailbox.filter((message) => message.to === owner.email).length;
      const requestReset = await request('/api/auth/request-password-reset', '', {
        email: owner.email,
      });
      expect(requestReset.status).toBe(404);
      const reset = await request('/api/auth/reset-password', '', {
        token: 'synthetic-token',
        newPassword: 'Updated-synthetic-password-123',
      });
      expect(reset.status).toBe(404);
      expect((await request('/api/auth/reset-password/synthetic-token')).status).toBe(404);
      await runtime.mail.flush();
      expect(mailbox.filter((message) => message.to === owner.email)).toHaveLength(mailCount);
      expect((await request('/api/workspace', owner.cookie)).status).toBe(200);
    }, 30_000);
    it('paginates owned/shared lists and comments without duplicates at sub-millisecond timestamp boundaries', async () => {
      const owner = await signup('Paged owner');
      const peer = await signup('Paged peer');
      const ownWorkspace = (await (await request('/api/workspace', owner.cookie)).json()).workspace
        .id;
      const peerWorkspace = (await (await request('/api/workspace', peer.cookie)).json()).workspace
        .id;
      const { pool } = connectDatabase(process.env.TEST_DATABASE_URL!);
      const rows = Array.from({ length: 25 }, (_, index) => {
        const id = randomUUID();
        return {
          id,
          storage_key: documentStorageKey(id),
          owner_id: owner.id,
          workspace_id: ownWorkspace,
          title:
            index === 0
              ? '100% plan'
              : index === 1
                ? '100x plan'
                : `Report ${String(index).padStart(2, '0')}`,
          updated_at: `2026-12-21T00:00:00.${String(index + 1).padStart(6, '0')}Z`,
        };
      });
      try {
        await pool.query(
          `insert into syncwrite.documents(id,storage_key,owner_id,workspace_id,title,updated_at)
          select * from jsonb_to_recordset($1::jsonb) as d(id text,storage_key text,owner_id text,workspace_id text,title text,updated_at timestamptz)`,
          [JSON.stringify(rows)],
        );
        const sharedId = randomUUID();
        const hiddenId = randomUUID();
        for (const id of [sharedId, hiddenId])
          await pool.query(
            'insert into syncwrite.documents(id,storage_key,owner_id,workspace_id,title,link_role) values ($1,$2,$3,$4,$5,$6)',
            [id, documentStorageKey(id), peer.id, peerWorkspace, 'Peer document', 'editor'],
          );
        await pool.query(
          'insert into syncwrite.document_members(document_id,user_id,role) values ($1,$2,$3)',
          [sharedId, owner.id, 'viewer'],
        );
        expect((await request('/api/workspace/documents')).status).toBe(401);
        for (const sort of ['recent', 'name']) {
          const collected: string[] = [];
          let cursor = '';
          do {
            const response = await request(
              `/api/workspace/documents?section=mine&sort=${sort}&limit=7${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
              owner.cookie,
            );
            expect(response.status).toBe(200);
            const page = await response.json();
            expect(page.items.length).toBeLessThanOrEqual(7);
            collected.push(...page.items.map((doc: { id: string }) => doc.id));
            cursor = page.nextCursor || '';
          } while (cursor);
          expect(collected).toHaveLength(25);
          expect(new Set(collected)).toEqual(new Set(rows.map((doc) => doc.id)));
        }
        const shared = await (
          await request('/api/workspace/documents?section=shared', owner.cookie)
        ).json();
        expect(shared.items).toHaveLength(1);
        expect(shared.items[0]).toMatchObject({ id: sharedId, role: 'editor' });
        const search = await (
          await request('/api/workspace/documents?section=mine&search=100%25', owner.cookie)
        ).json();
        expect(search.items.map((doc: { title: string }) => doc.title)).toEqual(['100% plan']);
        const head = await (
          await request('/api/workspace/documents?section=mine&limit=7', owner.cookie)
        ).json();
        expect(
          (
            await request(
              `/api/workspace/documents?section=mine&search=changed&cursor=${head.nextCursor}`,
              owner.cookie,
            )
          ).status,
        ).toBe(400);
        expect(
          (
            await request(
              `/api/workspace/documents?section=mine&cursor=${head.nextCursor}`,
              peer.cookie,
            )
          ).status,
        ).toBe(400);
        expect(
          (await (await request('/api/workspace?includeDocuments=false', owner.cookie)).json())
            .documents,
        ).toEqual([]);
        expect(
          (await (await request('/api/workspace', owner.cookie)).json()).documents,
        ).toHaveLength(20);
        const comments = Array.from({ length: 125 }, (_, index) => ({
          id: randomUUID(),
          created_at: `2026-12-21T00:00:00.${String(index + 1).padStart(6, '0')}Z`,
        }));
        await pool.query(
          `insert into syncwrite.comments(id,document_id,author,author_user_id,text,created_at)
          select c.id,$2,'Paged owner',$3,'Synthetic comment',c.created_at from jsonb_to_recordset($1::jsonb) as c(id text,created_at timestamptz)`,
          [JSON.stringify(comments), rows[0].id, owner.id],
        );
        const commentIds: string[] = [];
        let cursor = '';
        do {
          const page = await (
            await request(
              `/api/documents/comments?doc=${rows[0].id}&limit=50${cursor ? `&cursor=${cursor}` : ''}`,
              owner.cookie,
            )
          ).json();
          expect(page.items.length).toBeLessThanOrEqual(50);
          expect(
            page.items.every(
              (comment: { authorUserId: string }) => comment.authorUserId === owner.id,
            ),
          ).toBe(true);
          commentIds.push(...page.items.map((comment: { id: string }) => comment.id));
          cursor = page.nextCursor || '';
        } while (cursor);
        expect(commentIds).toHaveLength(125);
        expect(new Set(commentIds).size).toBe(125);
      } finally {
        await pool.end();
      }
    });
    it('sends a Google sign-in guide on duplicate registration without adding a password or changing the account', async () => {
      const email = `google-guide-${randomUUID()}@syncwrite.invalid`;
      emails.push(email);
      const login = await googleLogin({ email, subject: randomUUID(), verified: true });
      const original = await runtime.access.account(runtime.access.token(login.cookie));
      const response = await request('/api/auth/sign-up/email', '', {
        email,
        name: 'Replacement name',
        password,
      });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.token).toBeNull();
      expect(body.user.emailVerified).toBe(false);
      await vi.waitFor(async () => {
        await runtime.mail.flush();
        expect(mailbox.filter((message) => message.to === email)).toHaveLength(1);
      });
      const guide = mailbox.find((message) => message.to === email)!;
      expect(guide.text).toContain('chọn “Tiếp tục với Google”');
      expect(guide.html).not.toContain('#verify=');
      expect(guide.html.match(/href="([^"]+)"/)?.[1]).toBe(origin);
      const credentials = await runtime.db.$client.query(
        'select provider_id, password is not null as has_password from syncwrite.accounts where user_id=$1',
        [original!.id],
      );
      expect(credentials.rows).toEqual([{ provider_id: 'google', has_password: false }]);
      runtime.access.invalidate();
      expect(await runtime.access.account(runtime.access.token(login.cookie))).toEqual(original);
      const passwordLogin = await runtime.access.identity.auth.api.signInEmail({
        body: { email, password },
        asResponse: true,
      });
      expect(passwordLogin.status).toBe(401);
    });

    it('keeps the original password and profile when a verified password account registers again', async () => {
      const owner = await signup('Original password owner');
      await runtime.db.$client.query(
        "update syncwrite.email_outbox set created_at=now()-interval '11 minutes' where recipient=$1",
        [owner.email],
      );
      const replacement = 'Different-password-456';
      const response = await request('/api/auth/sign-up/email', '', {
        email: owner.email,
        name: 'Different name',
        password: replacement,
      });
      expect(response.status).toBe(200);
      await vi.waitFor(async () => {
        await runtime.mail.flush();
        expect(mailbox.filter((message) => message.to === owner.email)).toHaveLength(2);
      });
      const guide = mailbox.filter((message) => message.to === owner.email).at(-1)!;
      expect(guide.text).toContain('email và mật khẩu hiện tại');
      expect(guide.text).not.toContain('Tiếp tục với Google');
      expect((await runtime.access.account(runtime.access.token(owner.cookie)))!.name).toBe(
        'Original password owner',
      );
      const good = await runtime.access.identity.auth.api.signInEmail({
        body: { email: owner.email, password },
        asResponse: true,
      });
      const bad = await runtime.access.identity.auth.api.signInEmail({
        body: { email: owner.email, password: replacement },
        asResponse: true,
      });
      expect(good.status).toBe(200);
      expect(bad.status).toBe(401);
    });

    it('resends verification for a pending registration and applies the same cooldown to resend requests', async () => {
      const email = `pending-guide-${randomUUID()}@syncwrite.invalid`;
      emails.push(email);
      const signUp = (chosenPassword: string) =>
        runtime.access.identity.auth.api.signUpEmail({
          body: { email, name: 'Pending owner', password: chosenPassword },
          asResponse: true,
        });
      expect((await signUp(password)).status).toBe(200);
      await runtime.mail.flush();
      await runtime.db.$client.query(
        "update syncwrite.email_outbox set created_at=now()-interval '11 minutes' where recipient=$1",
        [email],
      );
      expect((await signUp('Unaccepted-new-password-456')).status).toBe(200);
      await vi.waitFor(async () => {
        await runtime.mail.flush();
        expect(mailbox.filter((message) => message.to === email)).toHaveLength(2);
      });
      const confirmation = mailbox.filter((message) => message.to === email).at(-1)!;
      expect(confirmation.subject).toContain('Xác nhận email');
      expect(confirmation.text).not.toContain('Bạn đã có tài khoản');
      const resent = await runtime.access.identity.auth.api.sendVerificationEmail({
        body: { email },
        asResponse: true,
      });
      expect(resent.status).toBe(200);
      await runtime.mail.flush();
      expect(mailbox.filter((message) => message.to === email)).toHaveLength(2);
      const link = new URL(confirmation.html.match(/href="([^"]+)"/)![1].replaceAll('&amp;', '&'));
      const token = new URLSearchParams(link.hash.slice(1)).get('verify')!;
      expect(
        (await request(`/api/auth/verify-email?token=${encodeURIComponent(token)}`)).status,
      ).toBe(200);
      expect(
        (
          await runtime.access.identity.auth.api.signInEmail({
            body: { email, password },
            asResponse: true,
          })
        ).status,
      ).toBe(200);
    });

    it('enforces durable authentication email quotas across concurrent requests, delivery and new queue instances', async () => {
      const email = `quota-${randomUUID()}@syncwrite.invalid`;
      emails.push(email);
      const limits = { cooldownSeconds: 600, maxPerDay: 5 };
      const message = {
        to: email,
        subject: 'Synthetic authentication guide',
        html: '<p>Guide</p>',
        text: 'Guide',
      };
      const queue = new EmailOutbox(runtime.db, runtime.mail.sender);
      const count = async () =>
        Number(
          (
            await runtime.db.$client.query(
              'select count(*) as count from syncwrite.email_outbox where recipient=$1',
              [email],
            )
          ).rows[0].count,
        );
      await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          queue.enqueueAuthentication(
            {
              ...message,
              to: index % 2 ? email.toUpperCase() : email,
            },
            limits,
          ),
        ),
      );
      expect(await count()).toBe(1);
      await runtime.mail.flush();
      expect(mailbox.filter((message) => message.to === email)).toHaveLength(1);
      for (let index = 1; index < 5; index++) {
        await runtime.db.$client.query(
          "update syncwrite.email_outbox set created_at=now()-interval '11 minutes' where recipient=$1",
          [email],
        );
        await queue.enqueueAuthentication(message, limits);
      }
      expect(await count()).toBe(5);
      await runtime.db.$client.query(
        "update syncwrite.email_outbox set created_at=now()-interval '11 minutes' where recipient=$1",
        [email],
      );
      const restarted = new EmailOutbox(runtime.db, runtime.mail.sender);
      await restarted.enqueueAuthentication(message, limits);
      expect(await count()).toBe(5);
      await runtime.db.$client.query(
        "update syncwrite.email_outbox set created_at=now()-interval '25 hours' where recipient=$1",
        [email],
      );
      await restarted.enqueueAuthentication(message, limits);
      expect(await count()).toBe(6);
      await runtime.mail.flush();
    });

    it('does not let received document invitations consume the new account verification quota', async () => {
      const owner = await signup('Invitation sender');
      const document = await runtime.access.create(runtime.access.token(owner.cookie));
      const email = `invited-new-${randomUUID()}@syncwrite.invalid`;
      emails.push(email);
      for (let index = 0; index < 5; index++) {
        await runtime.db.$client.query(
          `insert into syncwrite.email_outbox
          (id,document_id,recipient,subject,content,status) values ($1,$2,$3,'Synthetic invitation','{"html":"","text":""}','sent')`,
          [randomUUID(), document, email],
        );
      }
      const response = await runtime.access.identity.auth.api.signUpEmail({
        body: { email, name: 'Invited recipient', password },
        asResponse: true,
      });
      expect(response.status).toBe(200);
      await vi.waitFor(async () => {
        await runtime.mail.flush();
        expect(
          mailbox.some(
            (message) => message.to === email && message.subject.includes('Xác nhận email'),
          ),
        ).toBe(true);
      });
    });

    it('limits both public mail-producing endpoints per client IP without exposing account state', async () => {
      const email = `ip-guide-${randomUUID()}@syncwrite.invalid`;
      emails.push(email);
      await googleLogin({ email, subject: randomUUID(), verified: true });
      for (const endpoint of ['sign-up/email', 'send-verification-email']) {
        const send = (ip: string) =>
          fetch(`${runtime.server.httpURL}/api/auth/${endpoint}`, {
            method: 'POST',
            headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
            body: JSON.stringify(
              endpoint === 'sign-up/email'
                ? { email, name: 'Synthetic registration', password }
                : { email },
            ),
          });
        for (let index = 0; index < 10; index++)
          expect((await send('198.51.100.17')).status).toBe(200);
        expect((await send('198.51.100.17')).status).toBe(429);
        expect((await send('198.51.100.18')).status).toBe(200);
      }
      await runtime.mail.flush();
      expect(mailbox.filter((message) => message.to === email)).toHaveLength(1);
    }, 30_000);

    it('commits approved sharing and its receipt together, serializes replays and rejects stale approval', async () => {
      const owner = await signup('AI sharing owner');
      const session = runtime.access.token(owner.cookie);
      const document = await runtime.access.create(session, 'AI sharing');
      const email = `ai-invite-${randomUUID()}@syncwrite.invalid`;
      emails.push(email);
      const before = await runtime.access.sharing(document, session);
      const approval = {
        expectedRevision: before.revision,
        receipt: {
          id: randomUUID(), actor: owner.id, fingerprint: 'a'.repeat(64),
          expiresAt: Date.now() + 86400_000, result: { id: document, applied: true },
        },
      };
      const body = { email, role: 'viewer' };
      await Promise.all([
        runtime.access.share(document, session, body, approval),
        runtime.access.share(document, session, body, approval),
      ]);
      const counts = await runtime.db.$client.query(
        `select (select count(*) from syncwrite.ai_sharing_receipts where actor_id=$1 and action_id=$2) as receipts,
          (select count(*) from syncwrite.email_outbox where recipient=$3) as deliveries`,
        [owner.id, approval.receipt.id, email],
      );
      expect(counts.rows[0]).toEqual({ receipts: '1', deliveries: '1' });
      await runtime.access.share(document, session, { email, role: 'commenter', notify: false });
      await runtime.access.share(document, session, body, approval);
      expect((await runtime.access.sharing(document, session)).members).toEqual([{ email, role: 'commenter' }]);
      await expect(runtime.access.share(document, session, body, {
        ...approval, receipt: { ...approval.receipt, id: randomUUID() },
      })).rejects.toMatchObject({ status: 409, message: 'document_changed' });
      await expect(runtime.access.share(document, session, body, {
        ...approval, receipt: { ...approval.receipt, fingerprint: 'b'.repeat(64) },
      })).rejects.toMatchObject({ status: 409, message: 'action_payload_changed' });
      expect((await runtime.access.sharing(document, session)).members).toEqual([{ email, role: 'commenter' }]);
    });
    it('finds an edit through document search as soon as the editor has saved it', async () => {
      const { cookie, id: account } = await signup('Search owner');
      const created = await request('/api/documents', cookie, { title: 'Notes' });
      expect(created.status).toBe(201);
      const { docName: name } = (await created.json()) as { docName: string };
      const files = new FileDocumentPersistence(directory);
      const search = new PostgresDocumentSearch(runtime.db, (id) => files.load(id));
      expect((await search.search(account, 'zebra')).document_ids).toEqual([]);
      const live = await runtime.server.openDirectConnection(name);
      await live.transact((doc) => {
        seedRichDocument(doc, [{ text: 'zebra crossing' }]);
      });
      await live.disconnect();
      expect((await search.search(account, 'zebra')).document_ids).toEqual([name]);
    });
    it('does not poll an idle queue and wakes for a new delivery or an exhausted lease', async () => {
      await runtime.mail.flush();
      await new Promise((done) => setTimeout(done, 50));
      const query = vi.spyOn(runtime.db.$client, 'query');
      try {
        await new Promise((done) => setTimeout(done, 3200));
        expect(query).not.toHaveBeenCalled();
      } finally {
        query.mockRestore();
      }
      const email = `wake-${randomUUID()}@syncwrite.invalid`;
      emails.push(email);
      await runtime.mail.enqueue({
        to: email,
        subject: 'Wake delivery',
        html: '<p>Wake</p>',
        text: 'Wake',
      });
      await vi.waitFor(() => expect(mailbox.some((message) => message.to === email)).toBe(true));
      const id = randomUUID();
      await runtime.db.$client.query(
        `insert into syncwrite.email_outbox(id,recipient,subject,content,attempts,status,available_at)
        values ($1,$2,'Expired lease','{"html":"not sent","text":"not sent"}',5,'sending',now()-interval '1 second')`,
        [id, email],
      );
      await runtime.mail.flush();
      const row = (
        await runtime.db.$client.query(
          'select status,content from syncwrite.email_outbox where id=$1',
          [id],
        )
      ).rows[0];
      expect(row).toEqual({ status: 'failed', content: { html: '', text: '' } });
      expect(mailbox.filter((message) => message.to === email)).toHaveLength(1);
    });
  },
);
