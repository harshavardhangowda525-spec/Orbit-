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
import { usePageVisible } from '@/lib/motion';
import Link from 'next/link';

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
  const color = ['#D5D6DC', '#D9480F', '#E0A100', '#1E9E5A', '#1E9E5A'][score];
  return (
    <div className="lg-strength" aria-live="polite" data-score={score}>
      <div className="lg-bars">{[1, 2, 3, 4].map((i) => <span key={i} style={{ background: score >= i ? color : 'rgba(11,11,15,.1)' }} />)}</div>
      <div className="lg-strength-t" style={{ color: score ? color : '#6C6C74' }}>{t(`login.strength4.${score}`)}</div>
    </div>
  );
}

const LOGO = (
  <svg width="44" height="44" viewBox="0 0 26 26" aria-hidden>
    <circle cx="13" cy="13" r="10" fill="none" stroke="#0B0B0F" strokeWidth="1.2" opacity=".2" />
    <circle cx="13" cy="13" r="4.6" fill="#0A64FF" />
    <circle cx="21.6" cy="8" r="2.4" fill="#F26B1D" />
  </svg>
);

export default function Login() {
  const { t, lang, setLang, languages } = useI18n();
  const { signIn, me, loading } = useSession();
  const router = useRouter();
  const visible = usePageVisible();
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
    else if (q.get('mode') === 'signup') setMode('signup'); // from the Welcome slides' "Get started"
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
  const heading = mode === 'signup' ? t('login.signup_heading') : mode === 'forgot' ? t('login.locked_title') : mode === 'reset' ? t('login.new_password_title') : t('login.welcome');
  const tagline = mode === 'forgot' ? t('login.locked_sub') : t('login.crew_waiting');
  const doneCopy = doneKind === 'signup'
    ? { title: t('login.check_email'), text: t('login.confirm_sent', { email: addr }), cta: t('login.back_to_login') }
    : doneKind === 'forgot'
      ? { title: t('login.link_sent'), text: t('login.reset_sent', { email: addr }), cta: t('login.back_to_login') }
      : { title: t('login.welcome_back'), text: t('login.welcome_back_sub'), cta: t('login.open_orbit') };
  const spinner = busy && <span className="lg-spin" aria-hidden />;
  const eye = (
    <button type="button" className="lg-eye" onClick={() => setReveal(!reveal)} aria-pressed={reveal} aria-label={reveal ? t('login.hide') : t('login.show')} title={reveal ? t('login.hide_password') : t('login.show_password')}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
        <path d={reveal ? 'M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 8.5 4 9.5 6a12 12 0 0 1-2.6 3.4M6.5 7.6C4.6 8.9 3.2 10.7 2.5 12c1 2 4.5 6 9.5 6 1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2' : 'M2.5 12c1-2 4.5-6 9.5-6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6ZM12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6'} />
      </svg>
    </button>
  );
  const alert = (error || setupProblem) && <p className="lg-err" role="alert">{error ?? setupProblem}</p>;

  return (
    <main className={`lg ${visible ? '' : 'paused'}`}>
      <i className="lg-blob b1" aria-hidden /><i className="lg-blob b2" aria-hidden /><i className="lg-blob b3" aria-hidden />
      <div className="lg-col">
        <div className="lg-top">
          <Link href="/" className="lg-round" aria-label={t('login.back')}>
            <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden><path d="M8 2 2 8l6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </Link>
          <label className="lg-lang">
            <span>{languages.find((l) => l.code === lang)?.nativeName}</span>
            <select aria-label={t('common.language')} value={lang} onChange={(e) => setLang(e.target.value)}>
              {languages.map((l) => <option key={l.code} value={l.code}>{l.nativeName}</option>)}
            </select>
          </label>
        </div>

        <div className="lg-head" key={mode}>
          {LOGO}
          <h1>{doneKind ? doneCopy.title : heading}</h1>
          {!doneKind && <p>{tagline}</p>}
        </div>

        <section className="lg-card">
          {doneKind ? (
            <div className="lg-in lg-done" data-testid="login-done">
              <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden><circle cx="32" cy="32" r="30" fill="#1E9E5A" /><path className="lg-chk" d="M20 33l8 8 16-17" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <h2>{doneCopy.title}</h2>
              <p>{doneCopy.text}</p>
              {doneKind === 'login'
                ? <Link className="lg-btn" href={me ? afterSignIn(me) : '/bridge'}>{doneCopy.cta}</Link>
                : <button className="lg-btn" onClick={() => switchTo('login')}>{doneCopy.cta}</button>}
              {doneKind !== 'login' && <button className="lg-link" onClick={() => { setEmail(''); switchTo(doneKind === 'signup' ? 'signup' : 'login'); }}>{t('login.start_over')}</button>}
            </div>
          ) : mode === 'reset' ? (
            <form className="lg-in" onSubmit={saveNewPassword} noValidate>
              <label className="lg-fld row">
                <span className="lg-fld-main">
                  <span className="lg-fld-l">{t('login.new_password')}</span>
                  <input type={reveal ? 'text' : 'password'} autoComplete="new-password" aria-label={t('login.new_password')} placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} />
                </span>
                {eye}
              </label>
              <Strength password={password} />
              {alert}
              <button className="lg-btn" disabled={busy || !password}>{spinner}{t('login.save_password')}</button>
            </form>
          ) : mode === 'forgot' ? (
            <form className="lg-in" onSubmit={(e) => { e.preventDefault(); forgot(); }} noValidate>
              <h2 className="lg-h2">{t('login.reset_title')}</h2>
              <p className="lg-p">{t('login.reset_sub')}</p>
              <label className="lg-fld">
                <span className="lg-fld-l">{t('login.email_short')}</span>
                <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} aria-label={t('login.email')} placeholder="you@yourshop.in" value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} />
              </label>
              {alert}
              <button className="lg-btn" disabled={busy}>{spinner}{t('login.send_link')}</button>
              <button type="button" className="lg-link" onClick={() => switchTo('login')}>{t('login.back_to_login')}</button>
            </form>
          ) : (
            <>
              <div className="lg-tabs" role="tablist" aria-label={`${t('login.tab_login')} / ${t('login.create_account')}`}>
                <span className="lg-tab-pill" aria-hidden style={{ transform: mode === 'signup' ? 'translateX(100%)' : 'none' }} />
                <button role="tab" aria-selected={mode === 'login'} onClick={() => switchTo('login')}>{t('login.tab_login')}</button>
                <button role="tab" aria-selected={mode === 'signup'} onClick={() => switchTo('signup')}>{t('login.create_account')}</button>
              </div>
              {showGoogle && (
                <>
                  <button
                    className="lg-google"
                    onClick={async () => {
                      const { error: e2 } = await sb!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/login` } });
                      if (e2) fail(t('login.google_failed'));
                    }}
                  >
                    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" /><path fill="#FBBC05" d="M10.4 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.8-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z" /></svg>
                    {t('login.google')}
                  </button>
                  <div className="lg-or"><span />{t('login.or_email')}<span /></div>
                </>
              )}
              <form onSubmit={submit} noValidate className={showGoogle ? '' : 'lg-gap'}>
                <div key={shake} className={shake ? 'lg-shake' : ''}>
                  <label className="lg-fld">
                    <span className="lg-fld-l">{t('login.email_short')}</span>
                    <input id="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} aria-label={t('login.email')} placeholder="you@yourshop.in" value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} required />
                  </label>
                  <label className="lg-fld row">
                    <span className="lg-fld-main">
                      <span className="lg-fld-l">{t('login.password')}</span>
                      <input id="password" type={reveal ? 'text' : 'password'} aria-label={t('login.password')} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder="••••••••" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} required />
                    </span>
                    {eye}
                  </label>
                </div>
                {mode === 'signup' && <Strength password={password} />}
                {info && <p className="lg-info" role="status">{info}</p>}
                {alert}
                <button className="lg-btn" disabled={busy}>{spinner}{busy && waking ? t('wake.button') : mode === 'signup' ? t('login.create_account') : t('login.log_in')}</button>
              </form>
              {mode === 'login' && sb && <button className="lg-link" onClick={() => switchTo('forgot')}>{t('login.forgot')}</button>}
            </>
          )}
        </section>
        <p className="lg-terms"><Link href="/terms">{t('login.terms')}</Link></p>
      </div>
    </main>
  );
}
