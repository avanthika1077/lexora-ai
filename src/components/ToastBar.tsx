import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import type { ToastNotice } from '../lib/types';

interface ToastBarProps {
  toasts: ToastNotice[];
  onDismiss: (id: string) => void;
}

export function ToastBar({ toasts, onDismiss }: ToastBarProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const styles =
          t.kind === 'success'
            ? 'border-emerald-200 bg-white text-[#0F1D3A]'
            : t.kind === 'warning'
              ? 'border-amber-200 bg-white text-[#0F1D3A]'
              : t.kind === 'error'
                ? 'border-red-200 bg-white text-[#0F1D3A]'
                : 'border-[#DDD6FE] bg-white text-[#0F1D3A]';

        const Icon =
          t.kind === 'success'
            ? CheckCircle2
            : t.kind === 'warning'
              ? AlertTriangle
              : t.kind === 'error'
                ? XCircle
                : Info;

        const iconColor =
          t.kind === 'success'
            ? 'text-emerald-600'
            : t.kind === 'warning'
              ? 'text-amber-600'
              : t.kind === 'error'
                ? 'text-red-600'
                : 'text-[#6250D6]';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-lg panel-enter ${styles}`}
          >
            <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium leading-snug">{t.title}</p>
              {t.message && <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{t.message}</p>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
