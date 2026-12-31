import { expect, type Page } from '@playwright/test';

export const SEED_EMAIL = 'alice@example.com';
export const SEED_PASSWORD = 'password123';
export const SEED_GUILD = 'Discord Clone Community';

/** Log in through the UI and wait for the app shell (server rail) to render. */
export async function login(page: Page, login = SEED_EMAIL, password = SEED_PASSWORD) {
  await page.goto('/');
  const userInput = page.locator('input[autocomplete="username"]');
  if (await userInput.isVisible().catch(() => false)) {
    await userInput.fill(login);
    await page.locator('input[autocomplete="current-password"]').fill(password);
    await page.locator('button[type="submit"]').click();
  }
  await expect(page.locator('nav[aria-label="Servers"]')).toBeVisible({ timeout: 15_000 });
}

/** Open the seeded community server from the server rail. */
export async function openSeedServer(page: Page) {
  await page.locator(`nav[aria-label="Servers"] button[title="${SEED_GUILD}"]`).click();
  await expect(page.locator('button', { hasText: SEED_GUILD }).first()).toBeVisible();
}

/** A 1x1 transparent PNG used by upload tests. */
export const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
