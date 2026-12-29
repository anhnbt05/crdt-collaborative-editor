import { TextSelection, type EditorState, type Selection } from '@tiptap/pm/state';
import { CellSelection, cellAround, inSameTable } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import {
  DEFAULT_SELECTION_AUTO_SCROLL_CONFIG,
  clampSelectionCoords,
  type Point,
} from '../model/selectionAutoScroll';

export function resolveExtendedSelection(state: EditorState, targetPos: number): Selection | null {
  const { doc, selection } = state;
  const clampedPos = Math.max(0, Math.min(doc.content.size, targetPos));
  const $head = doc.resolve(clampedPos);

  if (selection instanceof CellSelection) {
    const $headCell = cellAround($head);
    if (!$headCell || !inSameTable(selection.$anchorCell, $headCell)) return null;
    return new CellSelection(selection.$anchorCell, $headCell);
  }

  if (!(selection instanceof TextSelection)) return null;

  const $anchorCell = cellAround(selection.$anchor);
  const $headCell = cellAround($head);
  if ($anchorCell && $headCell && $anchorCell.pos !== $headCell.pos && inSameTable($anchorCell, $headCell)) {
    return new CellSelection($anchorCell, $headCell);
  }

  return TextSelection.between(selection.$anchor, $head);
}

export function extendEditorSelectionToPoint(
  view: EditorView,
  viewport: HTMLElement,
  pointer: Point,
  insetPx = DEFAULT_SELECTION_AUTO_SCROLL_CONFIG.pointerInsetPx,
): void {
  if (view.isDestroyed) return;

  const coords = clampSelectionCoords(
    pointer,
    viewport.getBoundingClientRect(),
    view.dom.getBoundingClientRect(),
    insetPx,
  );
  if (!coords) return;

  const hit = view.posAtCoords(coords);
  if (!hit) return;

  const nextSelection = resolveExtendedSelection(view.state, hit.pos);
  if (!nextSelection || nextSelection.eq(view.state.selection)) return;

  view.dispatch(view.state.tr.setSelection(nextSelection));
}
