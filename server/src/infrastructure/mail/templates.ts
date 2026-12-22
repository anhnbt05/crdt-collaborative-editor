const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

/** Email actions are explicit buttons, with a plain-text alternative for mail clients. */
export function actionEmail(
  title: string,
  description: string,
  label: string,
  url: string,
  options: { details?: readonly { label: string; value: string }[]; note?: string } = {},
) {
  const details = options.details ?? [];
  const note = options.note ?? 'Nếu bạn không yêu cầu thao tác này, hãy bỏ qua email.';
  const rows = details
    .map(
      (detail) =>
        `<tr><td style="padding:10px 14px;color:#667085;font-size:13px;vertical-align:top;width:85px">${escape(detail.label)}</td><td style="padding:10px 14px;color:#182230;font-size:14px;line-height:1.6;word-break:break-word">${escape(detail.value)}</td></tr>`,
    )
    .join('');
  return {
    html: `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#182230">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escape(description)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8"><tr><td align="center" style="padding:28px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e4e7ec;border-radius:16px"><tr><td style="padding:32px 26px">
<p style="margin:0 0 26px;font-size:18px;font-weight:700;letter-spacing:-0.5px;color:#2563eb">SyncWrite</p>
<h1 style="margin:0 0 14px;font-size:24px;line-height:1.35;letter-spacing:-0.5px;font-weight:700">${escape(title)}</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.75;color:#475467;word-break:break-word">${escape(description)}</p>
${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;background:#f8fafc;border:1px solid #eaecf0;border-radius:10px">${rows}</table>` : ''}
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#2563eb;border-radius:8px"><a href="${escape(url)}" style="display:inline-block;padding:14px 22px;color:#ffffff;font-size:15px;font-weight:700;line-height:1.4;text-decoration:none">${escape(label)}</a></td></tr></table>
<p style="margin:20px 0 0;font-size:13px;line-height:1.7;color:#667085">${escape(note)}</p>
<div style="margin-top:26px;padding-top:20px;border-top:1px solid #eaecf0">
<p style="margin:0 0 8px;font-size:12px;line-height:1.6;color:#667085">Nếu nút chưa mở được, bạn có thể sao chép liên kết bên dưới.</p>
<a href="${escape(url)}" style="color:#475467;font-size:12px;line-height:1.7;word-break:break-all">${escape(url)}</a>
</div></td></tr></table>
<p style="margin:18px 0 0;font-size:11px;color:#667085">Email tự động từ SyncWrite</p>
</td></tr></table></body></html>`,
    text: [
      title,
      description,
      ...details.map((detail) => `${detail.label}\n${detail.value}`),
      `${label}\n${url}`,
      note,
    ].join('\n\n'),
  };
}
