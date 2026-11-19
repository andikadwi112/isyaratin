// Uji end-to-end: 2 browser (Tuli & Dengar) masuk ruang yang sama, cek koneksi WebRTC & teks.
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'https://rwsys.my.id';
const relay = process.argv.includes('--relay');
const out = process.env.OUT || '/tmp/shots';
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
async function user(name, role, viewport) {
  const ctx = await browser.newContext({ viewport, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r]) => localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r })), [name, role]);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  return page;
}
const home = await user('Tamu', 'dengar', { width: 1366, height: 820 });
await home.goto(BASE + '/');
await home.screenshot({ path: `${out}/1-home.png` });
await home.getByRole('button', { name: /Buat ruang baru/ }).click();
await home.waitForURL(/\/r\//);
const roomUrl = home.url() + (relay ? '?relay=1' : '');
await home.close();

const tuli = await user('Rani', 'tuli', { width: 1366, height: 820 });
const dengar = await user('Budi', 'dengar', { width: 390, height: 844 });
await tuli.goto(roomUrl); await tuli.getByRole('button', { name: /Masuk ke ruang/ }).click();
await tuli.waitForTimeout(1500);
await tuli.screenshot({ path: `${out}/2-waiting.png` });
await dengar.goto(roomUrl); await dengar.getByRole('button', { name: /Masuk ke ruang/ }).click();
const t0 = Date.now();
await Promise.all([tuli.getByText('Terhubung').first().waitFor({ timeout: 20000 }), dengar.getByText('Terhubung').first().waitFor({ timeout: 20000 })]);
console.log('connected in', Date.now() - t0, 'ms');
await dengar.getByPlaceholder('Ketik pesan…').fill('halo apa kabar');
await dengar.keyboard.press('Enter');
await tuli.getByText('halo apa kabar').first().waitFor({ timeout: 5000 });
await tuli.getByRole('button', { name: 'Terima kasih' }).click();
await dengar.getByText('Terima kasih').first().waitFor({ timeout: 5000 });
await tuli.waitForTimeout(4500);
console.log('tuli path:', await tuli.locator('.pill.subtle').first().innerText());
console.log('dengar path:', await dengar.locator('.pill.subtle').first().innerText());
const vids = await tuli.evaluate(() => [...document.querySelectorAll('video')].map((v) => `${v.className}:${v.videoWidth}x${v.videoHeight}`));
console.log('tuli videos', vids);
await tuli.screenshot({ path: `${out}/3-call-tuli.png` });
await dengar.screenshot({ path: `${out}/4-call-dengar-mobile.png` });
await dengar.screenshot({ path: `${out}/5-call-dengar-mobile-full.png`, fullPage: true });
const p3 = await user('x', 'dengar', { width: 1366, height: 820 });
await p3.goto(BASE + '/kamus'); await p3.waitForTimeout(1500); await p3.screenshot({ path: `${out}/6-kamus.png` });
await p3.goto(BASE + '/rekam'); await p3.waitForTimeout(1000); await p3.screenshot({ path: `${out}/7-rekam-pin.png` });
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
