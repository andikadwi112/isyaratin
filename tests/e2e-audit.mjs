// Tes regresi temuan audit: (1) "Coba lagi" kamera untuk peserta kedua, (2) pesan saat sinyal putus, (3) tab duplikat.
import { chromium } from 'playwright';
const BASE = 'https://rwsys.my.id';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
async function mk(name, role, opts = {}) {
  const ctx = opts.ctx || await b.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(([n, r, breakCam]) => {
    localStorage.setItem('rw.profile', JSON.stringify({ name: n, role: r }));
    window.__wss = [];
    const W = window.WebSocket;
    window.WebSocket = class extends W { constructor(...a) { super(...a); window.__wss.push(this); } };
    if (breakCam) {
      window.__camBroken = true;
      const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (c) => (c && c.video && window.__camBroken ? Promise.reject(new DOMException('busy', 'NotReadableError')) : orig(c));
    }
  }, [name, role, !!opts.breakCam]);
  return { ctx, page: await ctx.newPage() };
}
async function newRoom() {
  const { ctx, page } = await mk('x', 'dengar'); await page.goto(BASE); await page.getByRole('button', { name: /Buat ruang baru/ }).click(); await page.waitForURL(/\/r\//);
  const url = page.url().split('?')[0]; await ctx.close(); return url;
}
const enter = async (p, url) => { await p.goto(url); await p.getByRole('button', { name: /Masuk ke ruang/ }).click(); };
const connected = (p) => p.getByText('Terhubung').first().waitFor({ timeout: 30000 });
const remoteSize = (p) => p.evaluate(() => { const v = document.querySelector('video.remote'); return v ? v.videoWidth : 0; });

// (1) 6x: B (masuk kedua) kamera gagal → Coba lagi → A harus menerima video B
let ok1 = 0;
for (let i = 0; i < 6; i++) {
  const url = await newRoom();
  const A = await mk('Rani', 'dengar'), B = await mk('Frant', 'dengar', { breakCam: true });
  await enter(A.page, url); await enter(B.page, url);
  await Promise.all([connected(A.page), connected(B.page)]);
  await B.page.waitForTimeout(1500);
  await B.page.evaluate(() => { window.__camBroken = false; });
  await B.page.getByRole('button', { name: 'Coba lagi' }).click();
  let w = 0;
  for (let k = 0; k < 20 && !w; k++) { await A.page.waitForTimeout(500); w = await remoteSize(A.page); }
  if (w > 0) ok1++;
  await A.ctx.close(); await B.ctx.close();
}
console.log(`[1] Coba lagi kamera peserta kedua: video sampai ke lawan ${ok1}/6`);

// (2) sinyal putus sesaat: pesan ketikan harus tetap sampai
{
  const url = await newRoom();
  const A = await mk('Rani', 'dengar'), B = await mk('Frant', 'dengar');
  await enter(A.page, url); await enter(B.page, url);
  await Promise.all([connected(A.page), connected(B.page)]);
  await A.page.evaluate(() => window.__wss.at(-1).close());
  await A.page.getByPlaceholder('Ketik pesan…').fill('PESAN PENTING saat putus');
  await A.page.keyboard.press('Enter');
  const got = await B.page.getByText('PESAN PENTING saat putus').first().waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  console.log('[2] pesan saat sinyal putus sampai ke lawan:', got, '| media tetap tersambung:', (await remoteSize(B.page)) > 0);
  await A.ctx.close(); await B.ctx.close();
}

// (3) tab duplikat (sessionStorage sama) tidak boleh saling tendang terus-menerus
{
  const url = await newRoom();
  const A = await mk('Rani', 'dengar');
  await enter(A.page, url); await A.page.waitForTimeout(2000);
  const dup = await A.ctx.newPage();
  const cid = await A.page.evaluate(() => Object.entries(sessionStorage).find(([k]) => k.startsWith('isy.client.')));
  await dup.addInitScript(([k, v]) => sessionStorage.setItem(k, v), cid);
  await dup.goto(url); await dup.getByRole('button', { name: /Masuk ke ruang/ }).click();
  await dup.waitForTimeout(8000);
  const nA = await A.page.evaluate(() => window.__wss.length), nD = await dup.evaluate(() => window.__wss.length);
  console.log(`[3] tab duplikat: jumlah soket dibuka tab lama ${nA}, tab baru ${nD} | status tab lama: ${await A.page.locator('.pill').first().innerText()}`);
  await A.ctx.close();
}
await b.close();
