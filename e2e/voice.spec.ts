import { test, expect } from '@playwright/test';
import { login, openSeedServer } from './helpers';

test.describe('Voice', () => {
  // Uses Chromium's fake media devices (see playwright.config.ts) so no microphone is required.
  test('joins a voice channel, shows connection controls, and disconnects', async ({ page }) => {
    await login(page, 'bob@example.com');
    await openSeedServer(page);

    // Seeded voice channel in the community server.
    await page.locator('button', { hasText: 'Music Lounge' }).first().click();

    // A successful join swaps the main area to the voice view with call controls.
    await expect(page.getByRole('heading', { name: 'Music Lounge' }).or(page.locator('main h1', { hasText: 'Music Lounge' })).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('main').getByText('IN THIS CHANNEL')).toBeVisible();

    // Leave the call.
    await page.getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByRole('button', { name: 'Disconnect' })).toHaveCount(0, { timeout: 10_000 });
  });
});
