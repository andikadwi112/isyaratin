import { Link } from '../router';

export function NotFound({ room }: { room?: boolean }) {
  return (
    <main className="page narrow">
      <h1>{room ? 'Kode ruang tidak valid' : 'Halaman tidak ditemukan'}</h1>
      <p>{room
        ? 'Kode ruang berbentuk tiga kelompok huruf/angka, misalnya abc-def-ghi. Periksa lagi tautan yang kamu terima.'
        : 'Alamat yang kamu buka tidak ada di Isyaratin.'}</p>
      <Link href="/" className="btn primary">Kembali ke beranda</Link>
    </main>
  );
}
