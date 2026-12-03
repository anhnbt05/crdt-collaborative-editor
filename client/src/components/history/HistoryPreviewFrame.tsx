import themeTokens from '../../styles/tokens.css?inline';
import { useTheme } from '../../theme/ThemeContext';
import { getThemeDefinition } from '../../theme/themes';
import { EditorFontId, getEditorFontDefinition } from '../../document/fonts';

interface HistoryPreviewFrameProps {
  html: string;
  fontId: EditorFontId;
  expanded?: boolean;
  title: string;
}

function previewDocument(html: string, theme: string, fontId: EditorFontId, isDark: boolean, expanded: boolean): string {
  const fontStack = getEditorFontDefinition(fontId).stack;
  const webFont = fontId === 'google-sans' || fontId === 'spectral'
    ? '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&amp;family=Spectral:ital,wght@0,400;0,600;0,700;1,400&amp;display=swap">'
    : '';
  return `<!doctype html><html data-theme="${theme}"><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com">
${webFont}
<style>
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
p:last-child { margin-bottom: 0; }
h1, h2 { color: var(--text-primary); font-weight: 700; }
h1 { font-size: 1.55em; line-height: 1.25; letter-spacing: -0.02em; margin: 0.9em 0 0.4em; }
h2 { font-size: 1.25em; line-height: 1.35; letter-spacing: -0.015em; font-weight: 600; margin: 0.8em 0 0.35em; }
h1:first-child, h2:first-child { margin-top: 0; }
ul, ol { padding-left: 1.4em; margin: 0 0 0.75em; }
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
</style></head><body>${html}</body></html>`;
}

export default function HistoryPreviewFrame({ html, fontId, expanded = false, title }: HistoryPreviewFrameProps) {
  const { theme } = useTheme();
  const { isDark } = getThemeDefinition(theme);

  return (
    <iframe
      title={title}
      sandbox=""
      tabIndex={expanded ? -1 : undefined}
      srcDoc={previewDocument(html, theme, fontId, isDark, expanded)}
    />
  );
}
