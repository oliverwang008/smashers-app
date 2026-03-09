'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { signOut, sendPasswordResetEmail, EmailAuthProvider } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { updateUserProfile } from '@/lib/firestore';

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

function gradeClass(g?: string) {
  if (!g) return 'grade-c';
  if (g.startsWith('A')) return 'grade-a';
  if (g.startsWith('B')) return 'grade-b';
  return 'grade-c';
}

function initials(first: string, last: string) {
  return `${first[0] ?? ''}${last[0] ?? ''}`.toUpperCase();
}

export default function ProfilePage() {
  const router = useRouter();
  const { user, profile, loading, refreshProfile } = useAuth();

  const [firstName, setFirstName] = useState('');
  const [lastName,  setLastName]  = useState('');
  const [title,     setTitle]     = useState('');
  const [saving,    setSaving]    = useState(false);
  const [saveMsg,   setSaveMsg]   = useState<{ ok: boolean; text: string } | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [resetErr,  setResetErr]  = useState('');

  useEffect(() => {
    if (!loading) {
      if (!user) router.replace('/auth');
      else if (!profile) router.replace('/onboarding');
    }
  }, [user, profile, loading, router]);

  useEffect(() => {
    if (profile) {
      setFirstName(profile.firstName);
      setLastName(profile.lastName);
      setTitle(profile.title);
    }
  }, [profile]);

  if (loading || !user || !profile) return <div className="loading-screen"><div className="spinner" /></div>;

  const isDirty =
    firstName.trim() !== profile.firstName ||
    lastName.trim()  !== profile.lastName  ||
    title.trim()     !== profile.title;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!isDirty) return;
    if (!firstName.trim() || !lastName.trim()) {
      setSaveMsg({ ok: false, text: 'First name and last name are required.' }); return;
    }
    setSaving(true); setSaveMsg(null);
    try {
      await updateUserProfile(user.uid, { firstName: firstName.trim(), lastName: lastName.trim(), title: title.trim() });
      await refreshProfile();
      setSaveMsg({ ok: true, text: 'Profile updated!' });
    } catch {
      setSaveMsg({ ok: false, text: 'Failed to update. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const isEmailUser = user.providerData.some(p => p.providerId === EmailAuthProvider.PROVIDER_ID);

  const handleReset = async () => {
    if (!user.email) return;
    setResetErr(''); setResetSent(false);
    try { await sendPasswordResetEmail(auth, user.email); setResetSent(true); }
    catch { setResetErr('Failed to send reset email.'); }
  };

  const liveInitials = initials(firstName || profile.firstName, lastName || profile.lastName);

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      {/* Nav */}
      <nav className="nav">
        <Link href="/" className="nav-brand sport" style={{ textDecoration: 'none' }}>
          SMASHERS <span className="nav-dot" />
        </Link>
        <div className="nav-actions">
          <Link href="/" className="btn btn-ghost btn-sm">← Directory</Link>
          <button className="btn btn-ghost btn-sm" onClick={() => signOut(auth)}>Sign out</button>
        </div>
      </nav>
      <div className="rainbow-line" />

      {/* Profile hero */}
      <div style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)', padding: '2rem 1.5rem' }}>
        <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          <div className="avatar avatar-lg anim-fade-up">
            {liveInitials}
          </div>
          <div className="anim-fade-up anim-delay-1">
            <p className="mono" style={{ fontSize: '0.625rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
              Your Profile
            </p>
            <h1 className="sport" style={{ fontSize: 'clamp(1.75rem, 5vw, 2.5rem)', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text)', lineHeight: 1 }}>
              {firstName || profile.firstName} {lastName || profile.lastName}
            </h1>
            <p style={{ color: 'var(--text-muted)', marginTop: '0.25rem', fontSize: '0.9375rem' }}>
              {title || profile.title}
            </p>
          </div>
        </div>
      </div>

      {/* Content */}
      <main style={{ maxWidth: 720, margin: '0 auto', padding: '2rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

        {/* Edit form */}
        <form onSubmit={handleSave}>
          <div className="card anim-fade-up" style={{ padding: '1.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
              <p className="sport" style={{ fontSize: '1.125rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text)' }}>
                Edit Info
              </p>
              {isDirty && (
                <span className="mono" style={{ fontSize: '0.5625rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--cyan)', background: 'rgba(56,189,248,0.1)', border: '1px solid rgba(56,189,248,0.25)', borderRadius: 5, padding: '0.2rem 0.5rem' }}>
                  Unsaved
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.125rem' }}>
              {/* Name */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.875rem' }}>
                <div className="field-group">
                  <label className="field-label" htmlFor="fn">First Name</label>
                  <input id="fn" type="text" className="field-input" value={firstName}
                    onChange={e => { setFirstName(e.target.value); setSaveMsg(null); }} disabled={saving} />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="ln">Last Name</label>
                  <input id="ln" type="text" className="field-input" value={lastName}
                    onChange={e => { setLastName(e.target.value); setSaveMsg(null); }} disabled={saving} />
                </div>
              </div>

              {/* Pronouns */}
              <div className="field-group">
                <label className="field-label" htmlFor="ttl">
                  Pronouns <span style={{ color: 'var(--text-faint)', fontWeight: 400 }}>(optional)</span>
                </label>
                <select id="ttl" className="field-input" value={title}
                  onChange={e => { setTitle(e.target.value); setSaveMsg(null); }} disabled={saving}
                  style={{ appearance: 'none', cursor: 'pointer' }}>
                  <option value="">— none —</option>
                  {PRONOUNS.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              {/* Locked */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.875rem' }}>
                <div className="field-group">
                  <label className="field-label">Grade <span style={{ color: 'var(--text-faint)' }}>(locked)</span></label>
                  <div style={{ display: 'flex', alignItems: 'center', height: 44, paddingLeft: '0.875rem', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, opacity: 0.55 }}>
                    <span className={`grade-badge ${gradeClass(profile.grade)}`}>{profile.grade}</span>
                  </div>
                </div>
                <div className="field-group">
                  <label className="field-label">Email <span style={{ color: 'var(--text-faint)' }}>(locked)</span></label>
                  <input type="email" className="field-input" value={user.email ?? ''} disabled />
                </div>
              </div>

              {saveMsg && (
                <p className={saveMsg.ok ? 'msg-success' : 'msg-error'}>{saveMsg.text}</p>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" disabled={saving || !isDirty} style={{ minWidth: 140 }}>
                  {saving && <div className="spinner" style={{ borderTopColor: '#0d0f1a', borderColor: 'rgba(13,15,26,0.3)' }} />}
                  {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </form>

        {/* Account info */}
        <div className="card anim-fade-up anim-delay-1" style={{ padding: '1.75rem' }}>
          <p className="sport" style={{ fontSize: '1.125rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text)', marginBottom: '1.25rem' }}>
            Account
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-start' }}>

            {/* Grade stat */}
            <div style={{ flex: '1 1 140px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '1rem' }}>
              <p className="mono" style={{ fontSize: '0.6rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>Grade</p>
              <span className={`grade-badge ${gradeClass(profile.grade)}`} style={{ fontSize: '1.25rem', padding: '0.25rem 0.75rem' }}>
                {profile.grade}
              </span>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-faint)', marginTop: '0.5rem' }}>Permanent</p>
            </div>

            {/* Provider */}
            <div style={{ flex: '1 1 140px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '1rem' }}>
              <p className="mono" style={{ fontSize: '0.6rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>Sign-in</p>
              <p style={{ color: 'var(--text)', fontWeight: 500 }}>
                {user.providerData[0]?.providerId === 'google.com' ? 'Google' : 'Email'}
              </p>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-faint)', marginTop: '0.375rem', wordBreak: 'break-all' }}>{user.email}</p>
            </div>

            {/* Password reset */}
            {isEmailUser && (
              <div style={{ flex: '1 1 140px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '1rem' }}>
                <p className="mono" style={{ fontSize: '0.6rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>Password</p>
                {resetSent && <p className="msg-success" style={{ marginBottom: '0.5rem', fontSize: '0.8125rem' }}>Reset email sent!</p>}
                {resetErr  && <p className="msg-error"   style={{ marginBottom: '0.5rem', fontSize: '0.8125rem' }}>{resetErr}</p>}
                <button className="btn btn-outline btn-sm btn-full" onClick={handleReset}>
                  Reset Password
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Sign out */}
        <div className="anim-fade-up anim-delay-2">
          <button className="btn btn-danger btn-full" onClick={() => signOut(auth)}>
            Sign Out
          </button>
        </div>

      </main>
    </div>
  );
}
