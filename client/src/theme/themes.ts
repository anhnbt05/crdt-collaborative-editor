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

export const DEFAULT_THEME: ThemeId = 'light';

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
