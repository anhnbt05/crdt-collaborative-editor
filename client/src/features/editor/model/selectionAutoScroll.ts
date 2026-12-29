export interface VerticalBounds {
  top: number;
  bottom: number;
}

export interface RectBounds extends VerticalBounds {
  left: number;
  right: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface SelectionAutoScrollConfig {
  edgeZonePx: number;
  maxEdgeZoneRatio: number;
  activationDistancePx: number;
  minSpeedPxPerSec: number;
  edgeSpeedPxPerSec: number;
  maxSpeedPxPerSec: number;
  outsideRampPx: number;
  maxFrameDeltaMs: number;
  pointerInsetPx: number;
}

export const DEFAULT_SELECTION_AUTO_SCROLL_CONFIG: Readonly<SelectionAutoScrollConfig> = {
  edgeZonePx: 48,
  maxEdgeZoneRatio: 0.25,
  activationDistancePx: 8,
  minSpeedPxPerSec: 120,
  edgeSpeedPxPerSec: 480,
  maxSpeedPxPerSec: 1600,
  outsideRampPx: 160,
  maxFrameDeltaMs: 50,
  pointerInsetPx: 4,
};

export interface AutoScrollInput {
  pointerY: number;
  minPointerY: number;
  maxPointerY: number;
  viewport: VerticalBounds;
}

export interface ScrollStep {
  deltaPx: number;
  nextResidualPx: number;
}

function computeZoneSpeed(
  depth: number,
  edgeZone: number,
  config: SelectionAutoScrollConfig,
): number {
  if (depth <= edgeZone) {
    const ratio = depth / edgeZone;
    return config.minSpeedPxPerSec + (config.edgeSpeedPxPerSec - config.minSpeedPxPerSec) * ratio * ratio;
  }
  const overflow = Math.min(1, (depth - edgeZone) / config.outsideRampPx);
  return config.edgeSpeedPxPerSec + (config.maxSpeedPxPerSec - config.edgeSpeedPxPerSec) * overflow;
}

export function calculateAutoScrollVelocity(
  input: AutoScrollInput,
  config: SelectionAutoScrollConfig = DEFAULT_SELECTION_AUTO_SCROLL_CONFIG,
): number {
  const height = input.viewport.bottom - input.viewport.top;
  if (height <= 0) return 0;

  const edgeZone = Math.min(config.edgeZonePx, height * config.maxEdgeZoneRatio);
  if (edgeZone <= 0) return 0;

  const downDepth = input.pointerY - (input.viewport.bottom - edgeZone);
  if (downDepth > 0) {
    const outsideViewport = input.pointerY > input.viewport.bottom;
    const draggedDownward = input.pointerY - input.minPointerY >= config.activationDistancePx;
    return outsideViewport || draggedDownward
      ? computeZoneSpeed(downDepth, edgeZone, config)
      : 0;
  }

  const upDepth = input.viewport.top + edgeZone - input.pointerY;
  if (upDepth > 0) {
    const outsideViewport = input.pointerY < input.viewport.top;
    const draggedUpward = input.maxPointerY - input.pointerY >= config.activationDistancePx;
    return outsideViewport || draggedUpward
      ? -computeZoneSpeed(upDepth, edgeZone, config)
      : 0;
  }

  return 0;
}

export function calculateScrollStep(
  velocityPxPerSec: number,
  deltaMs: number,
  residualPx = 0,
  maxFrameDeltaMs = DEFAULT_SELECTION_AUTO_SCROLL_CONFIG.maxFrameDeltaMs,
): ScrollStep {
  if (velocityPxPerSec === 0 || deltaMs <= 0) {
    return { deltaPx: 0, nextResidualPx: velocityPxPerSec === 0 ? 0 : residualPx };
  }
  const baseResidual = Math.sign(residualPx) === Math.sign(velocityPxPerSec) ? residualPx : 0;
  const clampedDeltaMs = Math.min(deltaMs, maxFrameDeltaMs);
  const totalPx = baseResidual + velocityPxPerSec * (clampedDeltaMs / 1000);
  const deltaPx = Math.trunc(totalPx) || 0;
  return { deltaPx, nextResidualPx: totalPx - deltaPx };
}

function clampAxis(value: number, min: number, max: number, inset: number): number {
  const safeInset = Math.min(inset, (max - min) / 2);
  return Math.max(min + safeInset, Math.min(max - safeInset, value));
}

export function clampSelectionCoords(
  pointer: Point,
  viewport: RectBounds,
  content: RectBounds,
  insetPx = DEFAULT_SELECTION_AUTO_SCROLL_CONFIG.pointerInsetPx,
): { left: number; top: number } | null {
  const minX = Math.max(viewport.left, content.left);
  const maxX = Math.min(viewport.right, content.right);
  const minY = Math.max(viewport.top, content.top);
  const maxY = Math.min(viewport.bottom, content.bottom);
  if (minX >= maxX || minY >= maxY) return null;

  return {
    left: clampAxis(pointer.x, minX, maxX, insetPx),
    top: clampAxis(pointer.y, minY, maxY, insetPx),
  };
}
