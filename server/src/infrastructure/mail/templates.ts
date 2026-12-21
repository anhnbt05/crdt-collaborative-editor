const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

/** Email actions are explicit buttons, with a plain-text alternative for mail clients. */
export function actionEmail(title: string, description: string, label: string, url: string) {
  return {
    html: `<html lang="vi"><body style="margin:0;background:#f4f4f2;font-family:Arial,sans-serif;color:#18181b"><main style="max-width:520px;margin:40px auto;background:white;border-radius:16px;padding:36px"><p style="font-weight:700;color:#2563eb">SyncWrite</p><h1 style="font-size:24px">${escape(title)}</h1><p style="line-height:1.7">${escape(description)}</p><p style="margin:28px 0"><a href="${escape(url)}" style="display:inline-block;background:#2563eb;color:white;text-decoration:none;border-radius:8px;padding:14px 24px;font-weight:bold">${escape(label)}</a></p><p style="font-size:13px;color:#52525b">Nếu bạn không yêu cầu thao tác này, hãy bỏ qua email.</p></main></body></html>`,
    text: `${title}\n\n${description}\n\n${label}: ${url}\n\nNếu bạn không yêu cầu thao tác này, hãy bỏ qua email.`,
  };
}
