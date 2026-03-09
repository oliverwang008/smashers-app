'use client';

import { useState } from 'react';
import Link from 'next/link';
import { collection, doc, updateDoc, getDocs } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { saveUserPositions, initCourts } from '@/lib/firestore';

export default function SeedUsersPage() {
  const { user } = useAuth();

  const [busy,    setBusy]    = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error,   setError]   = useState<string | null>(null);

  const [busyPos,    setBusyPos]    = useState(false);
  const [messagePos, setMessagePos] = useState<string | null>(null);
  const [errorPos,   setErrorPos]   = useState<string | null>(null);

  const [busyCourts,    setBusyCourts]    = useState(false);
  const [messageCourts, setMessageCourts] = useState<string | null>(null);
  const [errorCourts,   setErrorCourts]   = useState<string | null>(null);

  const handleRename = async () => {
    setBusy(true);
    setMessage(null);
    setError(null);

    try {
      const snap = await getDocs(collection(db, 'users'));
      const targets = snap.docs
        .filter(d => d.id !== user?.uid)
        .slice(0, 100);

      let count = 0;
      for (const userDoc of targets) {
        count++;
        const paddedNum = String(count).padStart(3, '0');
        await updateDoc(doc(db, 'users', userDoc.id), { firstName: paddedNum });
        setMessage(`Renaming… (${count} / ${targets.length})`);
      }

      setMessage(`Done — renamed ${targets.length} users.`);
    } catch (err) {
      console.error('Error renaming users', err);
      setError('Failed to rename users. Check your Firestore rules.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetPositions = async () => {
    setBusyPos(true);
    setMessagePos(null);
    setErrorPos(null);

    try {
      const snap = await getDocs(collection(db, 'users'));
      const users = snap.docs.map(d => ({ uid: d.id }));

      // Fisher-Yates shuffle for a random order
      for (let i = users.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [users[i], users[j]] = [users[j], users[i]];
      }

      // Assign each user a "yet to come" position (30000 + shuffled index)
      const positions: Record<string, number> = {};
      users.forEach((u, i) => { positions[u.uid] = 30000 + i; });
      await saveUserPositions(positions);

      setMessagePos(`Done — ${users.length} players placed in random order, courts & queues cleared.`);
    } catch (err) {
      console.error(err);
      setErrorPos('Failed to set positions. Check your Firestore rules.');
    } finally {
      setBusyPos(false);
    }
  };

  const handleInitCourts = async () => {
    setBusyCourts(true);
    setMessageCourts(null);
    setErrorCourts(null);
    try {
      await initCourts(12);
      setMessageCourts('12 court records created in Firestore with status "open".');
    } catch (err) {
      console.error(err);
      setErrorCourts('Failed to initialise courts. Check your Firestore rules.');
    } finally {
      setBusyCourts(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      <nav className="nav">
        <Link href="/" className="nav-brand sport" style={{ textDecoration: 'none' }}>
          SMASHERS <span className="nav-dot" />
        </Link>
        <div className="nav-actions">
          <Link href="/" className="btn btn-ghost btn-sm">
            ← Directory
          </Link>
        </div>
      </nav>

      <div className="rainbow-line" />

      <main
        style={{
          maxWidth: 720,
          margin: '0 auto',
          padding: '2rem 1.5rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.5rem',
        }}
      >
        <div className="card anim-fade-up" style={{ padding: '1.75rem' }}>
          <h1
            className="sport"
            style={{
              fontSize: '1.6rem',
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              marginBottom: '0.75rem',
            }}
          >
            Rename Test Users
          </h1>
          <p style={{ fontSize: '0.95rem', color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
            Updates the first name of up to 100 users (excluding you) to sequential numbers
            — <code>001</code>, <code>002</code>, … <code>100</code> — one at a time.
          </p>

          {user && (
            <p
              className="mono"
              style={{
                fontSize: '0.7rem',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: 'var(--text-faint)',
                marginBottom: '1rem',
              }}
            >
              Signed in as {user.email ?? user.uid}
            </p>
          )}

          {error && <p className="msg-error" style={{ marginBottom: '0.75rem' }}>{error}</p>}
          {message && <p className="msg-success" style={{ marginBottom: '0.75rem' }}>{message}</p>}

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleRename}
            disabled={busy}
            style={{ minWidth: 220 }}
          >
            {busy ? 'Renaming…' : 'Rename 100 Test Users'}
          </button>

          <p style={{ marginTop: '1rem', fontSize: '0.8rem', color: 'var(--text-faint)' }}>
            Only updates <code>firstName</code>. Other fields are left unchanged.
          </p>
        </div>

        {/* ── Set Default Positions ── */}
        <div className="card anim-fade-up" style={{ padding: '1.75rem' }}>
          <h2
            className="sport"
            style={{
              fontSize: '1.3rem',
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              marginBottom: '0.75rem',
            }}
          >
            Set Default Player Positions
          </h2>
          <p style={{ fontSize: '0.95rem', color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            Reads all users from Firestore, randomly shuffles them, and places them all
            in the <strong>Yet to Come</strong> column. Courts and queues will be cleared.
          </p>

          {errorPos   && <p className="msg-error"   style={{ marginBottom: '0.75rem' }}>{errorPos}</p>}
          {messagePos && <p className="msg-success" style={{ marginBottom: '0.75rem' }}>{messagePos}</p>}

          <button
            type="button"
            className="btn btn-outline"
            onClick={handleSetPositions}
            disabled={busyPos}
            style={{ minWidth: 220 }}
          >
            {busyPos ? 'Setting positions…' : 'Set Default Positions'}
          </button>

          <p style={{ marginTop: '1rem', fontSize: '0.8rem', color: 'var(--text-faint)' }}>
            Safe to run multiple times — each run re-reads and re-sorts the current user list.
          </p>
        </div>

        {/* ── Initialise Courts ── */}
        <div className="card anim-fade-up" style={{ padding: '1.75rem' }}>
          <h2
            className="sport"
            style={{
              fontSize: '1.3rem',
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              marginBottom: '0.75rem',
            }}
          >
            Initialise Courts
          </h2>
          <p style={{ fontSize: '0.95rem', color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            Creates (or resets) records for all 12 courts in the{' '}
            <code>courts</code> collection with <code>status: &quot;open&quot;</code>.
            Safe to run multiple times — existing records will be overwritten.
          </p>

          {errorCourts   && <p className="msg-error"   style={{ marginBottom: '0.75rem' }}>{errorCourts}</p>}
          {messageCourts && <p className="msg-success" style={{ marginBottom: '0.75rem' }}>{messageCourts}</p>}

          <button
            type="button"
            className="btn btn-outline"
            onClick={handleInitCourts}
            disabled={busyCourts}
            style={{ minWidth: 220 }}
          >
            {busyCourts ? 'Initialising…' : 'Initialise 12 Courts'}
          </button>
        </div>
      </main>
    </div>
  );
}

