import { chromium, devices } from 'playwright';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
for (const [label, dev] of [['PC', { viewport: { width: 1280, height: 860 } }], ['Android', devices['Pixel 7']]]) {
  const ctx = await b.newContext({ ...dev, permissions: ['camera', 'microphone'] });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(label, 'pageerror', e.message));
  await p.goto('https://rwsys.my.id/cek');
  await p.getByRole('button', { name: 'Mulai cek' }).click();
  await p.getByRole('button', { name: 'Cek ulang' }).waitFor({ timeout: 120000 });
  const rows = await p.locator('.cek-item').evaluateAll((els) => els.map((e) => `${e.className.replace('cek-item ', '')}: ${e.querySelector('b').textContent} — ${(e.querySelector('p')?.textContent || '').slice(0, 90)}`));
  console.log(`== ${label}\n  ` + rows.join('\n  '));
  console.log('  melebar:', await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'px');
  await p.getByPlaceholder('Nama kamu').fill(`uji-otomatis-${label}`);
  await p.getByRole('button', { name: /Kirim hasil/ }).click();
  console.log('  kirim:', await p.locator('.cek-send .note').innerText());
  await p.screenshot({ path: `/tmp/cek-${label}.png`, fullPage: true });
  await ctx.close();
}
await b.close();
