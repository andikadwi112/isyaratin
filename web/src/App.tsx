import { lazy, Suspense } from 'react';
import { usePath, Link } from './router';
import { Home } from './pages/Home';
import { Logo } from './components/Icons';

const Room = lazy(() => import('./pages/Room').then((m) => ({ default: m.Room })));
const Recorder = lazy(() => import('./pages/Recorder').then((m) => ({ default: m.Recorder })));
const Dictionary = lazy(() => import('./pages/Dictionary').then((m) => ({ default: m.Dictionary })));

export function App() {
  const path = usePath();
  const room = path.match(/^\/r\/([a-z0-9-]{3,32})\/?$/i);
  let page;
  if (room) page = <Room code={room[1].toLowerCase()} />;
  else if (path.startsWith('/rekam')) page = <Recorder />;
  else if (path.startsWith('/kamus')) page = <Dictionary />;
  else page = <Home />;

  return (
    <div className={room ? 'app app-call' : 'app'}>
      {!room && (
        <header className="topbar">
          <Link href="/" className="brand"><Logo /> <span>Ruang<b>Wicara</b></span></Link>
          <nav>
            <Link href="/kamus" className={path.startsWith('/kamus') ? 'active' : ''}>Kamus Isyarat</Link>
            <Link href="/rekam" className={path.startsWith('/rekam') ? 'active' : ''}>Studio Rekam</Link>
          </nav>
        </header>
      )}
      <Suspense fallback={<div className="center-fill"><div className="spinner" /></div>}>{page}</Suspense>
    </div>
  );
}
