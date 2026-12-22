'use client';

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import './premium.css';

const HOLD_MS = 1100;

/**
 * For things that cannot be taken back: hold until it fills, let go early and
 * nothing happens. Works with a finger, mouse, or held Enter/Space. Screen
 * readers and switch controls cannot hold, so for them it is two presses.
 */
export function HoldButton({ label, onConfirm, disabled, testId }: { label: string; onConfirm: () => void; disabled?: boolean; testId?: string }) {
  const { t } = useI18n();
  const [holding, setHolding] = useState(false);
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const byHand = useRef(false);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const start = () => {
    if (disabled || timer.current) return;
    byHand.current = true;
    setHolding(true);
    timer.current = setTimeout(() => {
      stop();
      try { navigator.vibrate?.(18); } catch { /* not on this device */ }
      onConfirm();
    }, HOLD_MS);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 6000);
    return () => clearTimeout(id);
  }, [armed]);
  const face = (
    <>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5" /></svg>
      {armed ? t('hold.again') : label}
    </>
  );
  return (
    <button type="button" className={`hold-btn ${holding ? 'on' : ''}`} disabled={disabled} data-testid={testId} style={{ ['--hold' as string]: `${HOLD_MS}ms` }}
      onPointerDown={(e) => { if (e.button === 0) start(); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) start(); } }} onKeyUp={stop} onBlur={stop}
      onClick={() => {
        // A real press was already handled by holding; anything else is an assistive "activate".
        if (byHand.current) { byHand.current = false; return; }
        if (armed) { setArmed(false); onConfirm(); } else setArmed(true);
      }}>
      <span className="hold-text" aria-live="polite">{face}</span>
      {/* The same words in white on red, uncovered from the left, so they stay readable at every point. */}
      <span className="hold-fill hold-text" aria-hidden>{face}</span>
    </button>
  );
}

/** "Delete this?" with Cancel beside a hold-to-confirm button. */
export function HoldDialog({ title, body, action, busy, error, onConfirm, onClose, children }: {
  title: string; body?: string; action: string; busy?: boolean; error?: string | null; onConfirm: () => void; onClose: () => void; children?: React.ReactNode;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog ref={ref} className="hold-dialog" aria-label={title} data-testid="hold-dialog" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="hold-body">
        <h3>{title}</h3>
        {body && <p>{body}</p>}
        {children}
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="hold-row">
          <button type="button" className="hold-cancel" disabled={busy} onClick={onClose} autoFocus>{t('common.cancel')}</button>
          <HoldButton label={busy ? t('common.wait') : action} disabled={busy} onConfirm={onConfirm} testId="hold-confirm" />
        </div>
      </div>
    </dialog>
  );
}
