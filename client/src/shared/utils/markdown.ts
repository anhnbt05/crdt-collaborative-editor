type Node = { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: Array<{ type: string }>; content?: Node[] };

function inline(node: Node): string {
  if (node.type === 'hardBreak') return '  \n';
  if (node.type !== 'text') return (node.content ?? []).map(inline).join('');
  let value = (node.text ?? '').replace(/([\\`*_\[\]])/g, '\\$1');
  for (const mark of node.marks ?? []) {
    if (mark.type === 'bold') value = `**${value}**`;
    if (mark.type === 'italic') value = `*${value}*`;
    if (mark.type === 'code') value = `\`${value}\``;
  }
  return value;
}

export function markdownTable(rows: string[][], alignments: unknown[] = []): string {
  const columns = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (!columns) return '';
  const lines = rows.map(row => {
    const cells = Array.from({ length: columns }, (_, index) =>
      (row[index] ?? '').trim().replace(/\|/g, '\\|').replace(/\r?\n+/g, '<br>'));
    return '| ' + cells.join(' | ') + ' |';
  });
  const rules = Array.from({ length: columns }, (_, index) =>
    alignments[index] === 'center' ? ':---:' : alignments[index] === 'right' ? '---:' : '---');
  lines.splice(1, 0, '| ' + rules.join(' | ') + ' |');
  return lines.join('\n');
}

function block(node: Node, depth = 0): string {
  const content = node.content ?? [];
  if (node.type === 'text') return inline(node);
  if (node.type === 'table') {
    const rows = content.map(row => row.content ?? []);
    const values = rows.map(row => row.map(cell =>
      (cell.content ?? []).map(child => block(child)).join('\n')));
    const alignments = rows[0]?.map(cell => cell.content?.[0]?.attrs?.textAlign);
    return markdownTable(values, alignments);
  }
  if (node.type === 'image') {
    const alt = String(node.attrs?.alt ?? '').replace(/([\\\[\]])/g, '\\$1');
    const src = String(node.attrs?.src ?? '');
    if (!src || /^(data|javascript):/i.test(src)) return alt || '[Ảnh]';
    return `![${alt}](${typeof window !== 'undefined' ? new URL(src, window.location.origin).href : src})`;
  }
  if (node.type === 'heading') return `${'#'.repeat(Number(node.attrs?.level ?? 1))} ${content.map(inline).join('')}`;
  if (node.type === 'paragraph') return content.map(inline).join('');
  if (node.type === 'horizontalRule') return '---';
  if (node.type === 'codeBlock') return `\`\`\`\n${content.map((item) => item.text ?? '').join('')}\n\`\`\``;
  if (node.type === 'blockquote') return content.map((item) => block(item, depth)).join('\n').split('\n').map((line) => `> ${line}`).join('\n');
  if (node.type === 'bulletList' || node.type === 'orderedList') {
    const start = Number(node.attrs?.start ?? 1);
    return content.map((item, index) => {
      const label = node.type === 'bulletList' ? '-' : `${start + index}.`;
      return `${'  '.repeat(depth)}${label} ${(item.content ?? []).map((child) => block(child, depth + 1)).join('\n')}`;
    }).join('\n');
  }
  return content.map((item) => block(item, depth)).join('\n\n');
}

export function toMarkdown(document: Node): string {
  return `${(document.content ?? []).map((node) => block(node)).join('\n\n').trimEnd()}\n`;
}

export function downloadMarkdown(document: Node, name: string): void {
  const safeName = name.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 120) || 'document';
  const url = URL.createObjectURL(new Blob([toMarkdown(document)], { type: 'text/markdown;charset=utf-8' }));
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeName}.md`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
