import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { imageFileError } from '../../../shared/utils/imageFile';
import { pastedTable } from '../infrastructure/clipboardTable';
import { CHAT_IMAGE_TYPES, insertMessageTable } from '../model/composer';
import { aiErrorMessage, assistantMessages as copy } from '../model/messages';

export function useChatComposer() {
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<File | string>();
  const [error, setError] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const image = typeof attachment === 'string' ? attachment : undefined;
  const reading = attachment instanceof File;

  useEffect(() => {
    if (!(attachment instanceof File)) return;
    const reader = new FileReader();
    reader.onload = () => setAttachment(String(reader.result));
    reader.onerror = () => {
      setAttachment(undefined);
      setError(copy.readFailed);
    };
    reader.readAsDataURL(attachment);
    return () => reader.abort();
  }, [attachment]);

  function attach(file: File) {
    const problem = imageFileError(file, CHAT_IMAGE_TYPES);
    setError(problem ? aiErrorMessage(problem) : '');
    if (!problem) setAttachment(file);
  }

  function changeInput(text: string) {
    setInput(text);
    setError('');
  }

  function insertTable(rows: readonly (readonly string[])[]) {
    const element = field.current;
    if (!element) return;
    const next = insertMessageTable(input, element.selectionStart, element.selectionEnd, rows);
    if (!next) return setError(copy.tableTooLarge);
    changeInput(next.value);
    element.focus();
    requestAnimationFrame(() => {
      element.setSelectionRange(next.cursor, next.cursor);
      element.scrollTop = element.scrollHeight;
    });
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const table = pastedTable(event.clipboardData);
    const file = event.clipboardData.files[0];
    if (!file && !table) return;
    event.preventDefault();
    if (table) insertTable(table);
    else attach(file);
  }

  function reset() {
    changeInput('');
    setAttachment(undefined);
  }

  return {
    field, input, image, reading, error, changeInput, attach, paste, reset,
    removeImage: () => setAttachment(undefined),
    insertTemplate: () => insertTable(copy.tableTemplate),
    content: input.trim() || (image ? copy.describeImage : ''),
  };
}
