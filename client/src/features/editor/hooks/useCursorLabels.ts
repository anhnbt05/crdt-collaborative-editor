import { useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import type { EditorFontId } from '../../../shared/document/fonts';

/** Batch cursor label measurements once per frame and clean up all observers. */
export function useCursorLabels(editor: Editor | null, fontId: EditorFontId) {
  useEffect(() => {
    if (!editor) return;
    const content = editor.view.dom;
    const viewport = content.closest('.editor-viewport');
    if (!viewport) return;
    let frame: number | null = null;
    const positionLabels = () => {
      frame = null;
      const bounds = content.getBoundingClientRect();
      const positions = [...content.querySelectorAll<HTMLElement>('.collaboration-cursor__label')].map((label) => {
        const rect = label.getBoundingClientRect();
        const previousShift = Number.parseFloat(label.style.getPropertyValue('--cursor-label-shift-x')) || 0;
        const shift = Math.max(bounds.left + 8 - rect.left + previousShift,
          Math.min(0, bounds.right - 8 - rect.right + previousShift));
        return { label, shift };
      });
      for (const { label, shift } of positions) label.style.setProperty('--cursor-label-shift-x', `${shift}px`);
    };
    const schedule = () => {
      if (frame === null) frame = window.requestAnimationFrame(positionLabels);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(viewport);
    observer.observe(content);
    editor.on('transaction', schedule);
    document.fonts.addEventListener('loadingdone', schedule);
    schedule();
    return () => {
      observer.disconnect();
      editor.off('transaction', schedule);
      document.fonts.removeEventListener('loadingdone', schedule);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [editor, fontId]);

}
