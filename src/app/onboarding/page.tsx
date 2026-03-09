'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { signOut } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { createUserProfile } from '@/lib/firestore';

const GRADES = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'NP'] as const;

const PRONOUNS = [
  'he/him',
  'she/her',
  'they/them',
  'xe/xem',
  'ze/zir',
  'fae/faer',
  'ey/em',
  've/ver',
  'per/per',
  'it/its',
  'Prefer not to say',
] as const;

function gradeClass(g: string) {
  if (g.startsWith('A')) return 'grade-a';
  if (g.startsWith('B')) return 'grade-b';
  if (g === 'NP') return 'grade-c';
  return 'grade-c';
}

export default function OnboardingPage() {
  const router = useRouter();
  const { user, profile, loading, refreshProfile } = useAuth();

  const [firstName, setFirstName] = useState('');
  const [lastName,  setLastName]  = useState('');
  const [title,     setTitle]     = useState('');
  const [grade,     setGrade]     = useState('');
  const [error,     setError]     = useState('');
  const [busy,      setBusy]      = useState(false);

  useEffect(() => {
    if (!loading) {
      if (!user) router.replace('/auth');
      else if (profile) router.replace('/');
    }
  }, [user, profile, loading, router]);

  if (loading || !user || profile) return <div className="loading-screen"><div className="spinner" /></div>;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim() || !grade) {
      setError('First name, last name, and grade are required.'); return;
    }
    setBusy(true); setError('');
    try {
      await createUserProfile(user.uid, {
        email: user.email ?? '',
        firstName: firstName.trim(),
        lastName:  lastName.trim(),
        title:     title.trim(),
        grade,
      });
      await refreshProfile();
      router.replace('/');
    } catch {
      setError('Failed to save profile. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', flexDirection: 'column' }}>
      {/* Top bar */}
      <header style={{ height: 60, padding: '0 1.5rem', borderBottom: '1px solid var(--border)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span className="nav-brand sport">SMASHERS <span className="nav-dot" /></span>
        <button className="btn btn-ghost btn-sm" onClick={() => signOut(auth)}>Sign out</button>
      </header>

      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2.5rem 1.25rem' }}>
        <div style={{ width: '100%', maxWidth: 500 }}>
          {/* Header */}
          <div className="anim-fade-up" style={{ marginBottom: '2rem' }}>
            <div className="rainbow-line" style={{ width: 40, marginBottom: '1rem' }} />
            <h1 className="sport" style={{ fontSize: 'clamp(2rem, 6vw, 2.75rem)', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text)', lineHeight: 1.05, marginBottom: '0.5rem' }}>
              Set Up Your Profile
            </h1>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9375rem' }}>
              One time only — your grade is permanent after this.
            </p>
          </div>

          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.125rem' }}>

              {/* Name row */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.875rem' }}>
                <div className="field-group anim-fade-up anim-delay-1">
                  <label className="field-label" htmlFor="fn">First Name</label>
                  <input id="fn" type="text" className="field-input" placeholder="Jane"
                    value={firstName} onChange={e => setFirstName(e.target.value)} disabled={busy} />
                </div>
                <div className="field-group anim-fade-up anim-delay-2">
                  <label className="field-label" htmlFor="ln">Last Name</label>
                  <input id="ln" type="text" className="field-input" placeholder="Doe"
                    value={lastName} onChange={e => setLastName(e.target.value)} disabled={busy} />
                </div>
              </div>

              {/* Pronouns */}
              <div className="field-group anim-fade-up anim-delay-3">
                <label className="field-label" htmlFor="title">
                  Pronouns <span style={{ color: 'var(--text-faint)', fontWeight: 400 }}>(optional)</span>
                </label>
                <select id="title" className="field-input" value={title}
                  onChange={e => setTitle(e.target.value)} disabled={busy}
                  style={{ appearance: 'none', cursor: 'pointer' }}>
                  <option value="">— select pronouns —</option>
                  {PRONOUNS.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              {/* Grade picker */}
              <div className="field-group anim-fade-up anim-delay-4">
                <label className="field-label" htmlFor="grade">Grade — pick one (permanent)</label>
                <select id="grade" className="field-input" value={grade}
                  onChange={e => setGrade(e.target.value)} disabled={busy}
                  style={{ appearance: 'none', cursor: 'pointer' }}>
                  <option value="">— select grade —</option>
                  {GRADES.map(g => (
                    <option key={g} value={g}>{g === 'NP' ? 'NP (For New Player)' : g}</option>
                  ))}
                </select>
              </div>

              {/* Signed in as */}
              <div className="anim-fade-up anim-delay-5" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '0.875rem 1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <p className="mono" style={{ fontSize: '0.625rem', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '0.2rem' }}>Signed in as</p>
                  <p style={{ color: 'var(--text)', fontSize: '0.9rem' }}>{user.email}</p>
                </div>
                <span className="mono" style={{ fontSize: '0.6875rem', color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  {user.providerData[0]?.providerId === 'google.com' ? 'Google' : 'Email'}
                </span>
              </div>

              {error && <p className="msg-error anim-fade-up">{error}</p>}

              <button type="submit" className="btn btn-primary btn-full anim-fade-up anim-delay-6"
                disabled={busy || !grade} style={{ marginTop: '0.25rem', height: 48 }}>
                {busy && <div className="spinner" style={{ borderTopColor: '#0d0f1a', borderColor: 'rgba(13,15,26,0.3)' }} />}
                {busy ? 'Saving…' : 'Complete Setup →'}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
