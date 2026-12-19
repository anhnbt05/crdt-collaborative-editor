const HIT_RADIUS = 6;
const GUTTER = 20;

export interface TableEdge {
  cell: HTMLTableCellElement;
  command: 'addRowBefore' | 'addRowAfter' | 'addColumnBefore' | 'addColumnAfter';
  axis: 'row' | 'column';
  style: { left: number; top: number; width?: number; height?: number };
}

function cellAtPointer(target: Element, x: number, y: number) {
  if (!target.matches('.tiptap-editor')) return target.closest('td, th');
  return document.elementFromPoint(x + GUTTER, y)?.closest('td, th')
    ?? document.elementFromPoint(x, y + GUTTER)?.closest('td, th');
}

export function findTableEdge(host: HTMLElement, target: Element, x: number, y: number): TableEdge | null {
  const cell = cellAtPointer(target, x, y);
  if (!(cell instanceof HTMLTableCellElement) || !host.contains(cell)) return null;
  const box = cell.getBoundingClientRect();
  const dx = Math.min(Math.abs(x - box.left), Math.abs(box.right - x));
  const dy = Math.min(Math.abs(y - box.top), Math.abs(box.bottom - y));
  const nearRow = dy <= HIT_RADIUS && x >= box.left - GUTTER && y >= box.top;
  const nearColumn = dx <= HIT_RADIUS && y >= box.top - GUTTER && x >= box.left;
  if (!nearRow && !nearColumn) return null;

  const viewport = cell.closest('.tableWrapper')?.getBoundingClientRect();
  if (!viewport) return null;
  const origin = host.getBoundingClientRect();
  const left = viewport.left - origin.left;
  const top = viewport.top - origin.top;
  const atLeft = x - viewport.left <= HIT_RADIUS;
  const atTop = y - viewport.top <= HIT_RADIUS;

  if (nearRow && (!nearColumn || atLeft || (!atTop && dy <= dx))) {
    const before = y - box.top < box.bottom - y;
    return {
      cell, axis: 'row', command: before ? 'addRowBefore' : 'addRowAfter',
      style: { left, top: (before ? box.top : box.bottom) - origin.top, width: viewport.width },
    };
  }
  const before = x - box.left < box.right - x;
  return {
    cell, axis: 'column', command: before ? 'addColumnBefore' : 'addColumnAfter',
    style: { left: (before ? box.left : box.right) - origin.left, top, height: viewport.height },
  };
}
