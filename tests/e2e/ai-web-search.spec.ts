import { expect, test } from '@playwright/test';

test('web references are separate clickable sources and survive temporary history recovery', async ({ page }) => {
  let sent = false;
  const source = { kind: 'web', title: 'CRDT reference', url: 'https://example.org/crdt' };
  const unsafe = { ...source, title: 'Unsafe source', url: 'javascript:alert(1)' };
  await page.route('**/ai-api/v1/**', route => {
    const url = route.request().url();
    if (url.endsWith('/session')) return route.fulfill({ json: {
      mode: 'local', document_tools: false, model_configured: true,
      history_store: 'memory', history_ttl_seconds: 86400,
    } });
    if (url.endsWith('/messages')) {
      sent = true;
      return route.fulfill({ contentType: 'text/event-stream', body:
        'event: start\ndata: {"conversation_id":"web-current","context_limited":false}\n\n' +
        `event: done\ndata: ${JSON.stringify({ text: 'Replicas converge.', status: 'completed', sources: [source, unsafe] })}\n\n`,
      });
    }
    return route.fulfill({ json: { id: 'web-current', messages: sent ? [
      { role: 'user', content: 'Search the web for a CRDT reference.' },
      { role: 'assistant', content: 'Replicas converge.', web_sources: [source, unsafe] },
    ] : [], context_limited: false } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  await page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' }).fill('Search the web for a CRDT reference.');
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  const sources = page.getByRole('navigation', { name: 'Nguồn tra cứu web' });
  await expect(sources.getByRole('link', { name: 'CRDT reference' })).toHaveAttribute('href', source.url);
  await expect(sources.getByRole('link')).toHaveCount(1);
  await expect(sources.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
  await page.reload();
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  await expect(sources.getByRole('link', { name: 'CRDT reference' })).toHaveAttribute('href', source.url);
  await expect(sources.getByRole('link')).toHaveCount(1);
});
