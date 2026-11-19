import { chromium } from 'playwright';
const BASE = 'https://rwsys.my.id';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const mk = async (name, role) => {
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r]) => localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r })), [name, role]);
  return ctx.newPage();
};
const host = await mk('Rani', 'tuli');
await host.goto(BASE); await host.getByRole('button', { name: /Buat ruang baru/ }).click(); await host.waitForURL(/\/r\//);
await host.getByRole('button', { name: /Masuk ke ruang/ }).click(); await host.waitForTimeout(1500);
const guest = await mk('Dhery', 'tuli'); // profil lama tamu = berisyarat
await guest.goto(host.url()); await guest.waitForTimeout(1500);
console.log('catatan:', await guest.locator('.host-note').innerText());
console.log('peran terpilih:', await guest.locator('input[name=role]:checked').getAttribute('value'));
await guest.screenshot({ path: '/tmp/lobby-guest.png' });
await b.close();
