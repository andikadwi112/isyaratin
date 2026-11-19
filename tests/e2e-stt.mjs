// Tiru bug: pengenal suara menolak 2x di awal (izin mic belum selesai), lalu berfungsi.
// Harapan: ucapan tetap sampai ke lawan bicara TANPA mematikan/menyalakan mic.
import { chromium } from 'playwright';
const BASE = 'https://rwsys.my.id';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const mk = async (name, role, fakeSR) => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r, fake]) => {
    localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r }));
    if (!fake) return;
    let calls = 0;
    window.__srLog = [];
    class FakeSR {
      start() {
        const k = ++calls;
        window.__srLog.push('start#' + k);
        if (k <= 2) { setTimeout(() => { this.onerror?.({ error: 'not-allowed' }); this.onend?.(); }, 50); return; }
        setTimeout(() => {
          this.onstart?.();
          setTimeout(() => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'halo apa kabar' }], { isFinal: true })] }), 800);
        }, 50);
      }
      stop() {} abort() {}
    }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
  }, [name, role, fakeSR]);
  return ctx.newPage();
};
const t = await mk('x', 'dengar', false); await t.goto(BASE); await t.getByRole('button', { name: /Buat ruang baru/ }).click(); await t.waitForURL(/\/r\//);
const url = t.url(); await t.close();
const tuli = await mk('Rani', 'tuli', false), frant = await mk('Frant', 'dengar', true);
await tuli.goto(url); await tuli.getByRole('button', { name: /Masuk ke ruang/ }).click();
await frant.goto(url); await frant.getByRole('button', { name: /Masuk ke ruang/ }).click();
await tuli.getByText('Terhubung').first().waitFor({ timeout: 30000 });
const got = await tuli.getByText('halo apa kabar').first().waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
console.log('ucapan Frant sampai ke Rani tanpa toggle mic:', got);
console.log('riwayat start pengenal:', (await frant.evaluate(() => window.__srLog)).join(' '));
console.log('status di layar Frant:', await frant.locator('.detect').first().innerText());
await b.close();
