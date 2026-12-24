import { expect, test, type Page } from '@playwright/test';
import {
  mockCollaborationUi,
  uiDocument,
  uiOwner,
} from './helpers/collaborationUi';

async function assistant(
  page: Page,
  options: {
    theme?: string;
    kind?: string;
    conflict?: boolean;
    expired?: boolean;
  } = {},
) {
  const documentId = crypto.randomUUID();
  await mockCollaborationUi(page, options.theme ?? 'light');
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: {
        enabled: true,
        account: uiOwner,
        features: {
          managedAuth: true,
          workspace: true,
          email: true,
          google: true,
          ai: true,
        },
      },
    }),
  );
  const writes: string[] = [];
  const messages: Record<string, unknown>[] = [];
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const action = {
    id: 'human_approval_0123456789012345',
    kind: options.kind ?? 'update',
    expires_at: Date.now() / 1000 + (options.expired ? -1 : 300),
    payload: { document_id: documentId },
    preview:
      options.kind === 'share'
        ? {
            title: uiDocument.title,
            email: 'minh@syncwrite.invalid',
            previous_role: 'viewer',
            next_role: 'commenter',
          }
        : {
            title: uiDocument.title,
            before: 'Câu văn cũ.',
            after: 'Câu văn mới.',
          },
  };
  await page.route('**/ai-api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/session'))
      return route.fulfill({
        json: {
          mode: 'backend',
          document_tools: true,
          model_configured: true,
          history_store: 'memory',
          history_ttl_seconds: 86400,
        },
      });
    if (path.includes('/actions/')) {
      writes.push(`${request.method()} ${path}`);
      if (request.method() === 'POST') await hold;
      return route.fulfill(
        options.conflict
          ? { status: 409, json: { error: 'document_changed' } }
          : {
              json: {
                applied: request.method() === 'POST',
                result: { id: documentId },
              },
            },
      );
    }
    if (path.endsWith('/messages')) {
      messages.push(request.postDataJSON());
      return route.fulfill({
        contentType: 'text/event-stream',
        body:
          `event: start\ndata: {"conversation_id":"approval"}\n\n` +
          `event: done\ndata: ${JSON.stringify({ text: '', message_code: 'confirmation_required', status: 'awaiting_confirmation', pending_actions: [action] })}\n\n`,
      });
    }
    return route.fulfill({ json: { id: 'approval', messages: [] } });
  });
  await page.goto(`/?doc=${documentId}`);
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await expect(composer).toBeEnabled();
  await composer.fill('Giúp mình sửa tài liệu');
  await expect(composer).toHaveValue('Giúp mình sửa tài liệu');
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(page.locator('.ai-action')).toBeVisible();
  return { writes, messages, release, documentId };
}

test('managed session sends current document and only applies after approval, once', async ({
  page,
}) => {
  const f = await assistant(page);
  expect(f.messages[0].document_id).toBe(f.documentId);
  expect(f.writes).toEqual([]);
  await expect(page.locator('.ai-action-before')).toContainText('Câu văn cũ.');
  await expect(page.locator('.ai-action-after')).toContainText('Câu văn mới.');
  await page.getByRole('button', { name: 'Chấp nhận', exact: true }).click();
  try {
    await expect.poll(() => f.writes.length).toBe(1);
    await expect(
      page.getByRole('button', { name: 'Xóa hội thoại', exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Đóng trợ lý', exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' }),
    ).toBeDisabled();
  } finally {
    f.release();
  }
  await expect(page.locator('.ai-action-status')).toContainText('Đã áp dụng.');
  await expect(
    page.getByRole('button', { name: 'Chấp nhận', exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toEqual([
    'POST /ai-api/v1/actions/human_approval_0123456789012345/confirm',
  ]);
});

test('cancelling a destructive proposal never sends a confirmation', async ({
  page,
}) => {
  const f = await assistant(page, { kind: 'delete' });
  await expect(page.locator('.ai-action')).toContainText(
    'Bạn có chắc chắn muốn xóa?',
  );
  expect(f.writes).toEqual([]);
  await page
    .locator('.ai-action')
    .getByRole('button', { name: 'Hủy', exact: true })
    .click();
  await expect(page.locator('.ai-action-status')).toContainText(
    'Đã hủy đề xuất.',
  );
  expect(f.writes).toEqual([
    'DELETE /ai-api/v1/actions/human_approval_0123456789012345',
  ]);
});

test('a stale approval shows conflict without retrying the write', async ({
  page,
}) => {
  const f = await assistant(page, { conflict: true });
  f.release();
  await page.getByRole('button', { name: 'Chấp nhận', exact: true }).click();
  await expect(page.locator('.ai-action-status')).toContainText('đã thay đổi');
  await expect(
    page.getByRole('button', { name: 'Chấp nhận', exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
});

test('expired proposal cannot be approved', async ({ page }) => {
  const f = await assistant(page, { expired: true });
  await expect(page.locator('.ai-action-status')).toContainText('đã hết hạn');
  await expect(
    page.getByRole('button', { name: 'Chấp nhận', exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test('navigation during approval preserves the panel and its eventual result', async ({
  page,
}) => {
  const f = await assistant(page);
  await page.getByRole('button', { name: 'Chấp nhận', exact: true }).click();
  try {
    await expect.poll(() => f.writes.length).toBe(1);
    await page.evaluate(() => {
      history.pushState(null, '', '/');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(
      page.getByRole('heading', { name: 'Tài liệu của tôi', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('dialog', { name: 'Trợ lý soạn thảo' }),
    ).toBeVisible();
    await expect(page.locator('.ai-action-status')).toContainText('Đang xử lý');
  } finally {
    f.release();
  }
  await expect(page.locator('.ai-action-status')).toContainText('Đã áp dụng.');
  expect(f.messages).toHaveLength(1);
  expect(f.writes).toHaveLength(1);
});

for (const theme of ['light', 'dracula']) {
  test(`sharing approval fits a narrow viewport in ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const f = await assistant(page, { theme, kind: 'share' });
    await expect(page.locator('.ai-action')).toContainText(
      'Người xem → Người nhận xét',
    );
    const accept = page.getByRole('button', { name: 'Chấp nhận', exact: true });
    await expect(accept).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`approval-${theme}.png`),
    });
    expect(f.writes).toEqual([]);
  });
}
