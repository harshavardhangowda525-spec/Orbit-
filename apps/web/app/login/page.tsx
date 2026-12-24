'use client';

import './login.css';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError, session } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { homeFor, useSession } from '@/lib/session';
import { useWake, wakeServer } from '@/lib/wake';
import { getSupabase } from '@/lib/supabase';
import { publicEnv } from '@/lib/env';
import Link from 'next/link';
import { Btn, Field, Seg } from '@/components/ui/Ui';
import { Done, OpenPage, OpenTop, Title } from '@/components/ui/Open';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PASSWORD_MIN = 8;

type Mode = 'login' | 'signup' | 'forgot' | 'reset';

/**
 * Log in or sign up with email + password, or with Google.
 * Hosted: Supabase Auth (it emails the confirmation and reset links).
 * Local development: Orbit's own API.
 */
/** Where to go after signing in: a team invite being accepted, else the usual home. Kept across the Google redirect. */
function afterSignIn(m: Parameters<typeof homeFor>[0]) {
  let next: string | null = null;
  try { next = sessionStorage.getItem('orbit.next'); } catch { /* private mode */ }
  return next && (/^\/join\/[A-Za-z0-9_-]{20,40}$/.test(next) || /^\/link\?c=[A-Z0-9]{6}$/.test(next)) ? next : homeFor(m);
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
  const [doneKind, setDoneKind] = useState<null | 'login' | 'signup' | 'forgot'>(null);
  const [shake, setShake] = useState(0);
  const [sb, setSb] = useState<ReturnType<typeof getSupabase>>(null);
  useEffect(() => setSb(getSupabase()), []);
  useEffect(() => rememberNextAndRef(), []);
  const showGoogle = !!sb && publicEnv('AUTH_GOOGLE') !== 'false';

  // On a hosted site, sign-in needs Supabase and the API address; say which setting is missing instead of failing later.
  const [setupProblem, setSetupProblem] = useState<string | null>(null);
  useEffect(() => {
    if (/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)) return;
    const missing = [!publicEnv('SUPABASE_URL') && 'SUPABASE_URL', !publicEnv('SUPABASE_ANON_KEY') && 'SUPABASE_ANON_KEY', !publicEnv('API_URL') && 'ORBIT_API_URL'].filter(Boolean);
    if (missing.length) setSetupProblem(`Sign-in is not set up on this site yet. Add ${missing.join(', ')} in Render (orbit-web → Environment), then redeploy.`);
  }, []);

  // Coming back from an email link: "?reset=1" opens the new-password form; an expired link says so.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const h = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (q.get('reset') === '1') setMode('reset');
    else if (q.get('mode') === 'signup') setMode('signup'); // from the first screen's "Get started"
    if (q.get('error') || h.get('error')) setError(t('login.link_expired'));
    else if (q.get('expired')) setError(t('login.session_expired'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loading && me && mode !== 'reset') router.replace(afterSignIn(me));
  }, [loading, me, mode, router]);

  // Back from Google (or an email link) with a Supabase session, but Orbit did not accept it: show why instead of a silent loop.
  useEffect(() => {
    if (loading || me || mode === 'reset' || !sb) return;
    let gone = false;
    sb.auth.getSession().then(async ({ data }) => {
      if (gone || !data.session) return;
      session.setToken(data.session.access_token);
      try {
        await api('/auth/me', { business: false });
        await signIn(data.session.access_token).then((m) => m && router.replace(afterSignIn(m)));
      } catch (err) {
        if (!gone) setError((err as ApiError).message);
      }
    });
    return () => {
      gone = true;
    };
  }, [loading, me, mode, sb, signIn, router]);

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

  async function done(token: string) {
    // Ask the API first, so a reason such as "confirm your email first" is shown here.
    session.setToken(token);
    await api('/auth/me', { business: false });
    const m = await signIn(token);
    setDoneKind('login');
    router.replace(afterSignIn(m));
  }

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
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (sb) {
        if (mode === 'signup') {
          const { data, error: e2 } = await sb.auth.signUp({ email: addr, password, options: { emailRedirectTo: `${window.location.origin}/login` } });
          if (e2) throw new Error(e2.status === 429 ? t('login.wait_minute') : /registered|exists/i.test(e2.message) ? t('login.account_exists') : e2.message);
          if (data.session) return await done(data.session.access_token);
          // Email confirmation is on: Supabase sent a link.
          setDoneKind('signup');
          setPassword('');
          return;
        }
        const { data, error: e2 } = await sb.auth.signInWithPassword({ email: addr, password });
        if (e2) {
          if (/confirm/i.test(e2.message)) throw new Error(t('login.not_confirmed'));
          throw new Error(e2.status === 429 ? t('login.wait_minute') : t('login.wrong_password'));
        }
        return await done(data.session!.access_token);
      }
      await wakeServer();
      const r = await api<{ token: string }>(mode === 'signup' ? '/auth/signup' : '/auth/login', { body: { email: addr, password }, business: false });
      await done(r.token);
    } catch (err) {
      const e2 = err as ApiError;
      fail(e2.code === 'wrong_password' ? t('login.wrong_password') : e2.code === 'account_exists' ? t('login.account_exists') : e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return fail(t('login.reset_email_first'));
    setError(null);
    setBusy(true);
    const { error: e2 } = await sb!.auth.resetPasswordForEmail(addr, { redirectTo: `${window.location.origin}/login?reset=1` }).finally(() => setBusy(false));
    if (e2?.status === 429) return fail(t('login.wait_minute'));
    // Same answer whether or not the account exists.
    setDoneKind('forgot');
  }

  async function saveNewPassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < PASSWORD_MIN) return setError(t('login.password_short'));
    setBusy(true);
    setError(null);
    try {
      const { data, error: e2 } = await sb!.auth.updateUser({ password });
      if (e2) throw new Error(/session/i.test(e2.message) ? t('login.link_expired') : e2.message);
      const { data: s } = await sb!.auth.getSession();
      window.history.replaceState(null, '', '/login');
      if (s.session && data.user) await done(s.session.access_token);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const addr = email.trim().toLowerCase();
  const heading = mode === 'forgot' ? t('login.reset_title') : mode === 'reset' ? t('login.new_password_title') : t('login.welcome');
  const doneCopy = doneKind === 'signup'
    ? { title: t('login.check_email'), text: t('login.confirm_sent', { email: addr }), cta: t('login.back_to_login') }
    : doneKind === 'forgot'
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
        : <><Btn onClick={() => switchTo('login')}>{doneCopy.cta}</Btn><Btn kind="text" onClick={() => { setEmail(''); switchTo(doneKind === 'signup' ? 'signup' : 'login'); }}>{t('login.start_over')}</Btn></>}>
        <div className="op-hero lg-done" data-testid="login-done"><Done /><Title center sub={doneCopy.text}>{doneCopy.title}</Title></div>
      </OpenPage>
    );
  }

  const tabs = mode === 'login' || mode === 'signup';
  return (
    <OpenPage>
      {mode === 'forgot' ? <OpenTop onBack={() => switchTo('login')} /> : <OpenTop back="/" />}
      <Title sub={mode === 'forgot' ? t('login.reset_sub') : undefined}>{heading}</Title>

      {mode === 'reset' && (
        <form className="u-stack lg-form" onSubmit={saveNewPassword} noValidate>
          {passwordField(t('login.new_password'), true)}
          <Strength password={password} />
          {alert}
          <Btn type="submit" disabled={busy || !password}>{spinner}{t('login.save_password')}</Btn>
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
            {mode === 'login' && sb && <button type="button" className="u-link tap lg-forgot" onClick={() => switchTo('forgot')}>{t('login.forgot')}</button>}
            {info && <p className="u-okmsg" role="status">{info}</p>}
            {alert}
            <Btn type="submit" className="lg-btn" disabled={busy}>{spinner}{busy && waking ? t('wake.button') : mode === 'signup' ? t('login.create_account') : t('login.log_in')}</Btn>
          </form>
          {showGoogle && (
            <>
              <div className="lg-or"><span />{t('login.or')}<span /></div>
              <Btn kind="white" onClick={async () => {
                const { error: e2 } = await sb!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/login` } });
                if (e2) fail(t('login.google_failed'));
              }}>
                <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" /><path fill="#FBBC05" d="M10.4 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.8-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z" /></svg>
                {t('login.google')}
              </Btn>
            </>
          )}
          <p className="op-small"><Link href="/terms">{t('login.terms')}</Link></p>
        </>
      )}
    </OpenPage>
  );
}
