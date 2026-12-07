import React, { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import {
  DEFAULT_THEME,
  THEMES,
  ThemeId,
  getThemeDefinition,
} from './themes';
import { readStorage, writeStorage } from '../utils/storage';

const THEME_STORAGE_KEY = 'crdt-editor:theme';
interface ThemeContextValue {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredTheme(): ThemeId {
  const saved = readStorage(THEME_STORAGE_KEY);
  return saved && THEMES.some((t) => t.id === saved) ? (saved as ThemeId) : DEFAULT_THEME;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeId>(readStoredTheme);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const themeDef = getThemeDefinition(theme);
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = themeDef.isDark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeDef.themeColor);
  }, [theme]);

  useEffect(() => {
    writeStorage(THEME_STORAGE_KEY, theme);
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
