import type { ThemeId } from '../../../../shared/themes';
export type { ThemeId } from '../../../../shared/themes';
export { isThemeId } from '../../../../shared/themes';

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  tone: 'Sáng' | 'Tối';
  isDark: boolean;
  themeColor: string;
  swatches: [string, string, string];
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'light',
    label: 'Light',
    tone: 'Sáng',
    isDark: false,
    themeColor: '#fafaf9',
    swatches: ['#f4f4f2', '#ffffff', '#2563eb'],
  },
  {
    id: 'retro',
    label: 'Retro',
    tone: 'Sáng',
    isDark: false,
    themeColor: '#ebdfc0',
    swatches: ['#e4d8b4', '#ece3ca', '#a93b30'],
  },
  {
    id: 'pastel',
    label: 'Pastel',
    tone: 'Sáng',
    isDark: false,
    themeColor: '#f9f7fb',
    swatches: ['#f3eff6', '#ffffff', '#8645d4'],
  },
  {
    id: 'dracula',
    label: 'Dracula',
    tone: 'Tối',
    isDark: true,
    themeColor: '#21222c',
    swatches: ['#21222c', '#282a36', '#ff79c6'],
  },
  {
    id: 'dim',
    label: 'Dim',
    tone: 'Tối',
    isDark: true,
    themeColor: '#242933',
    swatches: ['#242933', '#2a303c', '#9fe88d'],
  },
  {
    id: 'sunset',
    label: 'Sunset',
    tone: 'Tối',
    isDark: true,
    themeColor: '#131d24',
    swatches: ['#10191f', '#17232b', '#ff865b'],
  },
];

export const DEFAULT_THEME: ThemeId = 'light';

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
