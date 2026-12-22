# SyncWrite user guide

Open **https://crdt.ngocanh2005it.site/**. Register and confirm your email, or sign in with your existing account. Your personal workspace contains your documents, shared documents, invitations and appearance settings. See [accounts and document sharing](authentication.md).

The controls below are described in English. The current application displays them in Vietnamese.

## Create, open and share a document

1. Sign in or create an account with an email address and a password.
2. Choose **Tạo tài liệu** in your workspace and enter a name. Every creation gets an independent UUID and starts with Restricted access. Titles live in document metadata.
3. Choose **Chia sẻ** to invite another account by email, assign their role or enable Anyone with the link. Invitation emails are enabled by default and can be turned off. Recipients manage pending requests in **Lời mời**. To sign out, open your name/avatar in the header and choose **Đăng xuất**.
4. Reopen a document from your owned/shared document list, or choose **Mở bằng liên kết** and paste its link or identifier. Access is checked against your account or the configured link role.

Two people who open the same link see each other's content and cursors. Select the document name in the header to open the menu for switching or creating documents. On a small screen, some tools appear under **More tools**.

## Edit and check save status

The toolbar provides bold and italic text, headings, lists, alignment, document font and font size. **Markdown** downloads a content export to your device. This format omits some formatting, including paragraph alignment.

Paste clipboard images with **Ctrl+V** (macOS: **Command+V**). PNG, JPEG, GIF and WebP are supported up to **5 MiB per image**. Uploads require a connection and keep their original paste position through concurrent edits. Images synchronize and remain available in history, comparison and restore. Each document retains at most 100 distinct files or 50 MiB; removing a visible image leaves the file available to old snapshots. Markdown exports image URLs, not image bytes.

Select a pasted image and choose **Căn trái**, **Căn giữa** or **Căn phải**.
On narrow screens, open **Chọn căn lề ảnh** first. Drag the bottom corner
to resize proportionally. The handle moves to the left for right-aligned images.
With the handle focused, use the left and right arrow keys to adjust the width.
Image alignment and size appear in version previews. Markdown keeps the image
link and description without these layout settings.

**Chèn bảng** inserts a three-by-three table with a header row. Hover over
a horizontal divider and click the plus at the left edge to insert a row.
Hover over a vertical divider and click the plus at the top to insert a column.
The guide marks the insertion point. On touch screens or with a keyboard,
select a cell and open **Chỉnh sửa bảng** to insert on either side. This menu
also removes rows, columns or the whole table. Remaining columns expand to
fill the writing area.
Cells center text vertically. Use the paragraph alignment buttons for horizontal
alignment. Markdown tables use the first row for headings and column alignment.

When a draft is kept separately, find **Bản sao lưu** beside Markdown on the
toolbar, or under **Công cụ khác** on narrow screens.

## Where content, formatting and images are stored

- **Browser:** IndexedDB registry `crdt-editor-draft-registry` points to `crdt-editor-document:<UUID>` databases containing raw Yjs drafts. Text, bold/italic and font-size marks live in the `default` tree. Paragraphs, headings and images store alignment in `textAlign`. Shared title and font choice use `documentSettings.title` and `documentSettings.fontFamily`.
- **Server:** `<CRDT_DATA_DIR>/<sha256(document-ID)>.yjs` stores Yjs state and `history/` stores snapshots. The local-development default is `server/data/`. The file is binary Yjs or an envelope containing base64 Yjs, not separate text or formatting files.
- **Fonts:** font assets ship with the app. Documents store a font identifier; bold/italic are content marks, not separate font files per document.
- **Images:** original bytes live under `<CRDT_DATA_DIR>/images/<sha256(document-ID)>/<sha256(file)>.<extension>`. The document stores the URL, description, display width and alignment. Include `images/` in server backups because Yjs and Markdown only reference the image files.

## Save indicators

Read the connection, local-save and synchronization indicators at the bottom of the page separately.

| Status | Meaning |
| --- | --- |
| Connected | The browser has a connection to the server. Some edits may still need to synchronize |
| Saved on device | The draft is saved in this browser's storage on this device |
| Synchronized | The synchronization mechanism has confirmed the current edits. This does not promise a durable backup for every keystroke |
| Waiting to sync to server | Some local changes have not been confirmed by the server |

Keep website data while you still need local drafts. Local data belongs to each browser and hostname. Changing devices, browsers or hostnames does not transfer drafts automatically. Open **Bản sao lưu** to download a readable Markdown copy of a quarantined draft. **Thu gọn** hides the details while editing. **Dữ liệu khôi phục nâng cao** provides a separate Yjs file for full recovery.

## Work offline

1. Open the document while online and wait for the application to finish loading. The first open requires a network connection. Offline reload depends on resources cached by the PWA.
2. Continue writing when offline and wait for **Saved on device**. The draft remains in the current browser.
3. When connectivity returns, the application tries to reconnect and synchronize automatically. If you selected **Pause synchronization**, choose the reconnect button.
4. If the application reports that it cannot save on the device, download Markdown to keep the content before leaving the page.

If someone restores the document or changes the schema while you are offline, the application may quarantine the old draft to prevent replaced content from being imported again. Download the offered backups before choosing **Open a server copy**. Opening the server copy does not import the old draft into the shared content automatically.

## History, comparison and restore

1. Open **Version history** and select a snapshot. Expand its time group if it is collapsed. The server creates snapshots on its save cycle rather than for each keystroke.
2. **Full-page view** is read-only. **Name and pin** helps you identify and retain a snapshot outside regular cleanup. Collaborators share its name and pinned state.
3. **Compare versions** shows added and removed content blocks between two sources. The live comparison capture contains server-confirmed content at the time of retrieval and excludes your unsent draft. Comparison leaves the document unchanged and does not display every formatting difference.
4. **Restore this version** followed by confirmation changes shared content for the whole group. If someone edits after you open the preview, the application requires **Review changes** before accepting a new confirmation.
5. To return to the content before a restore, select the snapshot containing that content and explicitly restore it. The editor's undo button does not replace the group restore process.

The server keeps at most 200 unpinned snapshots and 20 pinned snapshots per document. Local drafts and history on the same server do not replace an off-host backup.

## Application version and updates

Select the SyncWrite logo in the top corner to view **Application version** and **Build ID**. When reporting a bug, use **Copy version** and describe the steps you took. Share sample documents only.

When **Update available** appears, choose **Update** to save the draft and reload the tab, or choose **Later**. If saving fails, keep the tab open and back up the content first. Other tabs do not reload automatically with this tab.

Application version, build ID, Git tag and historical snapshot refer to different concepts. See the [PR, bot and tag guide](maintainer-guide.md) if you develop or operate the repository.

## Operator administration

Operators can use `/admin` to inspect counts and delete documents with a backend-configured key; user accounts and roles are deferred. Deleted IDs cannot be recreated by stale links or offline replicas. Device drafts remain available for backup. See [operator setup and deletion behavior](admin.md).
