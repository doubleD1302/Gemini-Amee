'use strict';
const path = require('node:path');
const { expect } = require('@playwright/test');

module.exports = async function createRiggedSprite(page) {
  await page.getByLabel('Tên asset', { exact: true }).fill('Mochi Express');
  await page.getByRole('button', { name: '48', exact: true }).click();
  await page.getByRole('button', { name: 'Tạo ảnh', exact: true }).click();
  await page.locator('.st-editor').waitFor();
  await page.getByRole('button', { name: 'Studio Ops', exact: true }).click();
  await expect(page.locator('dialog').getByLabel('JSON')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Chạy thử', exact: true })).toBeDisabled();
  await page.locator('dialog input[type=file]').setInputFiles(path.resolve(__dirname, '../../docs/Mochi-48.json'));
  await page.getByRole('button', { name: 'Chạy thử', exact: true }).click();
  await page.locator('.st-draft.ready').getByRole('button', { name: 'Giữ', exact: true }).click();
  await page.locator('.st-draft').waitFor({ state: 'hidden' });
};
