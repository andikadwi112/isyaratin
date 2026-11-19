// Tipe & konversi hasil deteksi tangan. Tanpa ketergantungan DOM agar bisa dipakai di Web Worker.
import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';

/**
 * 21 titik × (x, y, z). y dalam 0..1 (tinggi gambar), x dikali rasio aspek (lebar/tinggi)
 * supaya skala horizontal & vertikal sama. null = tangan tidak terlihat.
 */
export type Hand = number[] | null;
export interface Frame { l: Hand; r: Hand; t?: number }

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function resultToFrame(res: HandLandmarkerResult, aspect = 1): Frame {
  const f: Frame = { l: null, r: null };
  res.landmarks.forEach((lm, i) => {
    const side = res.handedness[i]?.[0]?.categoryName === 'Left' ? 'l' : 'r';
    const key = f[side] ? (side === 'l' ? 'r' : 'l') : side; // dua tangan berlabel sama → isi slot kosong
    if (f[key]) return;
    f[key] = lm.flatMap((p) => [r3(p.x * aspect), r3(p.y), r3(p.z * aspect)]);
  });
  return f;
}
