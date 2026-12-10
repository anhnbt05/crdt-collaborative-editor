import jakartaCss from '../styles/fonts/plus-jakarta-sans.css?inline';
import spectralCss from '../styles/fonts/spectral.css?inline';
import type { EditorFontId } from './fonts';

const FONT_STYLES: Partial<Record<EditorFontId, string>> = {
  default: jakartaCss,
  'google-sans': jakartaCss,
  spectral: spectralCss,
};

/** srcDoc has an opaque origin, so font assets need absolute URLs. */
export function buildPreviewFontFaceCss(fontId: EditorFontId, origin: string): string {
  const css = FONT_STYLES[fontId];
  if (!css || !origin || origin === 'null') return '';

  // Vite resolves package assets before this runs in development and production.
  return css.replace(/url\(\s*(['"]?)([^'"\s)]+)\1\s*\)/g, (_match, _quote, url: string) =>
    `url("${new URL(url, origin).href}")`,
  );
}
