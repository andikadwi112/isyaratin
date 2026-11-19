import { chromium } from 'playwright';
const BASE = 'https://rwsys.my.id';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
async function mk(name, role, fakeSR = false, vp = { width: 1280, height: 800 }) {
  const ctx = await b.newContext({ viewport: vp, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r, fake]) => {
    localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r }));
    localStorage.setItem('isy.tips.dengar', '1'); localStorage.setItem('isy.tips.tuli', '1');
    if (!fake) return;
    window.__sr = null;
    class FakeSR { start() { window.__sr = this; setTimeout(() => this.onstart?.(), 30); } stop() {} abort() {} }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
    window.__say = (txt, fin) => window.__sr?.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: txt }], { isFinal: fin })] });
  }, [name, role, fakeSR]);
  return { ctx, page: await ctx.newPage() };
}
async function room() { const { ctx, page } = await mk('x', 'dengar'); await page.goto(BASE); await page.getByRole('button', { name: /Buat ruang baru/ }).click(); await page.waitForURL(/\/r\//); const u = page.url().split('?')[0]; await ctx.close(); return u; }
const enter = async (p, url) => { await p.goto(url); await p.getByRole('button', { name: /Masuk ke ruang/ }).click(); };
const conn = (p) => p.getByText('Terhubung').first().waitFor({ timeout: 30000 });

// 1) tutup tab → lawan cepat tahu
{
  const url = await room(); const A = await mk('Rani', 'dengar'), B = await mk('Frant', 'dengar');
  await enter(A.page, url); await enter(B.page, url); await Promise.all([conn(A.page), conn(B.page)]);
  const t0 = Date.now(); await B.page.close({ runBeforeUnload: true });
  await A.page.getByText('Menunggu lawan bicara').first().waitFor({ timeout: 20000 });
  console.log('[1] tutup tab → lawan melihat "Menunggu" dalam', Date.now() - t0, 'ms');
  await A.ctx.close(); await B.ctx.close();
}
// 2) kamera dicabut di tengah panggilan
{
  const url = await room(); const A = await mk('Rani', 'dengar'), B = await mk('Frant', 'dengar');
  await enter(A.page, url); await enter(B.page, url); await Promise.all([conn(A.page), conn(B.page)]);
  await B.page.waitForTimeout(1500);
  await B.page.evaluate(() => (document.querySelector('.local video').srcObject).getVideoTracks()[0].stop());
  await B.page.waitForTimeout(1500);
  console.log('[2] B banner:', await B.page.locator('.media-issue').innerText().then((t) => t.split('\n')[0]).catch(() => '(tidak ada)'));
  await A.page.waitForTimeout(6000);
  console.log('[2] A melihat:', await A.page.locator('.waiting.no-video p').first().innerText().catch(() => '(video masih dianggap tampil)'));
  await A.ctx.close(); await B.ctx.close();
}
// 3) teks sementara peserta yang pergi dibersihkan + 4) final saat TTS membaca tetap terkirim
{
  const url = await room(); const A = await mk('Rani', 'tuli'), B = await mk('Frant', 'dengar', true);
  await enter(A.page, url); await enter(B.page, url); await Promise.all([conn(A.page), conn(B.page)]);
  await B.page.waitForTimeout(2500);
  // A (tuli) mengetik → B membacakan (TTS); saat itu B mengucapkan kalimat final
  await A.page.getByPlaceholder('Ketik pesan…').fill('halo apa kabar kamu hari ini'); await A.page.keyboard.press('Enter');
  await B.page.waitForTimeout(400);
  await B.page.evaluate(() => { window.__say('saya mau tanya', false); });
  await B.page.waitForTimeout(300);
  await B.page.evaluate(() => { window.__say('saya mau tanya soal obat', true); });
  const fin = await A.page.locator('.line.peer:not(.interim)').filter({ hasText: 'saya mau tanya soal obat' }).first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  console.log('[4] kalimat final saat TTS membaca sampai ke lawan:', fin);
  await B.page.evaluate(() => window.__say('ini teks sementara', false));
  await A.page.getByText('ini teks sementara').first().waitFor({ timeout: 8000 });
  await B.page.close({ runBeforeUnload: true });
  await A.page.waitForTimeout(3000);
  console.log('[3] teks sementara setelah lawan pergi:', await A.page.getByText('ini teks sementara').count() === 0 ? 'bersih' : 'MASIH ADA');
  await A.ctx.close(); await B.ctx.close();
}
// 5) beranda: tempel tautan penuh & 404
{
  const { ctx, page } = await mk('x', 'dengar');
  await page.goto(BASE);
  await page.getByPlaceholder('mis. abc-def-ghi').fill('https://rwsys.my.id/r/abc-def-ghi?peran=isyarat'); await page.getByRole('button', { name: 'Gabung' }).click();
  await page.waitForTimeout(800); console.log('[5] tempel tautan →', new URL(page.url()).pathname + new URL(page.url()).search);
  await page.goto(BASE); await page.getByPlaceholder('mis. abc-def-ghi').fill('ABC DEF GHI'); await page.getByRole('button', { name: 'Gabung' }).click();
  await page.waitForTimeout(800); console.log('[5] "ABC DEF GHI" →', new URL(page.url()).pathname);
  await page.goto(BASE); await page.getByPlaceholder('mis. abc-def-ghi').fill('zz'); await page.getByRole('button', { name: 'Gabung' }).click();
  console.log('[5] kode salah →', (await page.locator('.error').first().innerText()).slice(0, 40));
  await page.goto(BASE + '/xyz'); console.log('[5] /xyz →', await page.locator('h1').first().innerText());
  await page.goto(BASE + '/r/bad'); console.log('[5] /r/bad →', await page.locator('h1').first().innerText());
  await ctx.close();
}
// 6) admin di HP & Escape menutup dialog
{
  const { ctx, page } = await mk('x', 'dengar', false, { width: 360, height: 700 });
  await page.goto(BASE + '/masuk?ke=/admin');
  await page.getByLabel('Nama pengguna').fill('admin'); await page.getByLabel('Kata sandi').fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Masuk' }).click(); await page.waitForURL(/\/admin/);
  for (const tab of ['Akun tim', 'Kamus']) {
    await page.getByRole('tab', { name: tab }).click(); await page.waitForTimeout(1200);
    console.log(`[6] admin ${tab} lebar dokumen:`, await page.evaluate(() => document.documentElement.scrollWidth), '(layar 360)');
  }
  await page.getByRole('button', { name: 'a', exact: true }).first().click(); await page.waitForTimeout(1500);
  const focusIn = await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  console.log('[6] dialog: fokus masuk', focusIn, '| tertutup oleh Escape', await page.locator('[role=dialog]').count() === 0);
  await page.getByRole('button', { name: /Keluar/ }).click().catch(() => {});
  await ctx.close();
}
await b.close();
