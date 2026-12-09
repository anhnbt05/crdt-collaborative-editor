# SyncWrite user guide

Open **https://crdt.ngocanh2005it.site/**. This public demo accepts sample data only. Anyone with a document link can read, edit and restore its content. Display names do not identify authenticated accounts.

The controls below are described in English. The current application displays them in Vietnamese.

## Create, open and share a document

1. Enter a **New document name** and choose **Create document**. Every new document has its own identifier, even when names are the same.
2. Select the user name in the header to change your display name.
3. Choose **Copy collaboration link** and send the link to another writer. You can try collaboration with two browsers or two tabs.
4. Keep the link to reopen the same document. On the home page, choose **Open document** and paste the link or complete identifier. A display name alone may not open the newly created document you intended.

Two people who open the same link see each other's content and cursors. Select the document name in the header to open the menu for switching or creating documents. On a small screen, some tools appear under **More tools**.

## Edit and check save status

The toolbar provides bold and italic text, headings, lists, alignment, document font and font size. **Markdown** downloads a content export to your device. This format omits some formatting, including paragraph alignment.

Read the connection, local-save and synchronization indicators at the bottom of the page separately.

| Status | Meaning |
| --- | --- |
| Connected | The browser has a connection to the server. Some edits may still need to synchronize |
| Saved on device | The draft is saved in this browser's storage on this device |
| Synchronized | The synchronization mechanism has confirmed the current edits. This does not promise a durable backup for every keystroke |
| Waiting to sync to server | Some local changes have not been confirmed by the server |

Keep website data while you still need local drafts. Local data belongs to each browser and hostname. Changing devices, browsers or hostnames does not transfer drafts automatically. Markdown exports the content. The Yjs backup offered when the application quarantines a draft contains the CRDT state for deliberate recovery.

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
