# Authenticated document access

SyncWrite uses the deployment environment's OIDC/SSO provider for verified identities. The server validates the identity and creates an authenticated session, while display names and URL or browser storage values remain presentation data. Document access is represented by owner, editor, and viewer permissions checked on WebSocket connections and every document API.

Existing documents without an owner are preserved but remain inaccessible until an operator explicitly assigns ownership. Local drafts are scoped to the authenticated identity and document, remain available as private drafts after logout or revocation, and are never uploaded again without a fresh authorization decision.

Owners grant access to a verified identity rather than embedding permissions in a share link. Revocation closes active connections and rejects future requests. Ownership transfer requires an explicit new owner before the current owner can be removed, and a document may not lose its last owner. A verified identity may sign in without receiving access to any document automatically.

Permissions use the identity provider's issuer and subject as the stable principal key. Email-based invitations are pending grants that become active only after a matching verified login, and owners alone can view or manage the document's permission list. Legacy ownership is assigned through an explicit, inspectable operator migration.

Authenticated creation assigns the creator as the owner atomically. The first release has no anonymous or public document access and no domain-wide default grants. Role reductions take effect on active connections immediately. During an identity-provider outage, an existing session may continue only until its valid expiry; the server must not mint or silently extend sessions and must not fall back to client-supplied identity.

## Consequences

- Deployments must provide a trusted OIDC/SSO identity provider.
- Revocation must invalidate active connections and future reconnects.
- Migration tooling must report and assign ownership for legacy documents without allowing first-open claims.
