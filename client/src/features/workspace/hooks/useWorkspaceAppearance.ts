import { useCallback, useEffect, useRef, useState } from 'react';
import type { Background, PersonalWorkspace } from '../../../../../shared/workspace';
import { useBackgroundUpload } from './useBackgroundUpload';

function sameAppearance(left: PersonalWorkspace, right: PersonalWorkspace) {
  return left.name === right.name && left.theme === right.theme
    && left.background === right.background && left.backgroundImage === right.backgroundImage
    && left.revision === right.revision;
}

export function useWorkspaceAppearance(
  value: PersonalWorkspace,
  onSave: (draft: PersonalWorkspace) => Promise<PersonalWorkspace | null>,
) {
  const [draft, setDraft] = useState(value);
  const baseline = useRef(value);
  const acceptUpload = useCallback((backgroundImage: string) => {
    setDraft(current => ({ ...current, backgroundImage }));
  }, []);
  const background = useBackgroundUpload(acceptUpload);
  const { uploading, clearPreview } = background;
  useEffect(() => {
    const previous = baseline.current;
    baseline.current = value;
    if (!uploading && sameAppearance(draft, previous)) {
      setDraft(value);
      clearPreview();
    }
  }, [draft, value, uploading, clearPreview]);

  function selectBackground(selection: Background) {
    background.cancel();
    setDraft(current => ({ ...current, background: selection, backgroundImage: null }));
  }
  function reset(defaults = false) {
    background.cancel();
    setDraft(defaults ? { ...value, theme: 'light', background: 'default', backgroundImage: null } : value);
  }
  async function save() {
    if (uploading) return;
    const saved = await onSave(draft);
    if (saved) setDraft(saved);
  }
  return {
    draft, setDraft, uploading, error: background.error,
    preview: background.preview ?? draft.backgroundImage,
    dirty: !sameAppearance(draft, value),
    upload: background.upload, selectBackground, reset, save,
  };
}
