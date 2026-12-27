'use client';

import './login.css';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError, session } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { homeFor, useSession } from '@/lib/session';
import { useWake, wakeServer } from '@/lib/wake';
import { leaveFor, socialShown, takeVerifier, type Social } from '@/lib/social';
import { publicEnv } from '@/lib/env';
import Link from 'next/link';
import { Btn, Field, Seg } from '@/components/ui/Ui';
import { Done, OpenPage, OpenTop, Title } from '@/components/ui/Open';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PASSWORD_MIN = 8;

type Mode = 'login' | 'signup' | 'forgot' | 'reset' | 'code';
/** The API's answer to any way of signing in: in, or type the emailed code first. */
type Answer = { token: string } | { verify: { pending: string; email: string } };

/**
 * Log in or sign up with email + password, or with Google, Microsoft or Apple.
 * Always through Orbit's API. Hosted sites use WorkOS behind it (it emails the codes
 * and reset links); local development uses Orbit's own accounts.
 */
/** Where to go after signing in: a team invite being accepted, else the usual home. Kept across the trip to Google, Microsoft or Apple. */
function afterSignIn(m: Parameters<typeof homeFor>[0]) {
  let next: string | null = null;
  try { next = sessionStorage.getItem('orbit.next'); } catch { /* private mode */ }
  return next && (/^\/join\/[A-Za-z0-9_-]{20,40}$/.test(next) || /^\/(link|dex\/connect)\?c=[A-Z0-9]{6}$/.test(next)) ? next : homeFor(m);
}
function rememberNextAndRef() {
  if (typeof window === 'undefined') return;
  const q = new URLSearchParams(window.location.search);
  try {
    if (q.get('next')) sessionStorage.setItem('orbit.next', q.get('next')!);
    if (q.get('ref') && /^[A-Za-z0-9]{4,16}$/.test(q.get('ref')!)) localStorage.setItem('orbit.ref', q.get('ref')!.toUpperCase());
  } catch { /* private mode */ }
}

/** Four bars that fill as the password gets longer and more varied (a nudge, not a rule). */
function Strength({ password }: { password: string }) {
  const { t } = useI18n();
  const score = !password ? 0 : Math.min(4, (password.length >= PASSWORD_MIN ? 1 : 0) + (/[A-Z]/.test(password) && /[a-z]/.test(password) ? 1 : 0) + (/\d/.test(password) ? 1 : 0) + (/[^A-Za-z0-9]/.test(password) || password.length >= 12 ? 1 : 0));
  const color = ['transparent', '#c2500a', '#c48a00', '#1e9e5a', '#1e9e5a'][score];
  return (
    <div className="lg-strength" aria-live="polite" data-score={score}>
      <div className="lg-bars">{[1, 2, 3, 4].map((i) => <span key={i} style={score >= i ? { background: color } : undefined} />)}</div>
      <div className="lg-strength-t">{t(`login.strength4.${score}`)}</div>
    </div>
  );
}

/** Each company's own mark, in the colours it asks for. */
const MARK: Record<Social, React.ReactNode> = {
  google: <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" /><path fill="#FBBC05" d="M10.4 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.8-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z" /></svg>,
  microsoft: <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden><path fill="#f25022" d="M0 0h10v10H0z" /><path fill="#7fba00" d="M11 0h10v10H11z" /><path fill="#00a4ef" d="M0 11h10v10H0z" /><path fill="#ffb900" d="M11 11h10v10H11z" /></svg>,
  apple: <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" /></svg>,
};

export default function Login() {
  const { t } = useI18n();
  const { signIn, me, loading } = useSession();
  const router = useRouter();
  const waking = useWake() === 'waking';
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [doneKind, setDoneKind] = useState<null | 'login' | 'forgot'>(null);
  const [shake, setShake] = useState(0);
  const [social, setSocial] = useState<Social[]>([]);
  useEffect(() => setSocial(socialShown()), []);
  const [verify, setVerify] = useState<{ pending: string; email: string } | null>(null);
  const [code, setCode] = useState('');
  const resetToken = useRef('');
  const landed = useRef(false);
  useEffect(() => rememberNextAndRef(), []);

  // On a hosted site, sign-in needs the API address; say which setting is missing instead of failing later.
  const [setupProblem, setSetupProblem] = useState<string | null>(null);
  useEffect(() => {
    if (/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)) return;
    const missing = [!publicEnv('API_URL') && 'ORBIT_API_URL'].filter(Boolean);
    if (missing.length) setSetupProblem(`Sign-in is not set up on this site yet. Add ${missing.join(', ')} in the hosting settings of orbit-web, then redeploy.`);
  }, []);

  // Coming back: "?token=" is the link from a reset email, "?code=" is Google, Microsoft or Apple. Both leave the address bar at once.
  useEffect(() => {
    if (landed.current) return;
    landed.current = true;
    const q = new URLSearchParams(window.location.search);
    const token = q.get('token');
    const back = q.get('code');
    if (token || back || q.get('error')) window.history.replaceState(null, '', '/login');
    if (token) {
      resetToken.current = token;
      setMode('reset');
    } else if (back) {
      const verifier = takeVerifier(q.get('state'));
      if (!verifier) return setError(t('login.social_retry'));
      setBusy(true);
      api<Answer>('/auth/social/finish', { body: { code: back, verifier }, business: false })
        .then(done).catch((e) => setError(said(e as ApiError))).finally(() => setBusy(false));
    } else if (q.get('mode') === 'signup') setMode('signup'); // from the first screen's "Get started"
    if (q.get('error')) setError(t(q.get('error') === 'access_denied' ? 'login.social_cancelled' : 'login.social_retry'));
    else if (q.get('expired')) setError(t('login.session_expired'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Back from Google's page with the browser's Back button: the buttons work again.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => e.persisted && setBusy(false);
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, []);

  useEffect(() => {
    if (!loading && me && mode !== 'reset') router.replace(afterSignIn(me));
  }, [loading, me, mode, router]);

  function switchTo(m: Mode) {
    setMode(m);
    setDoneKind(null);
    setError(null);
    setInfo(null);
  }
  function fail(msg: string) {
    setError(msg);
    setShake((n) => n + 1);
  }

  /** An API problem in the owner's own language, where we have the words for it. */
  function said(e: ApiError): string {
    const key = ({ wrong_password: 'wrong_password', account_exists: 'account_exists', password_weak: 'password_weak', password_upgrade: 'password_upgrade', code_wrong: 'code_wrong', link_expired: 'link_expired', sign_in_expired: 'social_retry' } as Record<string, string>)[e.code];
    return key ? t(`login.${key}`) : e.message;
  }

  async function done(r: Answer) {
    if ('verify' in r) {
      setVerify(r.verify);
      setCode('');
      setError(null);
      setMode('code');
      return;
    }
    const m = await signIn(r.token);
    setPassword('');
    setDoneKind('login');
    router.replace(afterSignIn(m));
  }

  /** One request at a time, with the reason shown when it does not work. */
  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await work();
    } catch (err) {
      fail(said(err as ApiError));
    } finally {
      setBusy(false);
    }
  }
  const ask = async (path: string, body: object) => {
    await wakeServer();
    return api<Answer>(path, { body, business: false });
  };

  function check(): string | null {
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return t('login.email_invalid');
    if (password.length < PASSWORD_MIN) return t('login.password_short');
    return null;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = check();
    if (problem) return fail(problem);
    const addr = email.trim().toLowerCase();
    await attempt(async () => done(await ask(mode === 'signup' ? '/auth/signup' : '/auth/login', { email: addr, password })));
  }

  async function forgot() {
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return fail(t('login.reset_email_first'));
    await attempt(async () => {
      await ask('/auth/forgot', { email: addr });
      // Same answer whether or not the account exists.
      setDoneKind('forgot');
    });
  }

  async function saveNewPassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < PASSWORD_MIN) return setError(t('login.password_short'));
    await attempt(async () => done(await ask('/auth/reset', { token: resetToken.current, password })));
  }

  const sendCode = (digits: string) => attempt(async () => done(await ask('/auth/verify-email', { pending: verify!.pending, code: digits })));
  /** Logging in again makes a fresh code. After Google, Microsoft or Apple there is no password here, so start over. */
  const newCode = () => (password ? attempt(async () => { await done(await ask('/auth/login', { email: verify!.email, password })); setInfo(t('login.code_again')); }) : switchTo('login'));

  const goSocial = (s: Social) => {
    setBusy(true);
    setError(null);
    leaveFor(s).catch((e) => { setBusy(false); fail(said(e as ApiError)); });
  };

  const addr = email.trim().toLowerCase();
  const heading = mode === 'forgot' ? t('login.reset_title') : mode === 'reset' ? t('login.new_password_title') : mode === 'code' ? t('login.check_email') : t('login.welcome');
  const doneCopy = doneKind === 'forgot'
    ? { title: t('login.link_sent'), text: t('login.reset_sent', { email: addr }), cta: t('login.back_to_login') }
    : { title: t('login.welcome_back'), text: t('login.welcome_back_sub'), cta: t('login.open_orbit') };
  const spinner = busy && <span className="op-spin" aria-hidden />;
  const eye = (
    <button type="button" className="lg-eye" onClick={() => setReveal(!reveal)} aria-pressed={reveal} aria-label={reveal ? t('login.hide') : t('login.show')} title={reveal ? t('login.hide_password') : t('login.show_password')}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
        <path d={reveal ? 'M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 8.5 4 9.5 6a12 12 0 0 1-2.6 3.4M6.5 7.6C4.6 8.9 3.2 10.7 2.5 12c1 2 4.5 6 9.5 6 1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2' : 'M2.5 12c1-2 4.5-6 9.5-6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6ZM12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6'} />
      </svg>
    </button>
  );
  const alert = (error || setupProblem) && <p className="u-err lg-err" role="alert">{error ?? setupProblem}</p>;

  const emailField = (
    <Field label={t('login.email_short')}>
      <input id="email" className="u-input" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} aria-label={t('login.email')} placeholder="you@yourshop.in" value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} required />
    </Field>
  );
  const passwordField = (label: string, fresh: boolean) => (
    <Field label={label}>
      <span className="lg-pass">
        <input id="password" className="u-input" type={reveal ? 'text' : 'password'} aria-label={label} autoComplete={fresh ? 'new-password' : 'current-password'} value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} required />
        {eye}
      </span>
    </Field>
  );

  if (doneKind) {
    return (
      <OpenPage foot={doneKind === 'login'
        ? <Btn href={me ? afterSignIn(me) : '/bridge'}>{doneCopy.cta}</Btn>
        : <><Btn onClick={() => switchTo('login')}>{doneCopy.cta}</Btn><Btn kind="text" onClick={() => { setEmail(''); switchTo('login'); }}>{t('login.start_over')}</Btn></>}>
        <div className="op-hero lg-done" data-testid="login-done"><Done /><Title center sub={doneCopy.text}>{doneCopy.title}</Title></div>
      </OpenPage>
    );
  }

  const tabs = mode === 'login' || mode === 'signup';
  return (
    <OpenPage>
      {mode === 'forgot' || mode === 'code' ? <OpenTop onBack={() => switchTo('login')} /> : <OpenTop back="/" />}
      <Title sub={mode === 'forgot' ? t('login.reset_sub') : mode === 'code' ? t('login.code_sent_email', { email: verify?.email ?? '' }) : undefined}>{heading}</Title>

      {mode === 'reset' && (
        <form className="u-stack lg-form" onSubmit={saveNewPassword} noValidate>
          {passwordField(t('login.new_password'), true)}
          <Strength password={password} />
          {alert}
          <Btn type="submit" disabled={busy || !password}>{spinner}{t('login.save_password')}</Btn>
        </form>
      )}

      {mode === 'code' && (
        <form className="u-stack lg-form" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) void sendCode(code); }} noValidate>
          <div key={shake} className={shake ? 'lg-shake' : ''}>
            <Field label={t('login.enter_code')}>
              <input className="u-input lg-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label={t('login.code')} placeholder="000000" value={code} data-testid="email-code"
                onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(v); setError(null); if (v.length === 6 && !busy) void sendCode(v); }} />
            </Field>
          </div>
          {info && <p className="u-okmsg" role="status">{info}</p>}
          {alert}
          <Btn type="submit" disabled={busy || code.length !== 6}>{spinner}{t('login.verify')}</Btn>
          <Btn kind="text" type="button" disabled={busy} onClick={newCode}>{password ? t('login.new_code') : t('login.start_over')}</Btn>
        </form>
      )}

      {mode === 'forgot' && (
        <form className="u-stack lg-form" onSubmit={(e) => { e.preventDefault(); forgot(); }} noValidate>
          {emailField}
          {alert}
          <Btn type="submit" disabled={busy}>{spinner}{t('login.send_link')}</Btn>
        </form>
      )}

      {tabs && (
        <>
          <Seg label={`${t('login.create_account')} / ${t('login.tab_login')}`} value={mode} onChange={switchTo} items={[{ k: 'signup' as Mode, label: t('login.create_account') }, { k: 'login' as Mode, label: t('login.tab_login') }]} />
          <form onSubmit={submit} noValidate className="u-stack lg-form">
            <div key={shake} className={`u-stack lg-form ${shake ? 'lg-shake' : ''}`}>
              {emailField}
              {passwordField(t('login.password'), mode === 'signup')}
            </div>
            {mode === 'signup' && <Strength password={password} />}
            {mode === 'login' && <button type="button" className="u-link tap lg-forgot" onClick={() => switchTo('forgot')}>{t('login.forgot')}</button>}
            {info && <p className="u-okmsg" role="status">{info}</p>}
            {alert}
            <Btn type="submit" className="lg-btn" disabled={busy}>{spinner}{busy && waking ? t('wake.button') : mode === 'signup' ? t('login.create_account') : t('login.log_in')}</Btn>
          </form>
          {social.length > 0 && (
            <>
              <div className="lg-or"><span />{t('login.or')}<span /></div>
              <div className="u-stack lg-social">
                {social.map((s) => <Btn key={s} kind="white" type="button" disabled={busy} onClick={() => goSocial(s)} data-testid={`social-${s}`}>{MARK[s]}{t(`login.${s}`)}</Btn>)}
              </div>
            </>
          )}
          <p className="op-small"><Link href="/terms">{t('login.terms')}</Link></p>
        </>
      )}
    </OpenPage>
  );
}
