# Email delivery and Google sign-in

Email delivery and Google sign-in are independent integrations. The application does not need access to a user's Gmail inbox. Google sign-in requests only identity/profile scopes. A small project without its own domain can send transactional messages through a dedicated Gmail account using SMTP.

## Local environment

Copy `server/.env.example` to `server/.env` if it does not exist. Preserve existing database values. The backend loads this ignored file; deployment environment variables take precedence. Open the application at `http://127.0.0.1:5173` so the origin matches the configuration.

The Neon pooled URL belongs in `DATABASE_URL`; the direct URL belongs in `DATABASE_DIRECT_URL`. Set a random `BETTER_AUTH_SECRET` of at least 32 characters and `BETTER_AUTH_URL=http://127.0.0.1:5173`. None of these values belongs in the client, a `VITE_*` variable, Git, screenshots or logs.

## Gmail SMTP without a custom domain

1. Choose a Gmail account for application mail and enable Google 2-Step Verification.
2. Open [Google App Passwords](https://myaccount.google.com/apppasswords), create an app password named `SyncWrite`, and place its 16 characters in `SMTP_PASS` without display spaces. Do not use the normal Google account password.
3. Set `SMTP_USER` to that Gmail address and `MAIL_FROM` to `SyncWrite <that-address@gmail.com>`. Keep `SMTP_HOST=smtp.gmail.com` and `SMTP_PORT=465`.
4. Restart the backend. Register a test account you control and confirm that the email contains an **Xác nhận email** button. Follow it, confirm on the application, then sign in.

Some managed school/work accounts, security-key-only configurations and Advanced Protection accounts do not offer app passwords. See [Google's account requirements](https://support.google.com/accounts/answer/185833). Gmail SMTP is a small-project option with provider sending limits; a verified-domain transactional provider can replace it through the existing mail adapter.

Without a configured sender, the application rejects verification requests and notified invitations instead of pretending to send them. Silent invitations can still be created by an authenticated owner. Account verification requires email delivery independently of the invitation notification setting.

Registration and unsigned verification-resend responses deliberately do not reveal whether an email already belongs to an account. A successful response acknowledges the request; it does not prove that a new message was queued or delivered. Verified accounts do not receive another verification email. An account created with Google may already be verified and have no email/password credential: sign in with Google rather than registering the same address again. The UI must describe this conditional delivery without claiming that an email was sent.

Duplicate registration now queues a sign-in guide for verified accounts, describing their existing Google/password sign-in methods and linking to the configured application origin. Pending accounts receive a verification email instead. Registration never adds a password, changes a profile or signs the caller into an existing account. The resend-verification endpoint retains Better Auth's generic response and sends verification only for pending accounts.

Verification emails and sign-in guides share a durable recipient quota: one queued message per 10 minutes and at most five in a rolling 24 hours. SQL serializes quota checks and insertion for each normalized recipient. The existing outbox retains the counters after delivery/restarts, retries delivery normally and still clears sent bodies. Invitation rows do not consume this quota. No extra service or schema migration is needed. Each public signup/resend endpoint also accepts at most 10 requests per minute per IP through Better Auth. Production relies on Nginx overwriting `X-Forwarded-For` and the backend being reachable only through that trusted proxy, as in the supplied deployment configuration.

## Google OAuth client

1. Create or select a project in [Google Cloud Console](https://console.cloud.google.com/).
2. Configure Google Auth Platform branding/audience and the OAuth consent screen. Use `SyncWrite` as the application name and configure the support/developer contact email. Add test users when the project's testing configuration requires them.
3. Create an OAuth client of type **Web application**.
4. Add the authorized JavaScript origin `http://127.0.0.1:5173` and redirect URI `http://127.0.0.1:5173/api/auth/callback/google`.
5. Put the Client ID in `GOOGLE_CLIENT_ID` and the Client Secret in `GOOGLE_CLIENT_SECRET` in `server/.env`. Restart the backend.
6. For deployment, add the actual HTTPS application origin and `/api/auth/callback/google` redirect to the same client, or use a separate production client. Set production `BETTER_AUTH_URL` and `CRDT_ALLOWED_ORIGINS` to that origin. Complete Google's publishing/branding requirements before opening sign-in to the intended audience.

For the hosted SyncWrite application, add `https://crdt.ngocanh2005it.site` as an authorized JavaScript origin and `https://crdt.ngocanh2005it.site/api/auth/callback/google` as an authorized redirect URI. Set both production `BETTER_AUTH_URL` and `CRDT_ALLOWED_ORIGINS` to `https://crdt.ngocanh2005it.site`. The local entries above can remain alongside these when the same client is used for development. Keep local `server/.env` on its local origin while running the application locally.

Only verified provider emails can access a workspace. If the same email already has a verified password account, Google sign-in automatically links to its existing user ID, workspace and document permissions. The password continues to work, and Google does not overwrite the chosen display name. An existing unverified registration must confirm its email link first; an unverified Google profile cannot link or sign in. Matching ignores email letter case but does not merge different addresses or Gmail aliases. Provider credentials never go to the browser.

References: [Google OAuth web applications](https://developers.google.com/identity/protocols/oauth2/web-server), [Google consent setup](https://developers.google.com/workspace/guides/configure-oauth-consent), [Better Auth Google provider](https://better-auth.com/docs/authentication/google).

## Production secrets and acceptance

Store database, auth, SMTP and Google settings in `/etc/syncwrite/server.env`, owned by root with mode `0600`. The container already receives that file through `--env-file`; it is not copied into the image. Use the application's HTTPS origin in production, not the local example.

`/api/readiness` checks the SQL connection/schema and reports whether email and Google are configured. These flags do not prove credentials are valid or mail reached an inbox. Before declaring the deployment ready, perform a real verification email, Google callback and invitation delivery with an address you control. Never send a live smoke-test email to an arbitrary recipient.

The database outbox retries transient delivery failures with a bounded backoff. SMTP delivery is at least once; a process crash after SMTP acceptance can cause a duplicate email. Sent email bodies are cleared from the outbox. Local automated tests inject a fake sender and never contact Gmail, Resend or Google OAuth.

The SMTP adapter normally reuses pooled connections. If Nodemailer's resolver fails before connection (`EDNS`), it retries through the operating system's resolver and preserves the configured SMTP hostname in `tls.servername`, with certificate validation enabled. It does not retry authentication, TLS or ambiguous socket failures inside the adapter; the outbox owns delivery retries. `MailSender.verify()` checks SMTP connection/authentication without sending a message. A successful verification does not prove inbox delivery. See [Nodemailer's IP-host and TLS-servername guidance](https://nodemailer.com/smtp#general-options).
