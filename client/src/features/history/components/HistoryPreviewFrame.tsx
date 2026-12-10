import themeTokens from '../../../shared/styles/tokens.css?inline';
import { useTheme } from '../../../shared/theme/ThemeContext';
import { getThemeDefinition } from '../../../shared/theme/themes';
import { EditorFontId, getEditorFontDefinition } from '../../../shared/document/fonts';
import { buildPreviewFontFaceCss } from '../../../shared/document/previewFonts';

interface HistoryPreviewFrameProps {
  html: string;
  fontId: EditorFontId;
  expanded?: boolean;
  title: string;
}

function previewDocument(html: string, theme: string, fontId: EditorFontId, isDark: boolean, expanded: boolean): string {
  const fontStack = getEditorFontDefinition(fontId).stack;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const fontFaces = buildPreviewFontFaceCss(fontId, origin);
  // Vite may inline small font subsets as data URLs in production.
  const fontSrcPolicy = origin && origin !== 'null' ? `font-src ${origin} data:` : "font-src 'none'";
  return `<!doctype html><html data-theme="${theme}"><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; ${fontSrcPolicy}; img-src ${origin}/api/images/">
<style>
${fontFaces}
${themeTokens}
html {
  color-scheme: ${isDark ? 'dark' : 'light'};
  background: var(--bg-paper);
  scrollbar-width: thin;
  scrollbar-color: var(--scrollbar-thumb) transparent;
}
* { box-sizing: border-box; scrollbar-width: thin; scrollbar-color: var(--scrollbar-thumb) transparent; }
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: 9999px; }
::-webkit-scrollbar-thumb:hover { background: var(--scrollbar-thumb-hover); }
body {
  margin: 0;
  padding: ${expanded ? '28px 36px 40px' : '12px 14px 18px'};
  background: var(--bg-paper);
  color: var(--text-primary);
  font-family: ${fontStack};
  font-size: ${expanded ? '15.5px' : '12.5px'};
  line-height: ${expanded ? '1.75' : '1.6'};
  text-align: left;
  overflow-wrap: anywhere;
}
body:empty::before { content: 'Tài liệu trống'; color: var(--text-muted); font-style: italic; }
p { margin: 0 0 0.7em; }
img { display: block; max-width: 100%; height: auto; margin: 0.7em 0; }
p:last-child { margin-bottom: 0; }
h1, h2, h3, h4, h5, h6 { color: var(--text-primary); font-weight: 700; }
h1 { font-size: 1.55em; line-height: 1.25; letter-spacing: -0.02em; margin: 0.9em 0 0.4em; }
h2 { font-size: 1.25em; line-height: 1.35; letter-spacing: -0.015em; font-weight: 600; margin: 0.8em 0 0.35em; }
h3, h4, h5, h6 { line-height: 1.4; margin: 0.8em 0 0.35em; }
h3 { font-size: 1.12em; }
h4 { font-size: 1em; }
h5 { font-size: 0.9em; }
h6 { font-size: 0.85em; }
:is(h1, h2, h3, h4, h5, h6):first-child { margin-top: 0; }
ul, ol { padding-left: min(1.4em, 10%); margin: 0 0 0.75em; }
li { margin-bottom: 0.2em; }
blockquote {
  margin: 0.6em 0;
  padding: 6px 12px;
  border-left: 3px solid var(--accent);
  background: var(--bg-subtle);
  color: var(--text-secondary);
  border-radius: 0 6px 6px 0;
}
code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.88em;
  background: var(--bg-subtle);
  padding: 1px 5px;
  border-radius: 4px;
}
pre {
  white-space: pre-wrap;
  background: var(--bg-subtle);
  border: 1px solid var(--border-subtle);
  padding: 10px 12px;
  border-radius: 6px;
  margin: 0.6em 0;
  font-size: 0.88em;
}
pre code { background: transparent; padding: 0; }
hr { border: none; border-top: 1px solid var(--border-strong); margin: 1em 0; }
.comparison-block { padding: 8px 12px; margin: 6px 0; border: 1px solid; border-left-width: 4px; border-radius: 5px; }
.comparison-block[data-change="added"] { border-color: var(--status-online); background: color-mix(in srgb, var(--status-online) 12%, var(--bg-paper)); }
.comparison-block[data-change="removed"] { border-color: var(--status-offline); background: color-mix(in srgb, var(--status-offline) 10%, var(--bg-paper)); }
.comparison-label { display: block; margin-bottom: 4px; font: 600 12px/1.5 system-ui, sans-serif; }
@media (max-width: 600px) {
  body {
    padding: ${expanded ? '16px 16px 28px' : '10px 12px 14px'};
  }
}
</style></head><body>${html}</body></html>`;
}

export default function HistoryPreviewFrame({ html, fontId, expanded = false, title }: HistoryPreviewFrameProps) {
  const { theme } = useTheme();
  const { isDark } = getThemeDefinition(theme);

  return (
    <iframe
      title={title}
      sandbox="allow-same-origin"
      onLoad={(event) => {
        const frame = event.currentTarget;
        // Forward dialog keys to the focus trap; sandbox and CSP still forbid preview scripts.
        frame.contentDocument?.addEventListener('keydown', (key) => {
          const toEnd = (key.ctrlKey && key.key === 'End') || (key.metaKey && key.key === 'ArrowDown');
          const toStart = (key.ctrlKey && key.key === 'Home') || (key.metaKey && key.key === 'ArrowUp');
          if (toEnd || toStart) {
            const scrolling = frame.contentDocument?.scrollingElement;
            if (scrolling) {
              key.preventDefault();
              scrolling.scrollTop = toEnd ? scrolling.scrollHeight : 0;
            }
            return;
          }
          if (key.key !== 'Tab' && key.key !== 'Escape') return;
          if (!frame.dispatchEvent(new KeyboardEvent('keydown', {
            key: key.key, shiftKey: key.shiftKey, bubbles: true, cancelable: true,
          }))) key.preventDefault();
        });
      }}
      srcDoc={previewDocument(html, theme, fontId, isDark, expanded)}
    />
  );
}
