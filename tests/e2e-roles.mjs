import { chromium } from 'playwright';
const BASE = 'https://rwsys.my.id';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const mk = async (name, role, w = 1280) => {
  const ctx = await b.newContext({ viewport: { width: w, height: 860 }, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r]) => localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r })), [name, role]);
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log(name, 'pageerror', e.message)); return p;
};
// (2) tamu membuka tautan undangan SEBELUM tuan rumah masuk
const tmp = await mk('x', 'dengar'); await tmp.goto(BASE); await tmp.getByRole('button', { name: /Buat ruang baru/ }).click(); await tmp.waitForURL(/\/r\//);
const code = tmp.url().split('/r/')[1]; await tmp.close();
const guest = await mk('Dhery', 'tuli');
await guest.goto(`${BASE}/r/${code}?peran=bicara`); await guest.waitForTimeout(1200);
console.log('[2] catatan tamu:', await guest.locator('.host-note').innerText());
console.log('[2] peran tamu terpilih:', await guest.locator('input[name=role]:checked').getAttribute('value'));
// tuan rumah masuk sebagai berisyarat, tautan undangan harus menyarankan "bicara"
const host = await mk('Rani', 'tuli');
await host.goto(`${BASE}/r/${code}`); await host.getByRole('button', { name: /Masuk ke ruang/ }).click(); await host.waitForTimeout(1500);
console.log('[2] teks undangan:', await host.locator('.invite code').innerText());
await guest.getByRole('button', { name: /Masuk ke ruang/ }).click();
await Promise.all([host.getByText('Terhubung').first().waitFor({ timeout: 25000 }), guest.getByText('Terhubung').first().waitFor({ timeout: 25000 })]);
await host.waitForTimeout(1500);
console.log('[1] sebelum: tamu melihat', (await guest.locator('.peer-tag').innerText()).split('\n')[0].trim());
// (1) tuan rumah ganti peran jadi berbicara
await host.getByRole('radio', { name: /Berbicara/ }).click();
await host.waitForTimeout(1500);
console.log('[1] sesudah: tamu melihat', (await guest.locator('.peer-tag').innerText()).split('\n')[0].trim());
console.log('[1] status tuan rumah:', await host.locator('.pill').first().innerText(), '| tamu:', await guest.locator('.pill').first().innerText());
console.log('[1] panel tuan rumah punya "Ucapanku":', await host.getByRole('heading', { name: 'Ucapanku' }).count() > 0);
console.log('[1] peringatan peran sama di tamu:', await guest.locator('.same-role').count() > 0);
await host.screenshot({ path: '/tmp/role-host.png' });
await b.close();
