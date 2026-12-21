/** Theme IDs are part of the persisted account contract shared by browser and server. */
export const THEME_IDS = ['light', 'retro', 'pastel', 'dracula', 'dim', 'sunset'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEME_IDS.some((id) => id === value);
}
