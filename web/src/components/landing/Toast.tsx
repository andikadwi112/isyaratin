import { useCallback, useState } from 'react';
import { Check } from 'lucide-react';

export interface ToastItem { id: number; title: string; subtitle?: string }

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notify = useCallback((title: string, subtitle = '') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, title, subtitle }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3400);
  }, []);
  return { toasts, notify };
}

export function ToastContainer({ toasts }: { toasts: ToastItem[] }) {
  return (
    <div id="toast-container" className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex max-w-sm items-start gap-3 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-white shadow-lg transition-all duration-300"
        >
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-teal-500/20 text-teal-400">
            <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold">{t.title}</p>
            {t.subtitle && <p className="mt-0.5 text-xs text-zinc-300">{t.subtitle}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}
