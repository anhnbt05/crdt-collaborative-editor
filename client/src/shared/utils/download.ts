import { toMarkdown, type MarkdownNode } from './markdown';

export function downloadText(filename: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function downloadMarkdown(document: MarkdownNode, name: string): void {
  const safeName = name.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 120) || 'document';
  downloadText(`${safeName}.md`, toMarkdown(document), 'text/markdown');
}
