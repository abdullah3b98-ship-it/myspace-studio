/**
 * Phase B end-to-end check (system Chrome via Playwright).
 *   BASE=http://localhost:3100 SHOTS=shots-v2 node v2.e2e.mjs
 * Fresh account → uploads → tags/chips → hover previews → lock + PIN (423) → custom quality →
 * ideas → slides (on-click looping video, presenter, PPTX/PDF/MP4) → docs (DOCX/PDF/save) →
 * image studio save → video editor render → light/EN + mobile screenshots → delete account.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE || 'http://localhost:3100';
const SHOTS = path.resolve(process.env.SHOTS || 'shots-v2');
fs.mkdirSync(SHOTS, { recursive: true });
const tmp = fs.mkdtempSync('/tmp/ms-v2-');
const stamp = Date.now().toString(36);
const email = `e2e-v2-${stamp}@example.com`; const username = `v2_${stamp}`; const password = `Pw-${stamp}-ok`;
const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
ff(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', `${tmp}/clip-720p.mp4`]);
ff(['-f', 'lavfi', '-i', 'mandelbrot=size=1024x640', '-frames:v', '1', `${tmp}/fractal.png`]);
ff(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=1', `${tmp}/anim.gif`]);
ff(['-f', 'lavfi', '-i', 'sine=frequency=523:duration=3', '-c:a', 'libmp3lame', '-b:a', '128k', `${tmp}/melody.mp3`]);

const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try { await fn(); results.push(['✔', name, Date.now() - t0]); console.log('✔', name, `${((Date.now() - t0) / 1000).toFixed(1)}s`); }
  catch (e) { results.push(['✘', name, e.message.split('\n')[0]]); console.log('✘', name, '-', e.message.split('\n')[0]); await shot(`fail-${name.replace(/\W+/g, '-').slice(0, 40)}`).catch(() => {}); throw e; }
};
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*(404|401|423|403)/.test(m.text())) errors.push(`console: ${m.text()}`); });
page.on('response', (r) => { if (r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.url()}`); });
const shot = (n, p = page) => p.screenshot({ path: `${SHOTS}/${n}.png` });
const card = (name) => page.locator('div.group.relative', { hasText: name }).first();
const lib = async () => (await page.request.get(`${BASE}/api/library`)).json();
const fileByName = async (n) => (await lib()).files.find((f) => f.name === n);
const waitJob = async (pred, ms = 240000) => {
  const t0 = Date.now();
  for (;;) {
    const jr = await page.request.get(`${BASE}/api/jobs`).catch(() => null);
    const body = jr && jr.ok() ? await jr.json().catch(() => null) : null;
    if (!body) { if (Date.now() - t0 > ms) throw new Error('job poll: server unavailable'); await page.waitForTimeout(3000); continue; }
    const j = body.jobs.find(pred);
    if (j?.status === 'completed') return j;
    if (j?.status === 'failed') throw new Error(`job failed: ${j.error_message}`);
    if (Date.now() - t0 > ms) throw new Error(`job timeout (${j?.status} ${j?.progress}%)`);
    await page.waitForTimeout(1500);
  }
};
const download = async (trigger) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), trigger()]); const p = `${tmp}/${d.suggestedFilename()}`; await d.saveAs(p); return { name: d.suggestedFilename(), buf: fs.readFileSync(p) }; };
const exportVia = async (fmtId, save) => {
  await page.click(`[data-testid=export-dialog] [data-format="${fmtId}"]`);
  const toggle = page.locator('[data-testid=export-dialog] [role=switch]');
  if (await toggle.count()) { const on = (await toggle.getAttribute('aria-checked')) === 'true'; if (on !== save) await toggle.click(); }
};
const facts = {};

try {
  await step('sign up', async () => {
    await page.goto(BASE + '/signup');
    const inputs = page.locator('form input');
    await inputs.nth(0).fill('مختبر الاستديو'); await inputs.nth(1).fill(username); await inputs.nth(2).fill(email); await inputs.nth(3).fill(password);
    await page.click('form button[type=submit]');
    await page.waitForURL('**/dashboard');
    facts.storage = (await lib()).storage;
  });

  await step('upload video, image, gif, audio', async () => {
    await page.goto(BASE + '/files');
    await page.locator('input[type=file]').first().setInputFiles(['clip-720p.mp4', 'fractal.png', 'anim.gif', 'melody.mp3'].map((f) => `${tmp}/${f}`));
    await page.waitForSelector('text=اكتمل الرفع', { timeout: 90000 });
    await page.waitForSelector('text=clip-720p.mp4');
    await page.locator('div.fixed.z-40 [aria-label="إغلاق"]').click();
  });

  await step('tags: card tag button, chips filter, bulk Tags button', async () => {
    await card('fractal.png').hover();
    await card('fractal.png').getByRole('button', { name: 'الوسوم' }).click();
    await page.fill('[role=dialog] input', 'تصميم');
    await page.click('[role=dialog] button[type=submit]');
    await page.waitForSelector('[role=dialog] >> text=تصميم');
    await page.click('[role=dialog] >> text=تم');
    await page.waitForSelector('[data-testid=tag-chips] >> text=#تصميم');
    // bulk: select two files → prominent Tags button
    await card('anim.gif').hover(); await card('anim.gif').getByRole('button', { name: 'تحديد' }).click();
    await card('melody.mp3').hover(); await card('melody.mp3').getByRole('button', { name: 'تحديد' }).click();
    await page.getByRole('button', { name: 'الوسوم', exact: true }).first().click();
    await page.click('[role=dialog] >> text=تصميم');
    await page.waitForTimeout(600);
    await page.click('[role=dialog] >> text=تم');
    await page.keyboard.press('Escape');
    await page.locator('[aria-label="إلغاء التحديد"]').first().click().catch(() => {});
    await page.click('[data-testid=tag-chips] >> text=#تصميم');
    await page.waitForTimeout(400);
    const shown = await page.locator('div.group.relative').count();
    if (shown !== 3) throw new Error(`tag filter shows ${shown} cards, expected 3`);
    await shot('01-tags-chips');
    await page.click('[data-testid=tag-chips] >> text=كل الوسوم');
  });

  await step('hover previews: inline muted video + image popover', async () => {
    await page.mouse.move(5, 5);
    const vthumb = card('clip-720p.mp4').locator('[data-hover-preview=video]');
    const b = await vthumb.boundingBox();
    await page.mouse.move(b.x + b.width * 0.3, b.y + b.height / 2);
    await page.waitForSelector('[data-testid=hover-video]', { timeout: 5000 });
    await page.waitForFunction(() => { const v = document.querySelector('[data-testid=hover-video]'); return v && v.readyState >= 2 && v.muted; }, null, { timeout: 15000 });
    await page.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2, { steps: 5 });
    await page.waitForTimeout(500);
    await shot('02-hover-video-scrub');
    await page.mouse.move(5, 5);
    const ithumb = card('fractal.png').locator('[data-hover-preview=image]');
    const bi = await ithumb.boundingBox();
    await page.mouse.move(bi.x + bi.width / 2, bi.y + bi.height / 2);
    await page.waitForSelector('[data-testid=hover-image]', { timeout: 5000 });
    await page.waitForTimeout(600);
    await shot('03-hover-image-popover');
    await page.mouse.move(5, 5);
  });

  await step('lock with PIN → 423, PIN prompt, unlock', async () => {
    await card('fractal.png').locator('[aria-label="المزيد"]').click();
    await page.getByRole('menuitem', { name: 'قفل', exact: true }).click();
    await page.click('[role=dialog] >> text=حماية برمز PIN');
    await page.locator('[role=dialog] input[type=password]').nth(0).fill('2468');
    await page.locator('[role=dialog] input[type=password]').nth(1).fill('2468');
    await shot('04-lock-dialog');
    await page.click('[role=dialog] button:has-text("قفل الآن")');
    await page.waitForSelector('[data-testid=lock-badge]');
    const f = await fileByName('fractal.png');
    if (!f.has_pin || !f.pin_required) throw new Error('lock fields missing');
    const r = await page.request.get(`${BASE}/api/files/${f.id}/content`);
    if (r.status() !== 423) throw new Error(`content without PIN returned ${r.status()}`);
    const rn = await page.request.patch(`${BASE}/api/files/${f.id}`, { data: { name: 'x.png' } });
    if (rn.status() !== 423) throw new Error(`rename of locked file returned ${rn.status()}`);
    facts.lock = { contentWithoutPin: r.status(), renameLocked: rn.status() };
    await shot('05-locked-badge');
    // open → PIN prompt (wrong, then right)
    await card('fractal.png').locator('[data-hover-preview], .aspect-\\[4\\/3\\]').first().click();
    await page.fill('[role=dialog] input[type=password]', '1111');
    await page.click('[role=dialog] button:has-text("فتح")');
    await page.waitForSelector('text=رمز PIN غير صحيح');
    await page.fill('[role=dialog] input[type=password]', '2468');
    await shot('06-pin-prompt');
    await page.click('[role=dialog] button:has-text("فتح")');
    await page.waitForSelector('img[alt="fractal.png"]', { timeout: 10000 });
    const r2 = await page.request.get(`${BASE}/api/files/${f.id}/content`);
    if (r2.status() !== 200) throw new Error(`content after PIN returned ${r2.status()}`);
    await page.click('[aria-label="إغلاق"] >> nth=-1');
    // remove lock
    await card('fractal.png').locator('[aria-label="المزيد"]').click();
    await page.getByRole('menuitem', { name: 'إلغاء القفل' }).click();
    await page.fill('[role=dialog] input[type=password]', '2468');
    await page.click('[role=dialog] button:has-text("فتح")');
    await page.waitForSelector('text=تم إلغاء القفل');
    const f2 = await fileByName('fractal.png');
    if (f2.is_locked || f2.has_pin) throw new Error('still locked');
  });

  await step('custom quality: 640x360 CRF + saved', async () => {
    await card('clip-720p.mp4').locator('[aria-label="المزيد"]').click();
    await page.getByRole('menuitem', { name: 'الجودة والتنزيل' }).click();
    await page.click('[role=dialog] >> text=جودة مخصصة');
    await page.click('[data-testid=custom-quality] button:has-text("640×360")');
    await page.click('[data-testid=custom-quality] >> text=حفظ في ملفاتي');
    await page.click('[data-testid=custom-quality] button:has-text("ابدأ التحويل")');
    const j = await waitJob((x) => x.job_type === 'video_custom');
    if (!j.saved_file_id) throw new Error('custom export not saved');
    await page.waitForSelector('[data-testid=custom-quality] >> text=محفوظ في ملفاتي', { timeout: 15000 });
    await shot('07-custom-quality');
    await page.keyboard.press('Escape');
    facts.customQuality = { name: j.output_name, size: j.output_size_bytes };
  });

  await step('video loop toggle in viewer', async () => {
    await card('clip-720p.mp4').locator('.aspect-\\[4\\/3\\]').click();
    await page.waitForSelector('[data-testid=loop-control]');
    await page.click('[data-testid=loop-control] button[aria-pressed]');
    await page.waitForFunction(() => document.querySelector('video')?.loop === true);
    await shot('08-viewer-loop-toggle');
    await page.click('[data-testid=loop-control] button[aria-pressed]');
    await page.click('[aria-label="إغلاق"] >> nth=-1');
  });

  await step('ideas: create, checklist, tag, convert to slides', async () => {
    await page.goto(BASE + '/ideas');
    await page.getByRole('button', { name: 'فكرة جديدة' }).first().click();
    await page.locator('[role=dialog] input').first().fill('فكرة عرض الإطلاق');
    await page.locator('[role=dialog] textarea').fill('- مقدمة قصيرة\n- عرض الفيديو\n- الخلاصة');
    await page.fill('[role=dialog] input[placeholder="أضف عنصراً…"]', 'تجهيز الفيديو');
    await page.keyboard.press('Enter');
    await page.fill('[role=dialog] input[placeholder="اكتب وسماً واضغط Enter"]', 'إطلاق');
    await page.keyboard.press('Enter');
    await page.click('[role=dialog] [aria-label="بنفسجي"]');
    await page.click('[role=dialog] button:has-text("حفظ")');
    await page.waitForSelector('[data-testid=idea-card] >> text=فكرة عرض الإطلاق');
    await shot('09-ideas');
    await page.locator('[data-testid=idea-card] [aria-label="المزيد"]').click();
    await page.getByRole('menuitem', { name: 'تحويل إلى عرض' }).click();
    await page.waitForURL('**/studio/slides/*');
    await page.waitForSelector('[data-testid=slide-stage]');
  });

  let slidesId;
  await step('slides: add on-click looping video, presenter starts on click and loops', async () => {
    slidesId = page.url().split('/').pop();
    await page.click('[data-testid=add-video]');
    await page.click('[data-testid=media-picker] button:has-text("clip-720p.mp4")');
    await page.click('[role=dialog] button:has-text("إضافة")');
    await page.waitForSelector('[data-testid=playback-settings]');
    await page.selectOption('[data-testid=trigger-select]', 'on_click');
    await page.selectOption('[data-testid=repeat-select]', 'infinite');
    await page.waitForSelector('[data-testid=save-state][data-state=saved]', { timeout: 15000 });
    await page.waitForTimeout(400);
    await shot('10-slides-editor');
    // go to the slide with the video and present
    await page.click('[data-testid=present-btn]');
    await page.waitForSelector('[data-testid=presenter]');
    await page.waitForTimeout(800);
    const before = await page.getAttribute('[data-testid=presenter] video[data-media-id]', 'data-started');
    if (before !== '0') throw new Error('on-click video started before click');
    await page.mouse.click(700, 300);
    await page.waitForFunction(() => document.querySelector('[data-testid=presenter] video')?.dataset.started === '1');
    await page.waitForTimeout(4500); // clip is 3 s → must have looped
    const st = await page.evaluate(() => { const v = document.querySelector('[data-testid=presenter] video'); return { paused: v.paused, t: v.currentTime }; });
    if (st.paused) throw new Error('video stopped instead of looping');
    await page.mouse.move(700, 850);
    await page.waitForTimeout(300);
    await shot('11-presenter-onclick-loop');
    facts.presenterLoop = st;
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid=presenter]', { state: 'detached' });
  });

  await step('slides exports: PPTX + PDF download, MP4 saved to My Files', async () => {
    await page.getByRole('button', { name: 'تصدير' }).click();
    await exportVia('pptx', false);
    const pptx = await download(() => page.click('[data-testid=export-dialog] ~ div button:has-text("تنزيل"), [role=dialog] button:has-text("تنزيل")'));
    if (pptx.buf.subarray(0, 2).toString() !== 'PK' || pptx.buf.length < 5000) throw new Error('bad pptx');
    await page.getByRole('button', { name: 'تصدير' }).click();
    await exportVia('pdf', false);
    const pdf = await download(() => page.click('[role=dialog] button:has-text("تنزيل")'));
    if (pdf.buf.subarray(0, 4).toString() !== '%PDF') throw new Error('bad pdf');
    await page.getByRole('button', { name: 'تصدير' }).click();
    await exportVia('mp4', true);
    await shot('12-slides-export-dialog');
    await page.click('[role=dialog] button:has-text("حفظ في ملفاتي")');
    await page.waitForSelector('text=بدأ إنشاء الفيديو', { timeout: 60000 });
    const j = await waitJob((x) => x.job_type === 'slides_video', 300000);
    if (!j.saved_file_id) throw new Error('mp4 not saved');
    facts.slides = { pptx: pptx.buf.length, pdf: pdf.buf.length, mp4: j.output_size_bytes };
    await page.goto(BASE + '/downloads');
    await page.waitForTimeout(800);
    await shot('13-downloads-saved-jobs');
  });

  await step('docs: template, type, insert image, DOCX + PDF + save', async () => {
    await page.goto(BASE + '/studio/docs');
    await page.getByRole('button', { name: 'جديد' }).first().click();
    await page.click('[data-testid=templates] button:has-text("تقرير")');
    await page.waitForSelector('[data-testid=doc-editor]');
    await page.click('[data-testid=doc-editor] h1');
    await page.keyboard.press('End');
    await page.keyboard.type(' — تقرير الإطلاق');
    await page.click('[aria-label="صورة"]');
    await page.click('[data-testid=media-picker] button:has-text("fractal.png")');
    await page.click('[role=dialog] button:has-text("إضافة")');
    await page.waitForSelector('[data-testid=doc-editor] img[data-file-id]');
    await page.waitForSelector('[data-testid=save-state][data-state=saved]', { timeout: 15000 });
    await shot('14-docs-editor');
    await page.getByRole('button', { name: 'تصدير' }).click();
    await exportVia('docx', false);
    const docx = await download(() => page.click('[role=dialog] button:has-text("تنزيل")'));
    if (docx.buf.subarray(0, 2).toString() !== 'PK' || docx.buf.length < 20000) throw new Error(`bad docx (${docx.buf.length})`);
    await page.getByRole('button', { name: 'تصدير' }).click();
    await exportVia('pdf', false);
    const pdf = await download(() => page.click('[role=dialog] button:has-text("تنزيل")'));
    if (pdf.buf.subarray(0, 4).toString() !== '%PDF') throw new Error('bad pdf');
    await page.getByRole('button', { name: 'تصدير' }).click();
    await exportVia('docx', true);
    await page.click('[role=dialog] button:has-text("حفظ في ملفاتي")');
    await page.waitForSelector('text=تم الحفظ في ملفاتي');
    const saved = (await lib()).files.find((f) => f.name.endsWith('.docx'));
    if (!saved) throw new Error('docx not in My Files');
    facts.docs = { docx: docx.buf.length, pdf: pdf.buf.length, saved: saved.name };
  });

  await step('image studio: edit photo, filter, text, save to My Files', async () => {
    await page.goto(BASE + '/studio/image');
    await page.click('[data-testid=img-open]');
    await page.click('[data-testid=media-picker] button:has-text("fractal.png")');
    await page.waitForSelector('[data-testid=img-stage] canvas');
    await page.click('button:has-text("أبيض وأسود")');
    await page.click('[data-testid=img-add-text]');
    await page.fill('[data-testid=img-text-input]', 'مرحباً بالاستديو');
    await page.waitForTimeout(500);
    await shot('15-image-studio');
    await page.click('button:has-text("تصدير") >> nth=-1');
    const before = (await lib()).files.length;
    await page.click('[data-testid=img-save]');
    await page.waitForSelector('text=تم الحفظ في ملفاتي');
    const after = await lib();
    const nf = after.files.find((f) => f.name.startsWith('fractal-edited'));
    if (after.files.length !== before + 1 || !nf) throw new Error('edited image not saved');
    facts.image = { name: nf.name, w: nf.width, h: nf.height };
  });

  await step('video editor: trim, text, render (saved)', async () => {
    await page.goto(BASE + '/studio/video');
    await page.click('[data-testid=vid-open]');
    await page.click('[data-testid=media-picker] button:has-text("clip-720p.mp4")');
    await page.waitForSelector('[data-testid=vid-preview] video');
    await page.click('[title="النصوص"]');
    await page.click('[data-testid=vid-add-text]');
    await page.fill('[data-testid=vid-text]', 'MYSPACE ✦ استديو');
    await page.click('[title="الإخراج"]');
    await page.fill('[data-testid=vid-repeat] input', '2');
    await page.waitForTimeout(500);
    await shot('16-video-editor');
    await page.click('[data-testid=vid-render]');
    const j = await waitJob((x) => x.job_type === 'video_edit', 300000);
    if (!j.saved_file_id) throw new Error('edit not saved');
    await page.waitForSelector('[data-testid=vid-jobs] >> text=محفوظ في ملفاتي', { timeout: 20000 });
    await shot('17-video-render-done');
    facts.videoEdit = { name: j.output_name, size: j.output_size_bytes };
  });

  await step('studio hub in English + light theme, mobile files', async () => {
    await page.goto(BASE + '/studio');
    await page.click('header [aria-label="اللغة"]');
    await page.click('header [aria-label="Light"]');
    await page.waitForSelector('text=Image designer & editor');
    await shot('18-studio-hub-en-light');
    await page.goto(BASE + `/studio/slides/${slidesId}`);
    await page.waitForSelector('[data-testid=slide-stage]');
    await page.waitForTimeout(600);
    await shot('19-slides-en-light');
    await page.click('header [aria-label="Language"]');
    await page.click('header [aria-label="داكن"]', { timeout: 4000 }).catch(() => {}); // already dark if the saved profile reloaded it
    await page.waitForTimeout(500);
    const m = await browser.newPage({ viewport: { width: 390, height: 844 }, storageState: await ctx.storageState() });
    await m.goto(BASE + '/files'); await m.waitForSelector('text=clip-720p.mp4'); await m.waitForTimeout(500);
    await shot('20-mobile-files', m);
    await m.goto(BASE + '/ideas'); await m.waitForTimeout(800);
    await shot('21-mobile-ideas', m);
    await m.close();
  });

  await step('delete test account', async () => {
    await page.goto(BASE + '/settings');
    await page.click('button:has-text("حذف الحساب")');
    await page.fill('[role=dialog] input[type=password]', password);
    await page.click('[role=dialog] button:has-text("حذف نهائي")');
    await page.waitForURL(BASE + '/');
    const r = await page.request.post(`${BASE}/api/auth/login`, { data: { email, password } });
    if (r.status() !== 401) throw new Error('account still exists');
  });
} finally {
  console.log('\nfacts:', JSON.stringify(facts));
  console.log('console/server errors:', errors.length ? errors : 'none');
  fs.writeFileSync(`${SHOTS}/results.json`, JSON.stringify({ base: BASE, results, facts, errors }, null, 2));
  await browser.close();
}
if (errors.length) process.exit(2);
