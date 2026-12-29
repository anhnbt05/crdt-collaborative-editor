import {
  DEFAULT_SELECTION_AUTO_SCROLL_CONFIG,
  calculateAutoScrollVelocity,
  calculateScrollStep,
  type Point,
  type SelectionAutoScrollConfig,
} from '../model/selectionAutoScroll';

const NON_SELECTION_SELECTOR = 'button, input, textarea, select, .image-resize, .column-resize-handle';

interface DragSession {
  pointerId: number;
  x: number;
  y: number;
  minY: number;
  maxY: number;
}

export interface ViewportDragScrollerOptions {
  surface: HTMLElement;
  viewport: HTMLElement;
  onScroll: (pointer: Point) => void;
  isActive?: () => boolean;
  config?: SelectionAutoScrollConfig;
}

function isSelectionStartTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(NON_SELECTION_SELECTOR) === null;
}

export function attachViewportDragScroller({
  surface,
  viewport,
  onScroll,
  isActive = () => true,
  config = DEFAULT_SELECTION_AUTO_SCROLL_CONFIG,
}: ViewportDragScrollerOptions): () => void {
  let drag: DragSession | null = null;
  let frameId: number | null = null;
  let lastTimestamp: number | null = null;
  let residualPx = 0;

  const stopAnimation = () => {
    if (frameId !== null) {
      window.cancelAnimationFrame(frameId);
      frameId = null;
    }
    lastTimestamp = null;
    residualPx = 0;
  };

  const stopDrag = () => {
    stopAnimation();
    if (!drag) return;
    drag = null;
    window.removeEventListener('pointermove', handlePointerMove);
    window.removeEventListener('pointerup', handlePointerEnd);
    window.removeEventListener('pointercancel', handlePointerEnd);
    window.removeEventListener('blur', stopDrag);
    document.removeEventListener('dragstart', stopDrag);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };

  const getVelocity = (session: DragSession): number =>
    calculateAutoScrollVelocity(
      {
        pointerY: session.y,
        minPointerY: session.minY,
        maxPointerY: session.maxY,
        viewport: viewport.getBoundingClientRect(),
      },
      config,
    );

  const tick = (timestamp: number) => {
    frameId = null;
    if (!drag || !isActive()) {
      stopDrag();
      return;
    }

    const velocity = getVelocity(drag);
    if (velocity === 0) {
      stopAnimation();
      return;
    }

    const deltaMs = lastTimestamp === null ? 0 : timestamp - lastTimestamp;
    lastTimestamp = timestamp;
    const { deltaPx, nextResidualPx } = calculateScrollStep(
      velocity,
      deltaMs,
      residualPx,
      config.maxFrameDeltaMs,
    );
    residualPx = nextResidualPx;

    if (deltaPx !== 0) {
      const previousScrollTop = viewport.scrollTop;
      viewport.scrollTop = previousScrollTop + deltaPx;
      if (viewport.scrollTop === previousScrollTop) {
        stopAnimation();
        return;
      }
      onScroll({ x: drag.x, y: drag.y });
    }

    frameId = window.requestAnimationFrame(tick);
  };

  const startAnimation = () => {
    if (frameId !== null) return;
    lastTimestamp = performance.now();
    frameId = window.requestAnimationFrame(tick);
  };

  const handlePointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!isActive() || (event.buttons & 1) === 0) {
      stopDrag();
      return;
    }

    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.minY = Math.min(drag.minY, event.clientY);
    drag.maxY = Math.max(drag.maxY, event.clientY);

    if (getVelocity(drag) !== 0) startAnimation();
    else stopAnimation();
  };

  const handlePointerEnd = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    stopDrag();
  };

  const handleVisibilityChange = () => {
    if (document.hidden) stopDrag();
  };

  const handlePointerDown = (event: PointerEvent) => {
    if (
      event.defaultPrevented ||
      !event.isPrimary ||
      event.button !== 0 ||
      event.pointerType === 'touch' ||
      !isSelectionStartTarget(event.target)
    ) {
      return;
    }

    stopDrag();
    drag = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      minY: event.clientY,
      maxY: event.clientY,
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    window.addEventListener('blur', stopDrag);
    document.addEventListener('dragstart', stopDrag);
    document.addEventListener('visibilitychange', handleVisibilityChange);
  };

  surface.addEventListener('pointerdown', handlePointerDown);

  return () => {
    surface.removeEventListener('pointerdown', handlePointerDown);
    stopDrag();
  };
}
