import { test, expect } from '@playwright/test';

test.describe('CarGPT Basic Flow', () => {
  test.beforeEach(async ({ page }) => {
    // We assume the dev server is running at http://localhost:5173
    await page.goto('http://localhost:5173');
  });

  test('should load the home page with the initial form', async ({ page }) => {
    await expect(page).toHaveTitle(/CarGPT/);
    await expect(page.locator('h1')).toContainText(/Describe the car you're looking for/i);
    await expect(page.locator('textarea')).toBeVisible();
    await expect(page.getByRole('button', { name: /Find my perfect cars/i })).toBeVisible();
  });

  test('should show an inline alert when submitting short description', async ({ page }) => {
    await page.fill('textarea', 'too short');
    await page.click('button:has-text("Find my perfect cars")');
    await expect(page.getByRole('alert')).toContainText(/Please describe your requirements/i);
  });
});
