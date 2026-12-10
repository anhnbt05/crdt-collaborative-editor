export function getDocumentTitle(name: string): string {
  if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(name)) return 'Tài liệu không tên';
  return name.replace(/~[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, '');
}

export function parseDocumentInput(value: string, origin: string): string {
  const input = value.trim();
  if (!input) throw new Error('Nhập liên kết hoặc mã tài liệu cần mở.');
  if (!/^https?:/i.test(input) && !input.startsWith('?doc=')) return input;
  let url: URL;
  try { url = new URL(input, origin); }
  catch { throw new Error('Liên kết không hợp lệ. Hãy sao chép lại liên kết cộng tác.'); }
  if (url.origin !== origin) throw new Error('Hãy dùng liên kết cộng tác của trang SyncWrite này.');
  const name = url.searchParams.get('doc')?.trim();
  if (!name) throw new Error('Liên kết chưa có mã tài liệu. Hãy sao chép lại liên kết cộng tác.');
  return name;
}
