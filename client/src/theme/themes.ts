export type ThemeId =
  | 'light'
  | 'retro'
  | 'pastel'
  | 'dracula'
  | 'dim'
  | 'sunset';

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  tone: 'Sáng' | 'Tối';
  isDark: boolean;
  swatches: [string, string, string];
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'light',
    label: 'Light',
    tone: 'Sáng',
    isDark: false,
    swatches: ['#f4f4f2', '#ffffff', '#2563eb'],
  },
  {
    id: 'retro',
    label: 'Retro',
    tone: 'Sáng',
    isDark: false,
    swatches: ['#e4d8b4', '#ece3ca', '#d95f4e'],
  },
  {
    id: 'pastel',
    label: 'Pastel',
    tone: 'Sáng',
    isDark: false,
    swatches: ['#f3eff6', '#ffffff', '#b882d6'],
  },
  {
    id: 'dracula',
    label: 'Dracula',
    tone: 'Tối',
    isDark: true,
    swatches: ['#21222c', '#282a36', '#ff79c6'],
  },
  {
    id: 'dim',
    label: 'Dim',
    tone: 'Tối',
    isDark: true,
    swatches: ['#242933', '#2a303c', '#9fe88d'],
  },
  {
    id: 'sunset',
    label: 'Sunset',
    tone: 'Tối',
    isDark: true,
    swatches: ['#10191f', '#17232b', '#ff865b'],
  },
];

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
    stack: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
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

export const DEFAULT_THEME: ThemeId = 'light';
export const DEFAULT_FONT: EditorFontId = 'default';

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function getEditorFontDefinition(id: EditorFontId): EditorFontDefinition {
  return EDITOR_FONTS.find((f) => f.id === id) ?? EDITOR_FONTS[0];
}
