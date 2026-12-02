import React, { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import {
  DEFAULT_FONT,
  DEFAULT_THEME,
  EDITOR_FONTS,
  EditorFontId,
  THEMES,
  ThemeId,
  getEditorFontDefinition,
  getThemeDefinition,
} from './themes';
import { readStorage, writeStorage } from '../utils/storage';

const THEME_STORAGE_KEY = 'crdt-editor:theme';
const FONT_STORAGE_KEY = 'crdt-editor:font';

interface ThemeContextValue {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  editorFont: EditorFontId;
  setEditorFont: (font: EditorFontId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredTheme(): ThemeId {
  const saved = readStorage(THEME_STORAGE_KEY);
  return saved && THEMES.some((t) => t.id === saved) ? (saved as ThemeId) : DEFAULT_THEME;
}

function readStoredFont(): EditorFontId {
  const saved = readStorage(FONT_STORAGE_KEY);
  return saved && EDITOR_FONTS.some((f) => f.id === saved) ? (saved as EditorFontId) : DEFAULT_FONT;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeId>(readStoredTheme);
  const [editorFont, setEditorFont] = useState<EditorFontId>(readStoredFont);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const themeDef = getThemeDefinition(theme);
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = themeDef.isDark ? 'dark' : 'light';
  }, [theme]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const fontDef = getEditorFontDefinition(editorFont);
    root.setAttribute('data-editor-font', editorFont);
    root.style.setProperty('--editor-font', fontDef.stack);
  }, [editorFont]);

  useEffect(() => {
    writeStorage(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    writeStorage(FONT_STORAGE_KEY, editorFont);
  }, [editorFont]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, editorFont, setEditorFont }}>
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
