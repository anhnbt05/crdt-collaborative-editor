import { useRef, useState } from 'react';
import type { PersonalWorkspace } from '../../../../../shared/workspace';
import { uploadBackground } from '../api/workspaceApi';
import { errorMessage } from '../../access/model/presentation';

export function useWorkspaceAppearance(value: PersonalWorkspace) {
  const [draft, setDraft] = useState(value);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  async function upload(file?: File) {
    if (!file || pending.current) return;
    pending.current = true;
    setUploading(true);
    setError('');
    try {
      const backgroundImage = await uploadBackground(file);
      setDraft((old) => ({ ...old, backgroundImage }));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      pending.current = false;
      setUploading(false);
    }
  }
  return { draft, setDraft, uploading, error, upload };
}
