import { lazy, Suspense, useEffect, useState } from 'react';
import { usePath, Link, navigate } from './router';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';
import { api, setMe, useMe } from './lib/api';
import { Hand, ArrowRight, Menu, X } from 'lucide-react';

const Room = lazy(() => import('./pages/Room').then((m) => ({ default: m.Room })));
const Recorder = lazy(() => import('./pages/Recorder').then((m) => ({ default: m.Recorder })));
const Dictionary = lazy(() => import('./pages/Dictionary').then((m) => ({ default: m.Dictionary })));
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const Cek = lazy(() => import('./pages/Cek').then((m) => ({ default: m.Cek })));
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));

export function App() {
  const path = usePath();
  const me = useMe();
  const [menuOpen, setMenuOpen] = useState(false);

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

  const homeOrGo = (action: () => void) => () => {
    setMenuOpen(false);
    if (p === '/') action();
    else navigate('/');
  };

  const scrollTo = (id: string) => () => {
    setMenuOpen(false);
    if (p === '/') {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    } else {
      navigate('/');
      window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 80);
    }
  };

  const openModal = (name: string) => () => window.dispatchEvent(new Event(name));

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  useEffect(() => {
    setMenuOpen(false);
  }, [p]);

  const logout = async () => {
    try {
      await api.logout();
    } catch {
    }
    setMe(null);
    navigate('/');
  };

  const NAV_LINKS = [
    { label: 'Cara Kerja', onClick: scrollTo('cara-kerja') },
    { label: 'Kamus Isyarat', onClick: scrollTo('kamus-isyarat') },
    { label: 'Cek Perangkat', onClick: homeOrGo(openModal('isy:open-device-modal')), dot: true },
  ];

  return (
    <div className={room ? 'app app-call' : 'app'}>
      {!room && (
        <>
          <style>{`
            .nav-desktop-only { display: none; }
            .nav-mobile-only { display: inline-flex; }
            @media (min-width: 768px) {
              .nav-desktop-only { display: flex; }
              .nav-mobile-only { display: none; }
            }
          `}</style>

          <header className="sticky top-0 z-40 w-full border-b border-zinc-200/80 bg-zinc-50/85 font-sans backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
              <Link
                href="/"
                className="group flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                aria-label="Isyaratin — beranda"
              >
                <div className="flex size-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm transition-colors group-hover:bg-indigo-700">
                  <Hand className="size-5" strokeWidth={2} aria-hidden="true" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-xl font-extrabold tracking-tight text-zinc-900">
                    Isyaratin
                  </span>
                  <span className="nav-desktop-only items-center rounded-full border border-teal-200/80 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700">
                    BISINDO Real-Time
                  </span>
                </div>
              </Link>
              <nav className="nav-desktop-only items-center gap-7 text-sm font-medium text-zinc-600" aria-label="Menu utama">
                {NAV_LINKS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    className="flex items-center gap-1.5 transition-colors hover:text-zinc-900"
                  >
                    <span>{item.label}</span>
                    {item.dot && <span className="size-1.5 rounded-full bg-teal-500" aria-hidden="true" />}
                  </button>
                ))}
                {me && (
                  <Link href="/rekam" className="transition-colors hover:text-zinc-900">
                    Studio rekam
                  </Link>
                )}
                {me?.role === 'admin' && (
                  <Link href="/admin" className="transition-colors hover:text-zinc-900">
                    Admin
                  </Link>
                )}
              </nav>
              <div className="flex items-center gap-2.5">
                <div className="nav-desktop-only items-center gap-2.5">
                  {me ? (
                    <button
                      type="button"
                      onClick={logout}
                      className="inline-flex max-w-[160px] items-center justify-center truncate rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm font-medium text-zinc-700 transition-all hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      Keluar ({me.name})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={homeOrGo(openModal('isy:open-team-modal'))}
                      className="inline-flex items-center justify-center rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm font-medium text-zinc-700 transition-all hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      Masuk Tim
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={scrollTo('mulai-panggilan')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-all hover:bg-indigo-700"
                  >
                    <span>Mulai Panggilan</span>
                    <ArrowRight className="size-4" strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-expanded={menuOpen}
                  aria-controls="menu-seluler"
                  aria-label={menuOpen ? 'Tutup menu' : 'Buka menu'}
                  className="nav-mobile-only items-center justify-center rounded-xl border border-zinc-200 bg-white p-2 text-zinc-700 transition-colors hover:bg-zinc-100"
                >
                  {menuOpen ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
                </button>
              </div>
            </div>
          </header>

          {menuOpen && (
            <div id="menu-seluler" className="fixed inset-x-0 top-16 z-30 border-b border-zinc-200 bg-white shadow-lg md:hidden">
              <nav className="flex flex-col gap-1 p-4" aria-label="Menu seluler">
                {NAV_LINKS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    className="flex items-center gap-1.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <span>{item.label}</span>
                    {item.dot && <span className="size-1.5 rounded-full bg-teal-500" aria-hidden="true" />}
                  </button>
                ))}

                <div className="my-1 border-t border-zinc-100" />

                {me ? (
                  <>
                    <Link
                      href="/rekam"
                      className="rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      Studio rekam
                    </Link>
                    {me.role === 'admin' && (
                      <Link
                        href="/admin"
                        className="rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                      >
                        Admin
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={logout}
                      className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      Keluar ({me.name})
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={homeOrGo(openModal('isy:open-team-modal'))}
                    className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    Masuk Tim
                  </button>
                )}

                <button
                  type="button"
                  onClick={scrollTo('mulai-panggilan')}
                  className="mt-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-indigo-700"
                >
                  <span>Mulai Panggilan</span>
                  <ArrowRight className="size-4" strokeWidth={2.2} aria-hidden="true" />
                </button>
              </nav>
            </div>
          )}
        </>
      )}

      <Suspense
        fallback={
          <div className="center-fill">
            <div className="spinner" aria-label="Memuat" />
          </div>
        }
      >
        {page}
      </Suspense>
    </div>
  );
}