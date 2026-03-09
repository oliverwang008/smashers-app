'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';

type Mode = 'signin' | 'signup' | 'reset';

const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
    <path d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 01-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4"/>
    <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z" fill="#34A853"/>
    <path d="M3.964 10.71A5.41 5.41 0 013.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" fill="#FBBC05"/>
    <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335"/>
  </svg>
);

export default function AuthPage() {
  const router = useRouter();
  const { user, profile, loading } = useAuth();

  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace(profile ? '/' : '/onboarding');
  }, [user, profile, loading, router]);

  if (loading || user) return <div className="loading-screen"><div className="spinner" /></div>;

  const clear = () => { setError(''); setSuccess(''); };

  const switchMode = (next: Mode) => { clear(); setPassword(''); setConfirm(''); setMode(next); };

  const handleGoogle = async () => {
    setBusy(true); clear();
    try { await signInWithPopup(auth, new GoogleAuthProvider()); }
    catch (e) { setError(firebaseError(e)); setBusy(false); }
  };

  const handleEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    if (mode === 'signup' && password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true); clear();
    try {
      if (mode === 'signup') await createUserWithEmailAndPassword(auth, email, password);
      else await signInWithEmailAndPassword(auth, email, password);
    } catch (e) { setError(firebaseError(e)); setBusy(false); }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!email) { setError('Enter your email first.'); return; }
    setBusy(true); clear();
    try { await sendPasswordResetEmail(auth, email); setSuccess('Reset link sent — check your inbox.'); }
    catch (e) { setError(firebaseError(e)); }
    finally { setBusy(false); }
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--bg)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '2rem 1.25rem',
    }}>
      {/* Brand */}
      <div className="anim-fade-up" style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
        <h1 className="sport" style={{
          fontSize: 'clamp(3rem, 10vw, 5rem)',
          fontWeight: 800,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: 'var(--text)',
          lineHeight: 1,
          marginBottom: '0.75rem',
        }}>
          Smashers
        </h1>
        <div className="rainbow-line" style={{ width: 120, margin: '0 auto 0.875rem' }} />
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9375rem' }}>
          Member directory · Grades · Profiles
        </p>
      </div>

      {/* Card */}
      <div className="card anim-fade-up anim-delay-1" style={{ width: '100%', maxWidth: 420, padding: '2rem' }}>

        {/* Mode switcher tabs — only for sign in / sign up */}
        {mode !== 'reset' && (
          <div className="auth-tabs" style={{ marginBottom: '1.75rem' }}>
            <button className={`auth-tab ${mode === 'signin' ? 'active' : ''}`} onClick={() => switchMode('signin')}>
              Sign In
            </button>
            <button className={`auth-tab ${mode === 'signup' ? 'active' : ''}`} onClick={() => switchMode('signup')}>
              Sign Up
            </button>
          </div>
        )}

        {/* Reset header */}
        {mode === 'reset' && (
          <div style={{ marginBottom: '1.5rem' }}>
            <p className="sport" style={{ fontSize: '1.625rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text)', marginBottom: '0.25rem' }}>
              Reset Password
            </p>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>
              Enter your email and we&apos;ll send a reset link.
            </p>
          </div>
        )}

        {/* Google */}
        {mode !== 'reset' && (
          <>
            <button className="btn btn-google btn-full" onClick={handleGoogle} disabled={busy} style={{ marginBottom: '1.25rem' }}>
              {busy ? <div className="spinner" /> : <GoogleIcon />}
              Continue with Google
            </button>
            <div className="divider" style={{ marginBottom: '1.25rem' }}>or</div>
          </>
        )}

        {/* Form */}
        <form onSubmit={mode === 'reset' ? handleReset : handleEmail}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>

            <div className="field-group">
              <label className="field-label" htmlFor="email">Email</label>
              <input id="email" type="email" className="field-input" placeholder="you@example.com"
                value={email} onChange={e => setEmail(e.target.value)} required disabled={busy} />
            </div>

            {mode !== 'reset' && (
              <div className="field-group">
                <label className="field-label" htmlFor="password">Password</label>
                <input id="password" type="password" className="field-input" placeholder="••••••••"
                  value={password} onChange={e => setPassword(e.target.value)} required disabled={busy} minLength={6} />
              </div>
            )}

            {mode === 'signup' && (
              <div className="field-group">
                <label className="field-label" htmlFor="confirm">Confirm Password</label>
                <input id="confirm" type="password" className="field-input" placeholder="••••••••"
                  value={confirm} onChange={e => setConfirm(e.target.value)} required disabled={busy} />
              </div>
            )}

            {error   && <p className="msg-error">{error}</p>}
            {success && <p className="msg-success">{success}</p>}

            <button type="submit" className="btn btn-primary btn-full" disabled={busy} style={{ marginTop: '0.25rem' }}>
              {busy && <div className="spinner" style={{ borderTopColor: '#0d0f1a', borderColor: 'rgba(13,15,26,0.3)' }} />}
              {mode === 'signin' ? 'Sign In' : mode === 'signup' ? 'Create Account' : 'Send Reset Link'}
            </button>
          </div>
        </form>

        {/* Footer */}
        <div style={{ marginTop: '1.25rem', textAlign: 'center' }}>
          {mode === 'signin' && (
            <button onClick={() => switchMode('reset')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
              Forgot password?
            </button>
          )}
          {mode === 'reset' && (
            <button onClick={() => switchMode('signin')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cyan)', fontSize: '0.875rem', fontWeight: 500 }}>
              ← Back to sign in
            </button>
          )}
        </div>
      </div>

      {/* Pride footer tag */}
      <p className="anim-fade-up anim-delay-2" style={{ marginTop: '2rem', color: 'var(--text-faint)', fontSize: '0.8125rem', textAlign: 'center' }}>
        Everyone is welcome here 🏳️‍🌈
      </p>
    </div>
  );
}

function firebaseError(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const m: Record<string, string> = {
      'auth/invalid-credential':     'Invalid email or password.',
      'auth/user-not-found':         'No account with that email.',
      'auth/wrong-password':         'Incorrect password.',
      'auth/email-already-in-use':   'That email is already registered.',
      'auth/weak-password':          'Password must be at least 6 characters.',
      'auth/invalid-email':          'Invalid email address.',
      'auth/too-many-requests':      'Too many attempts — try again later.',
      'auth/popup-closed-by-user':   'Sign-in popup was closed.',
      'auth/network-request-failed': 'Network error — check your connection.',
    };
    return m[(err as { code: string }).code] ?? 'Something went wrong.';
  }
  return 'Something went wrong.';
}
