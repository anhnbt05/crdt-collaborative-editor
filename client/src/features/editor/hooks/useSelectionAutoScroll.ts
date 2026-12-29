import { useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import { extendEditorSelectionToPoint } from '../infrastructure/selectionExtension';
import { attachViewportDragScroller } from '../infrastructure/viewportDragScroller';

export function useSelectionAutoScroll(editor: Editor | null) {
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const { view } = editor;
    const viewport = view.dom.closest<HTMLElement>('.editor-viewport');
    if (!viewport) return;

    return attachViewportDragScroller({
      surface: view.dom,
      viewport,
      isActive: () => !view.isDestroyed,
      onScroll: pointer => extendEditorSelectionToPoint(view, viewport, pointer),
    });
  }, [editor]);
}
