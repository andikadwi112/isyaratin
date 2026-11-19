// Audit media: setelah tersambung, apakah video lawan benar-benar TERLIHAT (tidak tertutup layar "kamera tidak aktif")?
import { chromium } from 'playwright';
const BASE = 'https://rwsys.my.id';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const mk = async (name, role) => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r]) => localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r })), [name, role]);
  return ctx.newPage();
};
const probe = (p) => p.evaluate(() => {
  const v = document.querySelector('video.remote');
  const s = v?.srcObject;
  return {
    status: document.querySelector('.pill')?.textContent,
    videoSize: v ? `${v.videoWidth}x${v.videoHeight}` : '-',
    tracks: s ? s.getTracks().map((t) => `${t.kind}:${t.readyState}${t.muted ? ':muted' : ''}`).join(',') : '-',
    coverNoVideo: !!document.querySelector('.waiting.no-video'),
    coverWaiting: !!document.querySelector('.waiting:not(.no-video)'),
  };
});
for (let run = 1; run <= 3; run++) {
  const t = await mk('x', 'dengar'); await t.goto(BASE); await t.getByRole('button', { name: /Buat ruang baru/ }).click(); await t.waitForURL(/\/r\//);
  const url = t.url(); await t.close();
  const A = await mk('Rani', 'tuli'), B = await mk('Frant', 'dengar');
  await A.goto(url); await A.getByRole('button', { name: /Masuk ke ruang/ }).click();
  await B.goto(url); await B.getByRole('button', { name: /Masuk ke ruang/ }).click();
  await Promise.all([A.getByText('Terhubung').first().waitFor({ timeout: 30000 }), B.getByText('Terhubung').first().waitFor({ timeout: 30000 })]);
  await A.waitForTimeout(5000);
  console.log(`run ${run} A:`, JSON.stringify(await probe(A)));
  console.log(`run ${run} B:`, JSON.stringify(await probe(B)));
  if (run === 1) { await A.screenshot({ path: '/tmp/media-A.png' }); await B.screenshot({ path: '/tmp/media-B.png' }); }
  await A.context().close(); await B.context().close();
}
await b.close();
