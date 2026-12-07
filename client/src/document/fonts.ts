export type EditorFontId =
  | 'default'
  | 'google-sans'
  | 'spectral'
  | 'times-new-roman'
  | 'cambria'
  | 'mono';

export interface EditorFontDefinition {
  id: EditorFontId;
  label: string;
  category: string;
  stack: string;
}

export const EDITOR_FONTS: EditorFontDefinition[] = [
  {
    id: 'default',
    label: 'Mặc định',
    category: 'Sans',
    stack: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
  {
    id: 'google-sans',
    label: 'Google Sans',
    category: 'Geometric',
    stack: "'Google Sans', 'Plus Jakarta Sans', 'Product Sans', 'Segoe UI', sans-serif",
  },
  {
    id: 'spectral',
    label: 'Spectral',
    category: 'Serif',
    stack: "'Spectral', Georgia, serif",
  },
  {
    id: 'times-new-roman',
    label: 'Times New Roman',
    category: 'Serif',
    stack: "'Times New Roman', Times, serif",
  },
  {
    id: 'cambria',
    label: 'Cambria',
    category: 'Serif',
    stack: "'Cambria', Georgia, serif",
  },
  {
    id: 'mono',
    label: 'JetBrains Mono',
    category: 'Mono',
    stack: "'JetBrains Mono', 'Cascadia Code', ui-monospace, SFMono-Regular, Consolas, monospace",
  },
];

export const DEFAULT_FONT: EditorFontId = 'default';

export function resolveEditorFontId(value: unknown): EditorFontId {
  return EDITOR_FONTS.find((font) => font.id === value)?.id ?? DEFAULT_FONT;
}

export function getEditorFontDefinition(id: EditorFontId): EditorFontDefinition {
  return EDITOR_FONTS.find((f) => f.id === id) ?? EDITOR_FONTS[0];
}
