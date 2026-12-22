# SyncWrite

Concepts for document content, comparison and restore in a collaboration session.

## Language

**Live state**:
The shared document's current accepted content and formatting, including its document font.
_Avoid_: New version or latest version when it is unclear whether the reference is to document content or the application.

**Historical snapshot**:
A stored record of the document's content and formatting at a point in time. Viewing a snapshot does not change the **Live state**.
_Avoid_: Old live version.

**Version metadata**:
Descriptive and management information for a **Historical snapshot**, including its name and pinned state. Collaborators share this metadata. A metadata change does not change the snapshot content or the **Live state**.
_Avoid_: Version content, personal preference.

**Version name**:
An optional label that a user assigns to a **Historical snapshot** to make it easier to recognize. Names can repeat across snapshots and are independent of the pinned state.
_Avoid_: Document name, version ID.

**Pinned version**:
A **Historical snapshot** that a user explicitly keeps outside the normal history cleanup. Unpinning returns the snapshot to the normal retention policy.
_Avoid_: Latest version, named version.

**Version metadata revision**:
The marker that identifies the **Version metadata** state on which an operation is based. It detects updates made from stale information and is independent of the **Restore precondition** and **Restore generation**.
_Avoid_: Application version, live content revision.

**Live comparison capture**:
A fixed record of the **Live state** that the server confirms when it retrieves comparison data. It does not include local edits that the server has not confirmed.
_Avoid_: Updating live content, current draft.

**Comparison source**:
A **Historical snapshot** or **Live comparison capture** selected as the From or To side of a comparison.
_Avoid_: Old version or new version when the comparison direction is unclear.

**Content comparison**:
The display of content added or removed from the From **Comparison source** to the To **Comparison source**, highlighting changed words within compatible text blocks. It does not change the **Live state**.
_Avoid_: Restore, author-level edit tracking.

**Restore**:
An explicit operation that makes the content of a **Historical snapshot** the **Live state**, affecting current collaborators.
_Avoid_: Open an old version, resync.

**Restore precondition**:
A marker that identifies the **Live state** that the user reviewed in a preview. It determines whether new changes arrived before the **Restore** is accepted.
_Avoid_: Application version number.

**Restore generation**:
A marker that separates collaboration periods before and after each accepted **Restore**. Ordinary edits do not change it.
_Avoid_: Schema version, restore precondition.

**Offline draft**:
A document copy on a device that contains edits that the shared document did not confirm while the client was offline or disconnected.
_Avoid_: Historical snapshot.

**Quarantined draft**:
A document copy on a device that is preserved for deliberate backup or recovery and has not been imported automatically into the **Live state**.
_Avoid_: Abandoned draft, synchronized copy.

**Owner**:
The account responsible for a document and its sharing permissions.

**System administrator**:
An account with a server-assigned system role granting access to global inventory and administrative operations. This role is separate from document ownership and collaboration permissions.

**Personal workspace**:
The single private home of an account, containing its owned-document list and appearance preferences. Document invitations do not grant access to the Owner's Personal workspace.

**Collaborator**:
An account granted explicit access to a document by its Owner.

**Link access**:
The document's general access permission. Restricted access requires an explicit grant; Anyone with the link grants the configured role to a holder of the document link.

**Invitation**:
A single-use offer scoped to one document, recipient email and collaborator role. A recipient accepts using the matching verified account through its private invitation URL or authenticated personal inbox.
