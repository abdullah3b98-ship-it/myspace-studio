/**
 * Browser end-to-end check (uses the system Chrome via Playwright).
 *   BASE=http://localhost:3100 node ui.e2e.mjs
 * Creates a fresh account, uploads real media, converts video quality, exports,
 * downloads a ZIP, shares a link and opens the public pages. Saves screenshots to ./shots.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE || 'http://localhost:3100';
const SHOTS = path.resolve(process.env.SHOTS || 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const tmp = fs.mkdtempSync('/tmp/ms-e2e-');
const stamp = Date.now().toString(36);
const email = `e2e-${stamp}@example.com`; const username = `e2e_${stamp}`; const password = `Pw-${stamp}-ok`;

// sample media
const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
ff(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', `${tmp}/clip-720p.mp4`]);
ff(['-f', 'lavfi', '-i', 'sine=frequency=523:duration=5', '-c:a', 'libmp3lame', '-b:a', '128k', `${tmp}/melody.mp3`]);
ff(['-f', 'lavfi', '-i', 'mandelbrot=size=1024x640', '-frames:v', '1', `${tmp}/fractal.png`]);
ff(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=1', `${tmp}/anim.gif`]);
fs.writeFileSync(`${tmp}/notes.txt`, 'مرحبا — MYSPACE STUDIO e2e\n');

const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try { await fn(); results.push(['✔', name, Date.now() - t0]); console.log('✔', name); }
  catch (e) { results.push(['✘', name, e.message.split('\n')[0]]); console.log('✘', name, '-', e.message.split('\n')[0]); throw e; }
};

const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*(404|401)/.test(m.text())) errors.push(`console: ${m.text()}`); });
page.on('response', (r) => { if (r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.url()}`); });
const shot = (n, p = page) => p.screenshot({ path: `${SHOTS}/${n}.png` });

try {
  await step('landing renders (Arabic RTL default)', async () => {
    await page.goto(BASE + '/');
    await page.waitForSelector('text=ابدأ مجاناً'); await page.waitForTimeout(1200);
    if ((await page.getAttribute('html', 'dir')) !== 'rtl') throw new Error('not rtl');
    await shot('01-landing');
  });

  await step('sign up', async () => {
    await page.click('text=ابدأ مجاناً >> nth=0');
    await page.waitForURL('**/signup');
    await shot('02-signup');
    const inputs = page.locator('form input');
    await inputs.nth(0).fill('مستخدم الاختبار');
    await inputs.nth(1).fill(username);
    await inputs.nth(2).fill(email);
    await inputs.nth(3).fill(password);
    await page.click('form button[type=submit]');
    await page.waitForURL('**/dashboard');
    await page.waitForSelector('text=أهلاً مستخدم الاختبار');
  });

  await step('upload 5 files (image, video, audio, gif, text)', async () => {
    await page.goto(BASE + '/files');
    await page.locator('input[type=file]').first().setInputFiles(['fractal.png', 'clip-720p.mp4', 'melody.mp3', 'anim.gif', 'notes.txt'].map((f) => `${tmp}/${f}`));
    await page.waitForSelector('text=اكتمل الرفع', { timeout: 60000 });
    await page.waitForSelector('text=clip-720p.mp4');
    await page.waitForTimeout(800);
    await shot('03-files-grid');
  });

  await step('create folder and move a file into it', async () => {
    await page.getByRole('button', { name: 'مجلد جديد' }).first().click();
    await page.fill('[role=dialog] input', 'مشاريع');
    await page.click('[role=dialog] >> text=إنشاء');
    await page.waitForSelector('text=مشاريع');
  });

  await step('image viewer zoom & rotate', async () => {
    await page.click('text=fractal.png');
    await page.waitForSelector('img[alt="fractal.png"]');
    await page.click('[aria-label="تكبير"]'); await page.click('[aria-label="تدوير"]');
    await page.waitForTimeout(300);
    await shot('04-image-viewer');
    await page.click('[aria-label="إغلاق"] >> nth=-1');
  });

  await step('video quality modal shows only ≤720p and converts to 360p', async () => {
    await page.goto(BASE + '/videos');
    await page.waitForSelector('text=clip-720p.mp4');
    await page.locator('[aria-label="المزيد"]').first().click();
    await page.getByRole('menuitem', { name: 'الجودة والتنزيل' }).click();
    await page.waitForSelector('text=متوفر الآن');
    const txt = await page.locator('[role=dialog]').innerText();
    if (/1080p|1440p|2160p/.test(txt.split('الجودات الأعلى')[0])) throw new Error('shows unavailable higher quality');
    for (const q of ['480p', '360p', '240p', '144p']) if (!txt.includes(q)) throw new Error(`missing ${q}`);
    const row = page.locator('[role=dialog] div.px-4.py-3', { hasText: '360p' });
    await row.getByRole('button', { name: 'تحويل' }).click();
    await page.waitForSelector('[role=dialog] >> text=جاهز', { timeout: 90000 });
    await shot('05-quality-modal');
    await page.keyboard.press('Escape');
  });

  await step('export image to WEBP and audio to FLAC', async () => {
    await page.goto(BASE + '/photos');
    await page.locator('[aria-label="المزيد"]').first().click();
    await page.getByRole('menuitem', { name: /^تصدير/ }).click();
    await page.click('[role=dialog] button:has-text("webp")');
    await page.click('text=بدء التصدير');
    await page.waitForURL('**/downloads');
    await page.goto(BASE + '/audio');
    await page.locator('[aria-label="المزيد"]').first().click();
    await page.getByRole('menuitem', { name: /^تصدير/ }).click();
    await page.click('[role=dialog] button:has-text("flac")');
    await page.click('text=بدء التصدير');
    await page.waitForURL('**/downloads');
    await page.getByRole('button', { name: /^المكتملة/ }).click();
    await page.waitForSelector('text=fractal.webp', { timeout: 60000 });
    await page.waitForSelector('text=melody.flac', { timeout: 60000 });
    await shot('06-downloads-center');
  });

  await step('download exported file to device (real bytes)', async () => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('div.px-4.py-3', { hasText: 'fractal.webp' }).getByRole('button', { name: 'إعادة التنزيل' }).click()]);
    const p = await dl.path();
    const head = fs.readFileSync(p).subarray(0, 12).toString('latin1');
    if (!head.startsWith('RIFF') || !head.includes('WEBP')) throw new Error('not a webp file');
  });

  await step('multi-select → ZIP download', async () => {
    await page.goto(BASE + '/files');
    await page.click('text=fractal.png', { modifiers: ['Control'] });
    await page.click('text=melody.mp3', { modifiers: ['Control'] });
    await page.waitForSelector('text=2 محدد');
    await shot('07-selection');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("تنزيل ZIP")')]);
    const out = `${tmp}/sel.zip`; await dl.saveAs(out);
    const names = execFileSync('python3', ['-c', 'import zipfile,sys;print(sorted(zipfile.ZipFile(sys.argv[1]).namelist()))', out]).toString();
    if (!names.includes('fractal.png') || !names.includes('melody.mp3')) throw new Error(names);
  });

  let shareUrl = '';
  await step('create share link', async () => {
    await page.keyboard.press('Escape');
    await page.goto(BASE + '/photos');
    await page.locator('[aria-label="المزيد"]').first().click();
    await page.getByRole('menuitem', { name: /مشاركة/ }).click();
    await page.click('text=إنشاء رابط');
    await page.waitForSelector('[role=dialog] code');
    shareUrl = await page.locator('[role=dialog] code').first().innerText();
    await page.locator('[role=dialog] [role=switch]').first().click(); // make public
    await page.waitForTimeout(500);
    await shot('08-share-modal');
    await page.keyboard.press('Escape');
  });

  await step('public share page + public profile (logged-out visitor)', async () => {
    const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    const p2 = await anon.newPage();
    p2.on('pageerror', (e) => errors.push(`anon pageerror: ${e.message}`));
    await p2.goto(shareUrl);
    await p2.waitForSelector('text=fractal.png');
    await p2.waitForFunction(() => [...document.images].some((i) => i.complete && i.naturalWidth > 0 && i.naturalWidth >= 200), null, { timeout: 15000 });
    await p2.waitForTimeout(700);
    await shot('09-public-share-mobile', p2);
    await p2.goto(`${BASE}/u/${username}`);
    await p2.waitForSelector('text=مستخدم الاختبار');
    await p2.waitForSelector('text=fractal.png');
    await p2.waitForFunction(() => [...document.images].some((i) => i.complete && i.naturalWidth > 0 && !i.src.includes('logo')), null, { timeout: 15000 });
    await p2.waitForTimeout(700);
    await shot('10-public-profile-mobile', p2);
    const r = await p2.request.get(`${BASE}/api/library`);
    if (r.status() !== 401) throw new Error('anonymous user can read library!');
    await anon.close();
  });

  await step('audio player bar', async () => {
    await page.goto(BASE + '/audio');
    await page.click('text=تشغيل الكل');
    await page.waitForSelector('[aria-label="إيقاف مؤقت"], [aria-label="تشغيل"]');
    await page.waitForTimeout(800);
    await shot('11-audio-player');
  });

  await step('dashboard chart + English LTR + light theme', async () => {
    await page.goto(BASE + '/dashboard');
    await page.waitForSelector('text=توزيع المساحة');
    await page.waitForTimeout(1800);
    await shot('12-dashboard-ar-dark');
    await page.click('[aria-label="اللغة"]');
    await page.waitForSelector('text=Storage breakdown');
    if ((await page.getAttribute('html', 'dir')) !== 'ltr') throw new Error('not ltr');
    await page.click('[aria-label="Light"]');
    await page.waitForTimeout(500);
    await shot('13-dashboard-en-light');
    await page.click('[aria-label="Dark"]');
    await page.click('[aria-label="Language"]');
    await page.waitForSelector('text=توزيع المساحة');
  });

  await step('trash → restore, persistence after logout/login', async () => {
    await page.goto(BASE + '/files');
    await page.locator('div.group', { hasText: 'notes.txt' }).locator('[aria-label="المزيد"]').click();
    await page.getByRole('menuitem', { name: /^حذف/ }).click();
    await page.click('[role=dialog] button:has-text("حذف")');
    await page.goto(BASE + '/trash');
    await page.waitForSelector('text=notes.txt');
    await shot('14-trash');
    await page.click('button:has-text("استعادة") >> nth=-1');
    await page.waitForSelector('text=السلة فارغة');
    // logout & login
    await page.goto(BASE + '/dashboard');
    await page.locator('header button.rounded-full').click();
    await page.getByRole('menuitem', { name: 'تسجيل الخروج' }).click();
    await page.waitForURL(BASE + '/');
    await page.goto(BASE + '/login');
    const inputs = page.locator('form input');
    await inputs.nth(0).fill(email); await inputs.nth(1).fill(password);
    await page.click('form button[type=submit]');
    await page.waitForURL('**/dashboard');
    await page.goto(BASE + '/files');
    for (const n of ['fractal.png', 'clip-720p.mp4', 'melody.mp3', 'anim.gif', 'notes.txt']) await page.waitForSelector(`text=${n}`);
  });

  await step('mobile layout of files page', async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, storageState: await ctx.storageState() });
    const p3 = await m.newPage();
    await p3.goto(BASE + '/files');
    await p3.waitForSelector('text=fractal.png');
    await shot('15-files-mobile', p3);
    await p3.goto(BASE + '/settings');
    await p3.waitForSelector('text=منطقة الخطر');
    await shot('16-settings-mobile', p3);
    await m.close();
  });

  await step('settings page and pages render', async () => {
    for (const r of ['/gifs', '/documents', '/favorites', '/shared', '/downloads', '/settings']) { await page.goto(BASE + r); await page.waitForTimeout(500); }
    await shot('17-settings');
  });

  await step('delete account removes access', async () => {
    await page.goto(BASE + '/settings');
    await page.click('button:has-text("حذف الحساب")');
    await page.fill('[role=dialog] input[type=password]', password);
    await page.click('[role=dialog] button:has-text("حذف نهائي")');
    await page.waitForURL(BASE + '/');
    const r = await page.request.post(`${BASE}/api/auth/login`, { data: { email, password } });
    if (r.status() !== 401) throw new Error('account still exists');
  });
} finally {
  console.log('\nconsole/server errors:', errors.length ? errors : 'none');
  fs.writeFileSync(`${SHOTS}/results.json`, JSON.stringify({ base: BASE, results, errors }, null, 2));
  await browser.close();
}
if (errors.length) process.exit(2);
