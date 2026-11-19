import { lazy, Suspense } from 'react';
import { usePath, Link, navigate } from './router';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';
import { api, setMe, useMe } from './lib/api';

const Room = lazy(() => import('./pages/Room').then((m) => ({ default: m.Room })));
const Recorder = lazy(() => import('./pages/Recorder').then((m) => ({ default: m.Recorder })));
const Dictionary = lazy(() => import('./pages/Dictionary').then((m) => ({ default: m.Dictionary })));
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const Cek = lazy(() => import('./pages/Cek').then((m) => ({ default: m.Cek })));
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));

export function App() {
  const path = usePath();
  const me = useMe();
  const room = path.match(/^\/r\/([a-z0-9]{3}-[a-z0-9]{3}-[a-z0-9]{3})\/?$/i);
  const p = path.replace(/\/+$/, '') || '/';
  let page;
  if (room) page = <Room code={room[1].toLowerCase()} />;
  else if (p === '/rekam') page = <Recorder />;
  else if (p === '/kamus') page = <Dictionary />;
  else if (p === '/masuk') page = <Login />;
  else if (p === '/admin') page = <Admin />;
  else if (p === '/cek') page = <Cek />;
  else if (p === '/') page = <Home />;
  else page = <NotFound room={p.startsWith('/r/')} />;

  const nav = (href: string, label: string, extra = '') => (
    <Link href={href} className={`${path.startsWith(href) ? 'active' : ''} ${extra}`.trim()} aria-current={path.startsWith(href) ? 'page' : undefined}>{label}</Link>
  );

  return (
    <div className={room ? 'app app-call' : 'app'}>
      {!room && (
        <header className="topbar">
          <div className="topbar-inner">
            <Link href="/" className="wordmark">Isyaratin</Link>
            <nav aria-label="Menu utama">
              {nav('/kamus', 'Kamus')}
              {nav('/cek', 'Cek perangkat')}
              {me && nav('/rekam', 'Studio rekam')}
              {me?.role === 'admin' && nav('/admin', 'Admin')}
              {me ? (
                <button className="linklike" onClick={async () => { try { await api.logout(); } catch { /* tetap keluar di sisi klien */ } setMe(null); navigate('/'); }}>Keluar ({me.name})</button>
              ) : (
                nav('/masuk', 'Masuk tim', 'nav-cta')
              )}
            </nav>
          </div>
        </header>
      )}
      <Suspense fallback={<div className="center-fill"><div className="spinner" aria-label="Memuat" /></div>}>{page}</Suspense>
    </div>
  );
}
