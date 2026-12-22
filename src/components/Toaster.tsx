import { X, AlertCircle, CheckCircle2, Info } from "lucide-react";
import type { ToastVariant } from "../store/useToastStore";
import { useToastStore } from "../store/useToastStore";

const ICONS: Record<ToastVariant, typeof Info> = {
  error: AlertCircle,
  success: CheckCircle2,
  info: Info,
};

/** Bottom-right glass toast stack. Newest on top (store prepends). */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismissToast = useToastStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="toaster" role="status" aria-live="polite">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.variant];
        return (
          <div
            key={toast.id}
            className={`toast toast-${toast.variant}${toast.progress !== undefined ? " toast-progress" : ""}`}
          >
            <Icon size={16} className="toast-icon" aria-hidden="true" />
            <span className="toast-message">{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  dismissToast(toast.id);
                  toast.action?.run();
                }}
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              className="toast-dismiss"
              aria-label={`Dismiss: ${toast.message}`}
              onClick={() => dismissToast(toast.id)}
            >
              <X size={14} aria-hidden="true" />
            </button>

            {toast.progress !== undefined && (
              <div
                className="toast-progress-bar"
                style={{ width: `${Math.round(toast.progress * 100)}%` }}
                role="progressbar"
                aria-valuenow={Math.round(toast.progress * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
