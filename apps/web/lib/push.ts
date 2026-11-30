'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

/** The browser's "Add to home screen" prompt, kept until the owner taps Add (Chrome/Android). */
let deferredInstall: any = null;
const installListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    installListeners.forEach((l) => l());
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    installListeners.forEach((l) => l());
  });
}

const b64ToBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export type PushState = 'unsupported' | 'ios_install' | 'denied' | 'off' | 'on';

/** Phone alerts on this device: whether they can work here, are on, and the switch. */
export function usePush() {
  const [state, setState] = useState<PushState>('off');
  const [canInstall, setCanInstall] = useState(false);
  const [standalone, setStandalone] = useState(false);

  const check = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
    setStandalone(!!isStandalone);
    setCanInstall(!!deferredInstall);
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      // iPhone: alerts work once Orbit is on the home screen (iOS 16.4+).
      return setState(iOS && !isStandalone ? 'ios_install' : 'unsupported');
    }
    if (Notification.permission === 'denied') return setState('denied');
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
  }, []);

  useEffect(() => {
    check();
    const l = () => setCanInstall(!!deferredInstall);
    installListeners.add(l);
    return () => void installListeners.delete(l);
  }, [check]);

  /** Ask permission, subscribe this device, and register it with Orbit. */
  const turnOn = useCallback(async () => {
    const { publicKey } = await api<{ publicKey: string }>('/push/settings');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      await check();
      return false;
    }
    const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
    const j = sub.toJSON() as any;
    await api('/push/subscriptions', { body: { endpoint: j.endpoint, keys: j.keys, userAgent: navigator.userAgent.slice(0, 300) } });
    await check();
    return true;
  }, [check]);

  const turnOff = useCallback(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await api('/push/subscriptions', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => undefined);
      await sub.unsubscribe().catch(() => undefined);
    }
    await check();
  }, [check]);

  const install = useCallback(async () => {
    if (!deferredInstall) return false;
    deferredInstall.prompt();
    const r = await deferredInstall.userChoice.catch(() => null);
    deferredInstall = null;
    setCanInstall(false);
    return r?.outcome === 'accepted';
  }, []);

  return { state, turnOn, turnOff, canInstall, install, standalone, refresh: check };
}
