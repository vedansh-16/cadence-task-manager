import { AlertCircle, CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';
import { Button } from './Button.jsx';
import { useUI } from '../../state/UIContext.jsx';
import styles from './States.module.css';

export function Skeleton({ width = '100%', height = 16, style = {} }) {
  return (
    <div
      className="skeleton-box"
      style={{ width, height, ...style }}
      aria-hidden="true"
    />
  );
}

export function EmptyState({ icon: Icon, title, description, actionLabel, onAction }) {
  return (
    <div className={styles.stateBox}>
      {Icon ? (
        <div className={styles.iconWrap}>
          <Icon size={18} />
        </div>
      ) : null}
      <h3 className={styles.title}>{title}</h3>
      {description ? <p className={styles.description}>{description}</p> : null}
      {actionLabel && onAction ? (
        <Button size="sm" onClick={onAction} style={{ marginTop: 4 }}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

export function ErrorState({ title = 'Unable to load data', description, onRetry }) {
  return (
    <div className={styles.stateBox} role="alert">
      <div className={`${styles.iconWrap} ${styles.errorIcon}`}>
        <AlertCircle size={18} />
      </div>
      <h3 className={styles.title}>{title}</h3>
      {description ? <p className={styles.description}>{description}</p> : null}
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry} style={{ marginTop: 4 }}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function ToastContainer() {
  const { toasts, dismissToast } = useUI();
  if (toasts.length === 0) return null;

  const iconFor = (type) => {
    if (type === 'success') return <CheckCircle2 size={16} style={{ color: 'var(--success)', flexShrink: 0, marginTop: 1 }} />;
    if (type === 'error') return <AlertCircle size={16} style={{ color: 'var(--error)', flexShrink: 0, marginTop: 1 }} />;
    if (type === 'warning') return <AlertTriangle size={16} style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 1 }} />;
    return <Info size={16} style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 1 }} />;
  };

  const clsFor = (type) => {
    if (type === 'success') return styles.toastSuccess;
    if (type === 'error') return styles.toastError;
    if (type === 'warning') return styles.toastWarning;
    return styles.toastInfo;
  };

  return (
    <div className={styles.toastStack} role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`${styles.toast} ${clsFor(t.type)}`}>
          {iconFor(t.type)}
          <span className={styles.toastMsg}>{t.message}</span>
          <button
            type="button"
            className={styles.toastClose}
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function PermissionGate({ allowed, fallback = null, children }) {
  return allowed ? children : fallback;
}
