export function pastedTable(data: DataTransfer): string[][] | null {
  const html = data.getData('text/html');
  if (/<table\b/i.test(html)) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const table = template.content.querySelector('table');
    if (table?.rows.length) {
      return Array.from(table.rows, row => Array.from(row.cells, cell => cell.textContent ?? ''));
    }
  }
  const text = data.getData('text/plain').replace(/[\r\n]+$/, '');
  return text.includes('\t') && text.includes('\n') ? text.split(/\r?\n/).map(row => row.split('\t')) : null;
}
