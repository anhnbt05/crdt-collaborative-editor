import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadBackground, validateBackgroundFile } from '../api/workspaceApi';
import { errorMessage } from '../../access/model/presentation';

export function useBackgroundUpload(onUploaded: (source: string) => void) {
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState('');
  const active = useRef<AbortController>();
  const objectUrl = useRef<string>();
  const clearPreview = useCallback(() => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = undefined;
    setPreview(null);
  }, []);
  const cancel = useCallback(() => {
    const previous = active.current;
    active.current = undefined;
    previous?.abort();
    setUploading(false);
    setError('');
    clearPreview();
  }, [clearPreview]);
  useEffect(() => () => {
    active.current?.abort();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
  }, []);

  async function upload(file?: File) {
    if (!file) return;
    cancel();
    try { validateBackgroundFile(file); }
    catch (cause) { setError(errorMessage(cause)); return; }
    const controller = new AbortController();
    active.current = controller;
    objectUrl.current = URL.createObjectURL(file);
    setPreview(objectUrl.current);
    setUploading(true);
    try {
      const source = await uploadBackground(file, controller.signal);
      if (active.current === controller && !controller.signal.aborted) onUploaded(source);
    } catch (cause) {
      if (active.current !== controller || controller.signal.aborted) return;
      clearPreview();
      setError(errorMessage(cause));
    } finally {
      if (active.current === controller) {
        active.current = undefined;
        setUploading(false);
      }
    }
  }
  return { uploading, preview, error, upload, cancel, clearPreview };
}
