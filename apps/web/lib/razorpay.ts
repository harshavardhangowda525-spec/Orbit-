'use client';

import { publicEnv } from './env';

const CHECKOUT_SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';

interface RazorpaySuccess {
  razorpay_payment_id: string;
  razorpay_order_id?: string;
  razorpay_subscription_id?: string;
  razorpay_signature: string;
}

export type CheckoutOutcome =
  | ({ status: 'paid' } & RazorpaySuccess)
  | { status: 'cancelled' }
  | { status: 'failed'; message: string }
  | { status: 'unavailable' };

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: any) => void) => void;
    };
  }
}

let loadingScript: Promise<boolean> | null = null;

/** Load Razorpay Standard Web Checkout (checkout.js) once in the browser. */
export function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (typeof window.Razorpay === 'function') return Promise.resolve(true);
  if (loadingScript) return loadingScript;

  loadingScript = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SCRIPT}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(typeof window.Razorpay === 'function'), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = CHECKOUT_SCRIPT;
    script.async = true;
    script.onload = () => resolve(typeof window.Razorpay === 'function');
    script.onerror = () => {
      loadingScript = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return loadingScript;
}

export interface CheckoutInput {
  keyId?: string;
  orderId?: string;
  subscriptionId?: string;
  amount?: number;
  currency?: string;
  name: string;
  description?: string;
  prefill?: { name?: string; email?: string; contact?: string };
}

/** Open the Razorpay Standard Checkout modal and resolve on payment, cancel, or failure. */
export async function openRazorpayCheckout(input: CheckoutInput): Promise<CheckoutOutcome> {
  const key = input.keyId || publicEnv('RAZORPAY_KEY_ID');
  if (!key || (!input.orderId && !input.subscriptionId)) {
    return { status: 'unavailable' };
  }
  const ok = await loadRazorpayScript();
  if (!ok || typeof window.Razorpay !== 'function') {
    return { status: 'unavailable' };
  }

  return new Promise<CheckoutOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: CheckoutOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const options: Record<string, unknown> = {
      key,
      name: input.name,
      description: input.description ?? '',
      ...(input.orderId ? { order_id: input.orderId } : {}),
      ...(input.subscriptionId ? { subscription_id: input.subscriptionId } : {}),
      ...(input.amount && !input.subscriptionId ? { amount: input.amount } : {}),
      ...(input.currency ? { currency: input.currency } : {}),
      ...(input.prefill ? { prefill: input.prefill } : {}),
      theme: { color: '#1E7A57' },
      handler: (resp: RazorpaySuccess) => {
        finish({
          status: 'paid',
          razorpay_payment_id: resp.razorpay_payment_id,
          razorpay_order_id: resp.razorpay_order_id,
          razorpay_subscription_id: resp.razorpay_subscription_id,
          razorpay_signature: resp.razorpay_signature,
        });
      },
      modal: {
        ondismiss: () => finish({ status: 'cancelled' }),
      },
    };

    try {
      const rzp = new window.Razorpay!(options);
      rzp.on('payment.failed', (resp: any) => {
        const desc = resp?.error?.description || resp?.error?.reason || 'Payment could not be completed. Please try again.';
        finish({ status: 'failed', message: String(desc) });
      });
      rzp.open();
    } catch (e) {
      finish({ status: 'failed', message: (e as Error).message || 'Could not open payment window.' });
    }
  });
}
