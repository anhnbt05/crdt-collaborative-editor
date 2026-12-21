# Account-based system administration

Status: accepted by the project owner on 2026-12-21. Supersedes the temporary shared operator-key boundary.

System administrators authenticate through the existing Better Auth session lifecycle. `users.system_role` is a server-controlled `user | admin` attribute, distinct from document Owner/Editor/Commenter/Viewer roles. Every privileged HTTP operation checks the current session and role against SQL. An administrator role alone does not change document collaboration grants.

Per the owner's request, provisioned administrator accounts use username/password and do not require mailbox ownership or an email confirmation step. Better Auth's username plugin handles password verification and session issuance. The trusted CLI creates the identity with an internal non-routable email required by the underlying auth schema; it is not a claimed real email. Email recovery/verification delivery is blocked for these identities. Normal account signup and email verification remain unchanged.

Username creation and system-role assignment are denied through public account endpoints. Provisioning is an explicit operator action using a direct database connection. New passwords are generated at execution time and never committed. Repeated provisioning preserves existing credentials unless an explicit password reset is requested; a reset revokes the affected sessions. Browser access uses HttpOnly cookies without operator keys or credentials in query caches. Individual account identity is available for future audit logging; a durable administrative audit log is not implemented by this change.
