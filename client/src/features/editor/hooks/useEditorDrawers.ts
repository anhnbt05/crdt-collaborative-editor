import { useEffect, useState } from 'react';

// Keep in sync with the drawer breakpoint in editor.css and history.css.
const COMPACT_DRAWER_QUERY = '(max-width: 1279px)';

type Drawer = 'outline' | 'history';

export function useEditorDrawers() {
  const [state, setState] = useState(() => ({
    compact: window.matchMedia(COMPACT_DRAWER_QUERY).matches,
    open: [] as Drawer[],
  }));

  useEffect(() => {
    const media = window.matchMedia(COMPACT_DRAWER_QUERY);
    const syncLayout = () => {
      setState((previous) => ({
        compact: media.matches,
        // Retain the most recently opened panel when switching to overlays.
        open: media.matches ? previous.open.slice(-1) : previous.open,
      }));
    };

    syncLayout();
    media.addEventListener('change', syncLayout);
    return () => media.removeEventListener('change', syncLayout);
  }, []);

  const closeDrawers = () => setState((previous) => ({ ...previous, open: [] }));

  useEffect(() => {
    if (!state.compact || state.open.length === 0) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setState((previous) => ({ ...previous, open: [] }));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [state.compact, state.open.length]);

  const toggleDrawer = (drawer: Drawer) => {
    setState((previous) => ({
      ...previous,
      open: previous.open.includes(drawer)
        ? previous.open.filter((item) => item !== drawer)
        : [...(previous.compact ? [] : previous.open), drawer],
    }));
  };

  const closeDrawer = (drawer: Drawer) => {
    setState((previous) => ({
      ...previous,
      open: previous.open.filter((item) => item !== drawer),
    }));
  };

  return {
    outlineOpen: state.open.includes('outline'),
    historyOpen: state.open.includes('history'),
    isCompact: state.compact,
    toggleDrawer,
    closeDrawer,
    closeDrawers,
  };
}
