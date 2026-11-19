// Ujung-ke-ujung dengan ISYARAT ASLI: kamera palsu pengguna Tuli memutar video BISINDO (peraga tak dikenal),
// kata yang dikenali harus sampai sebagai teks di layar pengguna dengar. Juga ukur pembekuan thread utama.
import { chromium } from 'playwright';
const BASE = 'https://rwsys.my.id';
const y4m = process.env.Y4M || '/opt/rwsys-data/e2e/isyarat.y4m';
const bT = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${y4m}`, '--autoplay-policy=no-user-gesture-required'] });
const bD = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
async function mk(b, name, role) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r]) => {
    localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r }));
    localStorage.setItem('isy.tips.tuli', '1'); localStorage.setItem('isy.tips.dengar', '1');
    window.__long = [];
    try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true }); } catch {}
  }, [name, role]);
  return ctx.newPage();
}
const T = await mk(bT, 'Rani', 'tuli'), D = await mk(bD, 'Frant', 'dengar');
await D.goto(BASE); await D.getByRole('button', { name: /Buat ruang baru/ }).click(); await D.waitForURL(/\/r\//);
const url = D.url().split('?')[0];
await D.getByRole('button', { name: /Masuk ke ruang/ }).click();
const t0 = Date.now();
await T.goto(url); await T.getByRole('button', { name: /Masuk ke ruang/ }).click();
await Promise.all([T.getByText('Terhubung').first().waitFor({ timeout: 60000 }), D.getByText('Terhubung').first().waitFor({ timeout: 60000 })]);
console.log('tersambung dalam', Date.now() - t0, 'ms (pengguna Tuli memuat model AI bersamaan)');
const seen = new Set();
for (let i = 0; i < 45; i++) {
  await D.waitForTimeout(1000);
  const lines = await D.locator('.line.peer').evaluateAll((els) => els.map((e) => e.textContent));
  lines.forEach((l) => seen.add(l));
  if (i % 5 === 4) console.log(`  t+${i + 1}s Rani: ${await T.locator('.detect').first().innerText().catch(() => '-')} | draf: ${await T.locator('.draft').first().innerText().catch(() => '-')}`);
}
console.log('teks yang sampai ke layar Frant:', [...seen]);
const long = await T.evaluate(() => window.__long);
console.log(`thread utama Rani membeku: terlama ${long.length ? Math.max(...long) : 0} ms, ${long.filter((x) => x > 200).length}x di atas 200 ms`);
await T.screenshot({ path: '/tmp/sign-real-T.png' });
await bT.close(); await bD.close();
