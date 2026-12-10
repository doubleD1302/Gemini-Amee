'use strict';
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');
const { ChatHistory, WorkHistory } = require('../../desktop/work-history.cjs');

test('project library keeps session navigation visible and reveals editing controls on demand', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-layout-'));
  const profile = path.join(dir, 'profile');
  const projects = new ProjectStore(path.join(profile, 'projects.json'));
  const roots = ['Gemini web', 'Việt hóa Android', 'ShopNova'].map(name => path.join(dir, name));
  for (const root of roots) { fs.mkdirSync(root); projects.openFolder(root); }
  projects.openFolder(roots[0]);
  const chats = [
    ['Tối ưu công cụ và extension', 0], ['Đọc tiếp HANDOFF.md', 0],
    ['Kiểm tra bản dịch giao diện', 1], ['Cập nhật tài liệu dự án', 2]
  ].map(([title, i], n) => ({
    id: 'chat-' + n, title, workspaceRoot: roots[i], createdAt: 100 - n, updatedAt: 100 - n,
    messages: [{ id: 'm', role: 'user', text: title }]
  }));
  new ChatHistory(profile).save(chats.map(chat => chat.id), chats);
  const history = new WorkHistory(path.join(profile, 'work-history'));
  history.save(roots[0], 'agent', 'main', roots[0], { run: { id: 'run-1', goal: 'Kiểm tra khôi phục phiên' }, savedAt: 98 });
  history.save(roots[0], 'cli', 'cli1', roots[0], { historyId: 'cli-a', title: 'Chạy bộ kiểm thử Windows', savedAt: 97 });
  const args = ['--user-data-dir=' + profile];
  if (process.env.AMEE_TEST_SOURCE) args.unshift(path.resolve('.'));
  const app = await _electron.launch({ executablePath: process.env.AMEE_TEST_SOURCE ? require('electron') : path.resolve('release/win-unpacked/Gemini Project Studio.exe'), args });
  t.after(async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1080, height: 720 });
  const sidebar = page.locator('.project-sidebar-list');
  const branch = sidebar.locator('.project-branch').filter({has: page.getByRole('button', { name: 'Gemini web', exact: true })});
  await expect(branch.locator('.project-session-link')).toHaveCount(4);
  await page.mouse.move(900, 10);
  await expect(branch.locator('.project-row-tools')).toHaveCSS('opacity', '0');
  const capture = async (locator, name) => {
    if (process.env.AMEE_LAYOUT_PREVIEW) await locator.screenshot({path:path.join(process.env.AMEE_LAYOUT_PREVIEW, name + '.png')});
  };
  await capture(sidebar, 'thanh-ben');
  await branch.locator('.project-pick').focus();
  await page.keyboard.press('Tab');
  await expect(branch.getByRole('button', {name:'Cuộc trò chuyện mới · Gemini web'})).toBeFocused();
  await expect(branch.locator('.project-row-tools')).toHaveCSS('opacity', '1');
  await branch.getByRole('button', {name:'Quản lý Gemini web'}).click();
  const modal = page.getByRole('dialog', {name:'Thư viện dự án'});
  await expect(modal.locator('.project-identity h3')).toHaveText('Gemini web');
  await expect(modal.getByRole('button', {name:'Gỡ khỏi danh sách'})).toHaveCount(0);
  await expect(modal.locator('.project-detail-row')).toHaveCount(4);
  await capture(modal, 'thu-vien');
  await modal.getByRole('button', {name:'Tùy chọn phiên · Đọc tiếp HANDOFF.md'}).click();
  await modal.getByRole('button', {name:'Đổi tên',exact:true}).click();
  await modal.getByRole('textbox', {name:'Tên cuộc trò chuyện'}).fill('Đọc bàn giao');
  await modal.getByRole('button', {name:'Lưu', exact:true}).click();
  await expect(modal.getByTitle('Đọc bàn giao', {exact:true})).toBeVisible();
  await modal.getByRole('button', {name:'Cài đặt',exact:true}).click();
  await expect(modal.getByRole('textbox', {name:'Tên dự án',exact:true})).toHaveValue('Gemini web');
  await expect(modal.getByRole('button', {name:'Gỡ khỏi danh sách'})).toBeVisible();
  await modal.getByRole('button', {name:'Thư mục',exact:true}).click();
  await expect(modal.getByRole('button', {name:'Thêm thư mục'})).toBeVisible();
  await modal.getByRole('button', {name:'Lệnh và quy tắc',exact:true}).click();
  await expect(modal.getByRole('button', {name:'Mở quy tắc và kỹ năng'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).not.toBeVisible();
});
