// Emulasi Chrome Android (Pixel 7 & layar kecil 360x740): alur utama + tampilan.
import { chromium, devices } from 'playwright';
const BASE = 'https://rwsys.my.id';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const small = { ...devices['Pixel 7'], viewport: { width: 360, height: 740 }, screen: { width: 360, height: 740 } };
async function mk(name, role, dev) {
  const ctx = await b.newContext({ ...dev, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r]) => { localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r })); }, [name, role]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  return { ctx, page };
}
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
for (const [label, dev] of [['Pixel 7 (412px)', devices['Pixel 7']], ['HP kecil (360px)', small]]) {
  console.log(`== ${label}`);
  const H = await mk('x', 'dengar', dev);
  for (const path of ['/', '/kamus', '/masuk']) { await H.page.goto(BASE + path); await H.page.waitForTimeout(800); console.log(`  ${path} melebar ${await overflow(H.page)}px`); }
  await H.page.goto(BASE); await H.page.getByRole('button', { name: /Buat ruang baru/ }).click(); await H.page.waitForURL(/\/r\//);
  const url = H.page.url().split('?')[0]; await H.ctx.close();
  const A = await mk('Rani', 'tuli', dev), B = await mk('Frant', 'dengar', dev);
  await A.page.goto(url); await A.page.getByRole('button', { name: /Masuk ke ruang/ }).tap();
  await B.page.goto(url + '?peran=bicara'); await B.page.getByRole('button', { name: /Masuk ke ruang/ }).tap();
  const t0 = Date.now();
  await Promise.all([A.page.getByText('Terhubung').first().waitFor({ timeout: 40000 }), B.page.getByText('Terhubung').first().waitFor({ timeout: 40000 })]);
  console.log('  tersambung dalam', Date.now() - t0, 'ms');
  await B.page.waitForTimeout(3000);
  for (const [who, p] of [['tuli', A.page], ['dengar', B.page]]) {
    const ctl = await p.evaluate(() => { const c = document.querySelector('.controls').getBoundingClientRect(); return { left: Math.round(c.left), right: Math.round(c.right), vw: innerWidth }; });
    const vid = await p.evaluate(() => document.querySelector('video.remote')?.videoWidth || 0);
    console.log(`  ${who}: tombol kontrol ${ctl.left}..${ctl.right} (layar ${ctl.vw}) ${ctl.left < 0 || ctl.right > ctl.vw ? 'TERPOTONG' : 'ok'} | video lawan ${vid}px | halaman melebar ${await overflow(p)}px`);
    await p.screenshot({ path: `/tmp/and-${dev.viewport.width}-${who}.png` });
  }
  // kirim pesan via sentuh
  await B.page.getByPlaceholder('Ketik pesan…').tap(); await B.page.keyboard.type('halo dari hp'); await B.page.keyboard.press('Enter');
  console.log('  pesan HP→HP sampai:', await A.page.getByText('halo dari hp').first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false));
  await A.ctx.close(); await B.ctx.close();
}
await b.close();
