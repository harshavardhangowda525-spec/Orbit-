import { test, expect } from '@playwright/test';
import { signIn, SEED } from './helpers';

test('the owner sets GST, writes an invoice with a live GST preview, and the customer opens it', async ({ page, context }) => {
  await signIn(page, SEED.salon);
  await page.goto('/bridge?view=money');
  // Money opens on Khata's books; invoices are the second tab.
  await page.getByTestId('tab-invoices').click();
  const money = page.getByTestId('money');
  await expect(money).toContainText('Still to come in');

  await money.getByRole('button', { name: /Add your GSTIN/ }).click();
  const gst = page.getByTestId('gst-settings');
  await gst.getByPlaceholder('29ABCDE1234F1Z5').fill('29ABCDE1234F1Z5');
  await gst.getByRole('button', { name: 'Save' }).click();
  await expect(money.getByText('GST and invoice settings')).toBeVisible();

  await money.getByRole('button', { name: 'New invoice' }).click();
  const form = page.getByTestId('invoice-form');
  await form.getByLabel('Customer name').fill('Priya Nair');
  await form.getByLabel('Mobile number').fill('9845000111');
  await form.getByLabel('Item or service').fill('Hair spa');
  await form.getByLabel('Price').fill('1180');
  // Prices include GST: 1,000 taxable + 90 CGST + 90 SGST.
  await expect(form).toContainText('₹1,000');
  await expect(form).toContainText('₹90');
  await form.getByRole('button', { name: 'Save and send' }).click();

  // The invoice opens with how the sending went, and the customer's link (no messaging channel is connected locally).
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/INV\/\d{2}-\d{2}\/\d{4}/);
  await expect(page.getByRole('status')).toBeVisible();
  const link = await page.getByRole('textbox', { name: 'Invoice' }).inputValue();
  expect(link).toMatch(/\/i\/[0-9a-f-]{36}\./);
  await page.getByRole('button', { name: 'Back' }).click();
  const row = money.locator('.u-row', { hasText: 'Priya Nair' }).first();
  await expect(row).toContainText('Hair spa');
  await expect(row).toContainText('₹1,180');
  const customer = await context.newPage();
  await customer.goto(link);
  // What the customer sees first: the amount and what it is for.
  await expect(customer.getByTestId('invoice')).toContainText('₹1,180');
  await expect(customer.getByTestId('invoice')).toContainText('Hair spa');
  // The full tax invoice is what prints and downloads.
  const inv = customer.getByTestId('invoice-paper');
  await expect(inv).toContainText('Tax invoice');
  await expect(inv).toContainText('GSTIN: 29ABCDE1234F1Z5');
  await expect(inv).toContainText('Priya Nair');
  await expect(inv).toContainText('Karnataka');
  await expect(inv).toContainText('₹1,180');
});
