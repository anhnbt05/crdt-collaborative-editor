import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { ySyncPluginKey } from 'y-prosemirror';

/** Yjs restores the cursor with setSelection(), which clears ProseMirror's stored marks. */
export const PreserveTypingMarks = Extension.create({
  name: 'preserveTypingMarks',
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(transactions, before, after) {
        if (before.storedMarks === null || !before.selection.empty || !after.selection.empty) return null;
        const changes = transactions.filter((transaction) => transaction.docChanged);
        if (!changes.length || !changes.every((transaction) => {
          const sync = transaction.getMeta(ySyncPluginKey);
          return sync?.isChangeOrigin && !sync.isUndoRedoOperation;
        })) return null;
        // Keep explicit [] too: turning bold/italic off is a local typing choice.
        const marks = after.selection.$from.parent.type.allowedMarks(before.storedMarks);
        return after.tr.setStoredMarks(marks);
      },
    })];
  },
});
