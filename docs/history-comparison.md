# Content comparison

In version history, select a version and choose **Compare versions**. The two **From → To** sources can be the same snapshot or two different snapshots, or either side can be **Current content on server**. The interface shows the snapshot timestamp and author list separately from the time the server content was retrieved. Snapshot authors are version metadata and do not attribute individual changes. The arrow points right between side-by-side sources and down between stacked sources on narrow screens.

Removed text is red with a strikethrough, and added text is green. Changes within compatible paragraphs, headings and code blocks highlight only changed words; unchanged text appears once. Existing marks and explicit line breaks remain intact. Entirely added or removed blocks use the same treatment. Images and horizontal rules use a colored outline, with a diagonal strike for removals. Lists and nested lists keep their structure. Detailed formatting differences are not available. The "unchanged" message means that the content is the same and warns that formatting may differ. Alignment, formatting marks and font do not create separate hunks.

Use Tab to move between controls and the result region. When the result region has focus, use Page Up and Page Down to scroll. Escape closes the comparison and returns focus to the button that opened it.

Live content comes from the active server Y.Doc and includes edits that the server has received but not yet flushed to disk. When the document is not loaded, the server reads the persisted state into a temporary Y.Doc and checks again whether the document opened while it read the disk. The server captures content, font, timestamp and revision together. A local draft is never used as a replacement source.

The result remains after the request completes. The client checks the revision immediately after the response and every 2 seconds. A content, structure, formatting or font change produces **New changes**. Presence changes and display-name changes do not change the revision. If a revision check fails, the UI reports that it could not check. **Refresh comparison** captures the same two selected sources again and replaces the result only after a successful load. A failed refresh keeps the selection visible and lets the user retry. Selecting a different source cancels the previous request so a slow response cannot attach to the new selection.

## Read-only API

`GET /api/history/compare?doc=demo&from=<snapshot-id>&to=live` returns:

```json
{
  "from": { "id": "snapshot-id", "timestamp": 1796342400000, "authors": ["Alice"], "fontId": "default" },
  "to": { "id": "live", "timestamp": 1796342410000, "authors": [], "fontId": "spectral" },
  "html": "<p>Unchanged <del data-change=\"removed\">old</del><ins data-change=\"added\">new</ins></p>",
  "hasChanges": true,
  "liveRevision": "content-sha256"
}
```

`live` is a reserved source and cannot be selected on both sides. `liveRevision` is `null` when both sources are snapshots. `GET /api/history/revision?doc=demo` returns `{ "revision": "content-sha256" }` for the current server state. Both endpoints send `Cache-Control: no-store`. They do not open a direct connection, modify Yjs, save state or create a snapshot.

Errors are 400 for an invalid source, 404 for a missing or expired snapshot, 409 for an incompatible contract, 413 for an oversized comparison, 422 for unsupported content and 503 for a read or decode failure. A client must not treat an error as an empty document or equal text. HTML passes through the existing escaping and allowlist renderer and appears in a sandboxed iframe with a CSP.

The diff skips matching prefixes and suffixes and then applies LCS to the remaining blocks. Compatible changed text blocks receive a second LCS pass over Unicode word segments. Each LCS table is limited to 1,000,000 cells to bound quadratic work. A paragraph whose changed middle exceeds this limit shows that middle as one replacement, keeping its shared edges. Two long documents with changes in almost every block can receive 413. Load from many simultaneous comparisons and extreme document-size limits have not been measured.

Comparison does not return or extend a restore `precondition`. To restore content, close the comparison and use the preview and confirmation flow in [restore safety](restore-safety.md). Quarantining drafts continues to protect edits that have not synchronized.
