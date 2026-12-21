import { useEffect, type RefObject } from 'react';
import { useTheme } from '../../../shared/theme/ThemeContext';

/** Decorative ink contours: bounded resolution, paused offscreen/hidden, static for reduced motion. */
export function useInkCanvas(ref: RefObject<HTMLCanvasElement>) {
  const { theme } = useTheme();
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0,
      height = 0,
      frame = 0,
      previous = 0;
    let visible = true;
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    const draw = (time: number) => {
      context.clearRect(0, 0, width, height);
      context.lineWidth = 1;
      const phase = reduced.matches ? 0 : time / 14000;
      for (let line = 0; line < 26; line++) {
        context.beginPath();
        const gradient = context.createLinearGradient(0, 0, width, height);
        gradient.addColorStop(0, 'transparent');
        gradient.addColorStop(0.5, ink);
        gradient.addColorStop(1, 'transparent');
        context.strokeStyle = gradient;
        context.globalAlpha = 0.07 + line / 220;
        for (let step = 0; step <= 64; step++) {
          const x = (width * step) / 64;
          const y =
            height * 0.68 +
            line * 12 +
            Math.sin(step / 13 + phase + line * 0.035) * height * 0.14 +
            Math.cos(step / 22 - phase) * 28;
          if (!step) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.stroke();
      }
      context.globalAlpha = 1;
    };
    const animate = (time: number) => {
      if (time - previous > 40) {
        draw(time);
        previous = time;
      }
      frame = requestAnimationFrame(animate);
    };
    const synchronize = () => {
      cancelAnimationFrame(frame);
      draw(performance.now());
      if (visible && !document.hidden && !reduced.matches) frame = requestAnimationFrame(animate);
    };
    const resize = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width;
      height = entry.contentRect.height;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      synchronize();
    });
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      synchronize();
    });
    resize.observe(canvas);
    observer.observe(canvas);
    document.addEventListener('visibilitychange', synchronize);
    reduced.addEventListener('change', synchronize);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      observer.disconnect();
      document.removeEventListener('visibilitychange', synchronize);
      reduced.removeEventListener('change', synchronize);
    };
  }, [ref, theme]);
}
