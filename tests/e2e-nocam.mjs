// Peserta B: kamera "sedang dipakai aplikasi lain" (NotReadableError), mic jalan. A harus tetap melihat keterangan jelas.
import { chromium } from 'playwright';
const BASE = 'https://rwsys.my.id';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
async function user(name, role, breakCam) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r, brk]) => {
    localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r }));
    if (brk) {
      const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (c) => (c && c.video ? Promise.reject(new DOMException('busy', 'NotReadableError')) : orig(c));
    }
  }, [name, role, breakCam]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  return p;
}
const home = await user('x', 'dengar', false);
await home.goto(BASE); await home.getByRole('button', { name: /Buat ruang baru/ }).click(); await home.waitForURL(/\/r\//);
const url = home.url(); await home.close();
const A = await user('Rani', 'tuli', false), B = await user('Abdhon', 'dengar', true);
await A.goto(url); await A.getByRole('button', { name: /Masuk ke ruang/ }).click();
await B.goto(url); await B.getByRole('button', { name: /Masuk ke ruang/ }).click();
await A.getByText('Terhubung').first().waitFor({ timeout: 25000 });
await A.waitForTimeout(4000);
console.log('A melihat:', (await A.locator('.waiting').first().innerText()).replace(/\n+/g, ' | '));
console.log('B banner :', (await B.locator('.media-issue').innerText().catch(() => '-')).replace(/\n+/g, ' | '));
console.log('B melihat video A:', await B.evaluate(() => { const v = document.querySelector('video.remote'); return v ? `${v.videoWidth}x${v.videoHeight}` : '-'; }));
await A.screenshot({ path: '/tmp/nocam-A.png' });
await b.close();
