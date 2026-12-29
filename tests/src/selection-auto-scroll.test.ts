import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SELECTION_AUTO_SCROLL_CONFIG,
  calculateAutoScrollVelocity,
  calculateScrollStep,
  clampSelectionCoords,
} from '../../client/src/features/editor/model/selectionAutoScroll';

describe('selection auto-scroll model', () => {
  const viewport = { top: 100, bottom: 600, left: 0, right: 900 };

  it('returns zero velocity in the middle of the viewport', () => {
    expect(
      calculateAutoScrollVelocity({
        pointerY: 350,
        minPointerY: 200,
        maxPointerY: 350,
        viewport,
      }),
    ).toBe(0);
  });

  it('suppresses accidental scrolling during horizontal selection inside edge zones', () => {
    expect(
      calculateAutoScrollVelocity({
        pointerY: 580,
        minPointerY: 576,
        maxPointerY: 580,
        viewport,
      }),
    ).toBe(0);

    expect(
      calculateAutoScrollVelocity({
        pointerY: 120,
        minPointerY: 120,
        maxPointerY: 124,
        viewport,
      }),
    ).toBe(0);
  });

  it('accelerates downward when dragging into and past the bottom edge', () => {
    const gentle = calculateAutoScrollVelocity({
      pointerY: 560,
      minPointerY: 200,
      maxPointerY: 560,
      viewport,
    });
    const atEdge = calculateAutoScrollVelocity({
      pointerY: 600,
      minPointerY: 200,
      maxPointerY: 600,
      viewport,
    });
    const pastEdge = calculateAutoScrollVelocity({
      pointerY: 680,
      minPointerY: 200,
      maxPointerY: 680,
      viewport,
    });
    const farPastEdge = calculateAutoScrollVelocity({
      pointerY: 900,
      minPointerY: 200,
      maxPointerY: 900,
      viewport,
    });

    expect(gentle).toBeGreaterThan(0);
    expect(atEdge).toBeGreaterThan(gentle);
    expect(atEdge).toBe(DEFAULT_SELECTION_AUTO_SCROLL_CONFIG.edgeSpeedPxPerSec);
    expect(pastEdge).toBeGreaterThan(atEdge);
    expect(farPastEdge).toBe(DEFAULT_SELECTION_AUTO_SCROLL_CONFIG.maxSpeedPxPerSec);
  });

  it('scrolls upward when dragging into or past the top edge, including after dragging down', () => {
    const upward = calculateAutoScrollVelocity({
      pointerY: 110,
      minPointerY: 110,
      maxPointerY: 420,
      viewport,
    });
    const pastTop = calculateAutoScrollVelocity({
      pointerY: 60,
      minPointerY: 60,
      maxPointerY: 110,
      viewport,
    });

    expect(upward).toBeLessThan(0);
    expect(pastTop).toBeLessThan(upward);
  });

  it('shrinks the edge zone proportionally on very short viewports', () => {
    const shortViewport = { top: 0, bottom: 100 };
    expect(
      calculateAutoScrollVelocity({
        pointerY: 50,
        minPointerY: 10,
        maxPointerY: 90,
        viewport: shortViewport,
      }),
    ).toBe(0);
    expect(
      calculateAutoScrollVelocity({
        pointerY: 85,
        minPointerY: 10,
        maxPointerY: 85,
        viewport: shortViewport,
      }),
    ).toBeGreaterThan(0);
  });

  it('accumulates sub-pixel scroll steps and caps large frame gaps', () => {
    const first = calculateScrollStep(120, 7, 0);
    expect(first.deltaPx).toBe(0);
    expect(first.nextResidualPx).toBeCloseTo(0.84, 5);

    const second = calculateScrollStep(120, 7, first.nextResidualPx);
    expect(second.deltaPx).toBe(1);
    expect(second.nextResidualPx).toBeCloseTo(0.68, 5);

    const reversed = calculateScrollStep(-200, 16, second.nextResidualPx);
    expect(reversed.deltaPx).toBe(-3);

    const capped = calculateScrollStep(1000, 500, 0, 50);
    expect(capped.deltaPx).toBe(50);
  });

  it('clamps selection coordinates inside the visible content intersection', () => {
    const content = { top: 120, bottom: 1800, left: 60, right: 840 };

    expect(clampSelectionCoords({ x: 10, y: 720 }, viewport, content, 4)).toEqual({
      left: 64,
      top: 596,
    });

    expect(clampSelectionCoords({ x: 950, y: 40 }, viewport, content, 4)).toEqual({
      left: 836,
      top: 124,
    });

    expect(
      clampSelectionCoords({ x: 200, y: 200 }, viewport, { top: 700, bottom: 900, left: 60, right: 840 }),
    ).toBeNull();
  });
});
