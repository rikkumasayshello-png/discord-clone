import { test, expect } from '@playwright/test';

const uniq = Date.now().toString(36);
const email = `e2e_${uniq}@example.com`;
const username = `e2e_${uniq}`;
const password = 'password123';

test.describe('Authentication', () => {
  test('registers a new account, logs out, and logs back in', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Register', exact: true }).click();
    await expect(page.getByText('Create an account')).toBeVisible();

    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[placeholder="optional"]').fill('E2E Tester');
    await page.locator('input[autocomplete="username"]').fill(username);
    await page.locator('input[autocomplete="new-password"]').fill(password);
    await page.getByRole('button', { name: 'Create Account' }).click();

    // Signed in: the app shell renders with the server rail and the DM home.
    await expect(page.locator('nav[aria-label="Servers"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Friends').first()).toBeVisible();

    // Log out from user settings.
    await page.locator('button[title="User Settings"]').click();
    await page.getByRole('button', { name: 'Log Out' }).click();
    await expect(page.getByText('Welcome back!')).toBeVisible({ timeout: 10_000 });

    // Log back in with the new account.
    await page.locator('input[autocomplete="username"]').fill(email);
    await page.locator('input[autocomplete="current-password"]').fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('nav[aria-label="Servers"]')).toBeVisible({ timeout: 15_000 });
  });

  test('rejects a wrong password', async ({ page }) => {
    await page.goto('/');
    await page.locator('input[autocomplete="username"]').fill('alice@example.com');
    await page.locator('input[autocomplete="current-password"]').fill('definitely-wrong-password');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText('Login or password is invalid.')).toBeVisible();
  });
});
