import { test, expect } from '@playwright/test';
import { PIXEL_PNG, login } from './helpers';

const stamp = Date.now().toString(36);
const serverName = `E2E Server ${stamp}`;
const channelName = `e2e-chan-${stamp}`;

test.describe('Messaging', () => {
  test('creates a server and channel, then sends, reacts, replies and uploads an image', async ({ page }) => {
    await login(page);

    // ---- Create a server -------------------------------------------------
    await page.locator('button[title="Add a Server"]').click();
    await expect(page.getByRole('heading', { name: 'Add a Server' })).toBeVisible();
    await page.getByText('Create My Own').click();
    await page.locator('input[placeholder="My Cool Server"]').fill(serverName);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.locator(`nav[aria-label="Servers"] button[title="${serverName}"]`)).toBeVisible({ timeout: 15_000 });

    // ---- Create a text channel from the server header context menu -------
    const header = page.locator('button', { hasText: serverName }).first();
    await header.click({ button: 'right' });
    await page.getByText('Create Channel', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Create Channel' })).toBeVisible();
    await page.locator('input[placeholder="new-channel"]').first().fill(channelName);
    await page.getByRole('button', { name: 'Create', exact: true }).click();

    // The new channel is selected automatically.
    await expect(page.locator('main h1', { hasText: channelName })).toBeVisible({ timeout: 15_000 });
    const composer = page.locator('main textarea[aria-label="Message"]');
    await expect(composer).toBeVisible();

    // ---- Send a message ---------------------------------------------------
    const messageText = `Hello from the E2E suite ${stamp}`;
    await composer.fill(messageText);
    await composer.press('Enter');
    const message = page.locator('main .dc-msg', { hasText: messageText }).last();
    await expect(message).toBeVisible({ timeout: 10_000 });

    // ---- React with 👍 ----------------------------------------------------
    await message.hover();
    await message.locator('button[title="Add Reaction"]').click();
    await page.locator('button[title=":thumbsup:"]').first().click();
    await expect(message.locator('button', { hasText: '👍' })).toBeVisible({ timeout: 10_000 });

    // ---- Reply to the message --------------------------------------------
    await message.hover();
    await message.locator('button[title="Reply"]').click();
    const replyText = `Replying from E2E ${stamp}`;
    await composer.fill(replyText);
    await composer.press('Enter');
    await expect(page.locator('main').getByText(replyText)).toBeVisible({ timeout: 10_000 });

    // ---- Upload an image attachment --------------------------------------
    await page.locator('main input[type="file"]').first().setInputFiles({
      name: 'e2e-pixel.png',
      mimeType: 'image/png',
      buffer: PIXEL_PNG,
    });
    await composer.fill(`Image upload from E2E ${stamp}`);
    await composer.press('Enter');
    await expect(page.locator('main img[src*="/uploads/"]').last()).toBeVisible({ timeout: 15_000 });
  });

  test('edits and deletes an own message', async ({ page }) => {
    await login(page);
    await page.locator('nav[aria-label="Servers"] button').nth(1).click();
    await expect(page.locator('main')).toBeVisible();

    const composer = page.locator('main textarea[aria-label="Message"]');
    const text = `Editable message ${stamp}`;
    await composer.fill(text);
    await composer.press('Enter');
    const message = page.locator('main .dc-msg', { hasText: text }).last();
    await expect(message).toBeVisible({ timeout: 10_000 });

    // Edit
    await message.hover();
    await message.locator('button[title="Edit"]').click();
    await composer.fill(`${text} (edited)`);
    await composer.press('Enter');
    await expect(page.locator('main').getByText(`${text} (edited)`)).toBeVisible({ timeout: 10_000 });

    // Delete via the message context menu
    const edited = page.locator('main .dc-msg', { hasText: `${text} (edited)` }).last();
    await edited.click({ button: 'right' });
    await page.getByText('Delete Message', { exact: true }).click();
    const confirm = page.getByRole('button', { name: 'Delete', exact: true });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(page.locator('main').getByText(`${text} (edited)`)).toHaveCount(0, { timeout: 10_000 });
  });
});
