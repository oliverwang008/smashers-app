'use client';

import { useEffect, useRef, useState, CSSProperties, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { signOut } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { getAllUsers, saveUserPositions, UserProfile, getCourtStatuses, updateCourtStatus, CourtStatus } from '@/lib/firestore';

/**
 * Derive court / ready / panel state from the `position` field stored on each user.
 * Users with no `position` are appended to the panel tail.
 */
// Position encoding:
//   0 – 9 999    panel       (index)
//  10 000 – 19 999  court box   (courtIdx*10 + slot + 10000)
//  20 000 – 29 999  ready queue (readyIdx*10 + slot + 20000)
//  30 000 – 39 999  yet to come (index + 30000)

function deriveBoardState(users: UserProfile[], courtCount: number, readyCount: number) {
  const courtBoxes: (string | undefined)[][] = Array.from({ length: courtCount }, () => []);
  const readyBoxes: (string | undefined)[][] = Array.from({ length: readyCount }, () => []);
  const panelEntries:  [string, number][] = [];
  const ytcEntries:    [string, number][] = [];
  const unpositioned:  string[] = [];

  for (const u of users) {
    const pos = u.position;
    if (pos === undefined || pos === null) {
      unpositioned.push(u.uid);
    } else if (pos >= 30000) {
      ytcEntries.push([u.uid, pos - 30000]);
    } else if (pos >= 20000) {
      const ri = Math.floor((pos - 20000) / 10);
      const s  = (pos - 20000) % 10;
      if (ri < readyCount) readyBoxes[ri][s] = u.uid;
    } else if (pos >= 10000) {
      const ci = Math.floor((pos - 10000) / 10);
      const s  = (pos - 10000) % 10;
      if (ci < courtCount) courtBoxes[ci][s] = u.uid;
    } else {
      panelEntries.push([u.uid, pos]);
    }
  }

  panelEntries.sort((a, b) => a[1] - b[1]);
  ytcEntries.sort((a, b) => a[1] - b[1]);
  return {
    courtBoxes: courtBoxes.map(b => b.filter((x): x is string => !!x)),
    readyBoxes: readyBoxes.map(b => b.filter((x): x is string => !!x)),
    panelOrder: [...panelEntries.map(([uid]) => uid), ...unpositioned],
    yetToCome:  ytcEntries.map(([uid]) => uid),
  };
}

function buildPositions(
  courtBoxes: string[][],
  readyBoxes: string[][],
  panelOrder: string[],
  yetToCome:  string[],
): Record<string, number> {
  const p: Record<string, number> = {};
  panelOrder.forEach((uid, i)  => { p[uid] = i; });
  courtBoxes.forEach((box, ci) => box.forEach((uid, s) => { p[uid] = 10000 + ci * 10 + s; }));
  readyBoxes.forEach((box, ri) => box.forEach((uid, s) => { p[uid] = 20000 + ri * 10 + s; }));
  yetToCome.forEach( (uid, i)  => { p[uid] = 30000 + i; });
  return p;
}

const COURT_COUNT = 12;
const READY_COUNT = 6;
const EDIT_PASSWORD = 'smashers123';

function gradeClass(g?: string) {
  if (!g) return 'grade-c';
  if (g.startsWith('A')) return 'grade-a';
  if (g.startsWith('B')) return 'grade-b';
  return 'grade-c';
}

type DragSrc =
  | { area: 'panel' }
  | { area: 'ytc' }
  | { area: 'court'; index: number }
  | { area: 'ready'; index: number };

/* ─── PlayerChip ─────────────────────────────────────────────────── */
interface ChipProps {
  user: UserProfile;
  isMe: boolean;
  editMode: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  style?: CSSProperties;
}
function PlayerChip({ user, isMe, editMode, onDragStart, onDragEnd, style }: ChipProps) {
  return (
    <div
      draggable={editMode}
      onDragStart={editMode ? onDragStart : undefined}
      onDragEnd={editMode ? onDragEnd : undefined}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.375rem',
        padding: '0.3125rem 0.5rem',
        background: isMe ? 'rgba(56,189,248,0.07)' : 'var(--card)',
        border: `1px solid ${isMe ? 'rgba(56,189,248,0.28)' : 'var(--border)'}`,
        borderRadius: 7,
        cursor: editMode ? 'grab' : 'default',
        userSelect: 'none',
        width: '100%',
        boxSizing: 'border-box',
        flexShrink: 0,
        opacity: editMode ? 1 : 0.85,
        ...style,
      }}
    >
      <span style={{
        flex: 1,
        fontSize: '0.8125rem',
        fontWeight: 500,
        color: 'var(--text)',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        lineHeight: 1.3,
      }}>
        {user.firstName} {user.lastName}
      </span>
      <span
        className={`grade-badge ${gradeClass(user.grade)}`}
        style={{ fontSize: '0.5625rem', padding: '0.1rem 0.3125rem', flexShrink: 0, lineHeight: 1.4 }}
      >
        {user.grade}
      </span>
    </div>
  );
}

/* ─── SelectPlayersModal ─────────────────────────────────────────── */
interface SelectPlayersModalProps {
  candidates: UserProfile[];
  currentUid: string;
  targetLabel: string;
  onConfirm: (selectedUids: string[]) => void;
  onCancel: () => void;
}
function SelectPlayersModal({ candidates, currentUid, targetLabel, onConfirm, onCancel }: SelectPlayersModalProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggle = (uid: string) => {
    setSelected(prev => {
      const n = new Set(prev);
      if (n.has(uid)) { n.delete(uid); }
      else if (n.size < 3) { n.add(uid); }
      return n;
    });
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(0,0,0,0.75)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 999,
        backdropFilter: 'blur(4px)',
      }}
      onClick={e => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 14,
        padding: '1.5rem',
        width: 360,
        maxWidth: '95vw',
        boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
        maxHeight: '80vh',
      }}>
        {/* Header */}
        <div>
          <p className="sport" style={{
            fontSize: '1.1rem', fontWeight: 700,
            letterSpacing: '0.05em', textTransform: 'uppercase',
            color: 'var(--text)', marginBottom: '0.25rem',
          }}>
            Select Players
          </p>
          <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Adding to <strong style={{ color: 'var(--green)' }}>{targetLabel}</strong>.
            Choose exactly 3 players.
          </p>
        </div>

        {/* Candidate list */}
        <div style={{
          flex: 1,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.25rem',
          minHeight: 0,
        }}>
          {candidates.length === 0 ? (
            <p style={{ textAlign: 'center', padding: '1rem', fontSize: '0.8125rem', color: 'var(--text-faint)', fontStyle: 'italic' }}>
              No players available
            </p>
          ) : candidates.map(u => {
            const isSelected = selected.has(u.uid);
            const isDisabled = !isSelected && selected.size >= 3;
            return (
              <div
                key={u.uid}
                onClick={() => !isDisabled && toggle(u.uid)}
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.5rem',
                  padding: '0.3125rem 0.5rem',
                  borderRadius: 8,
                  border: `1px solid ${isSelected ? 'var(--green)' : 'var(--border)'}`,
                  background: isSelected ? 'rgba(74,222,128,0.07)' : 'var(--card)',
                  cursor: isDisabled ? 'not-allowed' : 'pointer',
                  opacity: isDisabled ? 0.4 : 1,
                  transition: 'border-color 0.1s, background 0.1s',
                  userSelect: 'none',
                }}
              >
                {/* Checkbox indicator */}
                <div style={{
                  width: 15, height: 15, borderRadius: 4, flexShrink: 0,
                  border: `1.5px solid ${isSelected ? 'var(--green)' : 'var(--border-li)'}`,
                  background: isSelected ? 'var(--green)' : 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'border-color 0.1s, background 0.1s',
                }}>
                  {isSelected && (
                    <svg width="9" height="7" viewBox="0 0 9 7" fill="none">
                      <path d="M1 3.5L3.5 6L8 1" stroke="#0d0f1a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </div>
                <span style={{ flex: 1, fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {u.firstName} {u.lastName}
                </span>
                <span
                  className={`grade-badge ${u.grade?.startsWith('A') ? 'grade-a' : u.grade?.startsWith('B') ? 'grade-b' : 'grade-c'}`}
                  style={{ fontSize: '0.5625rem', padding: '0.1rem 0.3125rem', flexShrink: 0, lineHeight: 1.4 }}
                >
                  {u.grade}
                </span>
                {u.uid === currentUid && (
                  <span style={{ fontSize: '0.5rem', color: 'var(--cyan)', flexShrink: 0 }}>YOU</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Selection count */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0.5rem 0.75rem',
          background: 'var(--card)',
          borderRadius: 8,
          border: '1px solid var(--border)',
        }}>
          <span className="mono" style={{ fontSize: '0.5625rem', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
            Selected
          </span>
          <span className="mono" style={{
            fontSize: '0.75rem', fontWeight: 700,
            color: selected.size === 3 ? 'var(--green)' : 'var(--text-faint)',
          }}>
            {selected.size} / 3
          </span>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', gap: '0.625rem' }}>
          <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            disabled={selected.size !== 3}
            onClick={() => onConfirm([...selected])}
          >
            Confirm ({selected.size}/3)
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── DropBox ────────────────────────────────────────────────────── */
interface DropBoxProps {
  label: string;
  uids: string[];
  userMap: Record<string, UserProfile>;
  currentUid: string;
  isOver: boolean;
  accentColor: string;
  editMode: boolean;
  maxCount?: number;
  style?: CSSProperties;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: () => void;
  onClear?: () => void;      // optional — omit to hide the ✕ button
  onChipDragStart: (e: React.DragEvent, uid: string) => void;
  onChipDragEnd: () => void;
  onEndMatch?: () => void;
  onSelectPlayers?: () => void;   // ready boxes only
  selectBtnEnabled?: boolean;
  courtStatus?: CourtStatus;      // court boxes only
  onToggleLock?: () => void;      // court boxes only — shown in edit mode
}
function DropBox({
  label, uids, userMap, currentUid, isOver, accentColor,
  editMode, maxCount, style,
  onDragOver, onDragLeave, onDrop, onClear,
  onChipDragStart, onChipDragEnd,
  onEndMatch,
  onSelectPlayers, selectBtnEnabled,
  courtStatus, onToggleLock,
}: DropBoxProps) {
  const count  = uids.length;
  const isFull = maxCount !== undefined && count >= maxCount;
  const showOver = isOver && editMode && !isFull;

  return (
    <div
      onDragOver={editMode ? onDragOver : undefined}
      onDragLeave={editMode ? onDragLeave : undefined}
      onDrop={editMode ? onDrop : undefined}
      style={{
        background: showOver ? `color-mix(in srgb, ${accentColor} 8%, transparent)` : 'var(--surface)',
        border: `1px solid ${showOver ? accentColor : 'var(--border)'}`,
        borderRadius: 10,
        display: 'flex',
        flexDirection: 'column',
        transition: 'border-color 0.1s, background 0.1s',
        overflow: 'hidden',
        boxSizing: 'border-box',
        ...style,
      }}
    >
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0.4375rem 0.5625rem',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', minWidth: 0 }}>
          <span className="mono" style={{
            fontSize: '0.5625rem', letterSpacing: '0.1em',
            textTransform: 'uppercase', color: 'var(--text-muted)',
          }}>
            {label}
          </span>
          {courtStatus && (
            <span className="mono" style={{
              fontSize: '0.45rem', letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: courtStatus === 'open' ? 'var(--green)' : 'var(--pink)',
              background: courtStatus === 'open' ? 'rgba(74,222,128,0.10)' : 'rgba(255,77,109,0.10)',
              border: `1px solid ${courtStatus === 'open' ? 'rgba(74,222,128,0.28)' : 'rgba(255,77,109,0.28)'}`,
              borderRadius: 4,
              padding: '0.1rem 0.3rem',
              flexShrink: 0,
            }}>
              {courtStatus}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
          {maxCount !== undefined && (
            <span className="mono" style={{ fontSize: '0.5rem', color: isFull ? accentColor : 'var(--text-faint)' }}>
              {count}/{maxCount}
            </span>
          )}
          {onToggleLock && editMode && (
            <button
              onClick={onToggleLock}
              title={courtStatus === 'locked' ? 'Unlock court' : 'Lock court'}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                color: courtStatus === 'locked' ? 'var(--pink)' : 'var(--text-faint)',
                padding: '0 0.125rem', lineHeight: 1,
                display: 'flex', alignItems: 'center',
                opacity: courtStatus === 'locked' ? 0.9 : 0.55,
                transition: 'color 0.15s, opacity 0.15s',
              }}
              onMouseEnter={e => {
                (e.currentTarget as HTMLButtonElement).style.opacity = '1';
                (e.currentTarget as HTMLButtonElement).style.color =
                  courtStatus === 'locked' ? 'var(--green)' : 'var(--pink)';
              }}
              onMouseLeave={e => {
                (e.currentTarget as HTMLButtonElement).style.opacity = courtStatus === 'locked' ? '0.9' : '0.55';
                (e.currentTarget as HTMLButtonElement).style.color = courtStatus === 'locked' ? 'var(--pink)' : 'var(--text-faint)';
              }}
            >
              {courtStatus === 'locked' ? (
                /* closed padlock */
                <svg width="10" height="12" viewBox="0 0 10 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <rect x="1" y="5" width="8" height="7" rx="1.5" fill="currentColor"/>
                  <path d="M2.5 5V3.5a2.5 2.5 0 0 1 5 0V5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round"/>
                </svg>
              ) : (
                /* open padlock */
                <svg width="10" height="12" viewBox="0 0 10 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <rect x="1" y="5" width="8" height="7" rx="1.5" fill="currentColor"/>
                  <path d="M2.5 5V3.5a2.5 2.5 0 0 1 5 0" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round"/>
                </svg>
              )}
            </button>
          )}
          {onClear && count > 0 && editMode && (
            <button
              onClick={onClear}
              title="Clear"
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                color: 'var(--text-faint)', fontSize: '0.625rem',
                padding: '0 0.125rem', lineHeight: 1, opacity: 0.55,
              }}
            >✕</button>
          )}
        </div>
      </div>

      {/* Players */}
      <div style={{
        flex: 1,
        padding: '0.375rem 0.5rem',
        display: 'flex', flexDirection: 'column', gap: '0.25rem',
        overflow: 'hidden', minHeight: 0,
      }}>
        {uids.map(id => {
          const u = userMap[id];
          if (!u) return null;
          return (
            <PlayerChip
              key={u.uid}
              user={u}
              isMe={u.uid === currentUid}
              editMode={editMode}
              onDragStart={e => onChipDragStart(e, u.uid)}
              onDragEnd={onChipDragEnd}
            />
          );
        })}
        {count === 0 && (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
            <span style={{ fontSize: '0.6875rem', color: 'var(--text-faint)', fontStyle: 'italic' }}>
              {editMode ? 'drop here' : '—'}
            </span>
          </div>
        )}
      </div>

      {/* End Match — court boxes only */}
      {onEndMatch && (
        <button
          onClick={count > 0 ? onEndMatch : undefined}
          disabled={count === 0}
          style={{
            flexShrink: 0, width: '100%',
            background: 'none', border: 'none',
            borderTop: '1px solid var(--border)',
            cursor: count > 0 ? 'pointer' : 'not-allowed',
            padding: '0.3125rem 0.5rem',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem',
            color: 'var(--text-faint)',
            fontSize: '0.5625rem', letterSpacing: '0.1em', textTransform: 'uppercase',
            fontFamily: 'inherit',
            opacity: count > 0 ? 1 : 0.35,
            transition: 'background 0.1s, color 0.1s, opacity 0.1s',
          }}
          onMouseEnter={e => {
            if (count === 0) return;
            (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,77,109,0.08)';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--pink)';
          }}
          onMouseLeave={e => {
            (e.currentTarget as HTMLButtonElement).style.background = 'none';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-faint)';
          }}
        >
          <span>■</span> End Match
        </button>
      )}

      {/* Select Players — ready boxes only */}
      {onSelectPlayers !== undefined && (
        <button
          onClick={selectBtnEnabled ? onSelectPlayers : undefined}
          disabled={!selectBtnEnabled}
          style={{
            flexShrink: 0, width: '100%',
            background: selectBtnEnabled ? 'rgba(74,222,128,0.07)' : 'none',
            border: 'none',
            borderTop: '1px solid var(--border)',
            cursor: selectBtnEnabled ? 'pointer' : 'not-allowed',
            padding: '0.3125rem 0.5rem',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem',
            color: selectBtnEnabled ? 'var(--green)' : 'var(--text-faint)',
            fontSize: '0.5625rem', letterSpacing: '0.1em', textTransform: 'uppercase',
            fontFamily: 'inherit',
            opacity: selectBtnEnabled ? 1 : 0.4,
            transition: 'background 0.1s, color 0.1s, opacity 0.1s',
          }}
          onMouseEnter={e => {
            if (!selectBtnEnabled) return;
            (e.currentTarget as HTMLButtonElement).style.background = 'rgba(74,222,128,0.14)';
          }}
          onMouseLeave={e => {
            if (!selectBtnEnabled) return;
            (e.currentTarget as HTMLButtonElement).style.background = 'rgba(74,222,128,0.07)';
          }}
        >
          <span>+</span> Select Players
        </button>
      )}
    </div>
  );
}

/* ─── Go To Court Modal ──────────────────────────────────────────── */
interface GoToCourtModalProps {
  courtIdx: number;
  uids: string[];
  userMap: Record<string, UserProfile>;
  onDismiss: () => void;
}
function GoToCourtModal({ courtIdx, uids, userMap, onDismiss }: GoToCourtModalProps) {
  return (
    <div
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(0,0,0,0.80)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 1000,
        backdropFilter: 'blur(6px)',
      }}
      onClick={e => { if (e.target === e.currentTarget) onDismiss(); }}
    >
      <div style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 16,
        padding: '2rem 1.75rem',
        width: 360,
        maxWidth: '92vw',
        boxShadow: '0 32px 80px rgba(0,0,0,0.6)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '1.25rem',
        textAlign: 'center',
      }}>
        {/* Rainbow top bar */}
        <div style={{ width: '100%', height: 4, borderRadius: 99, background: 'var(--rainbow)', flexShrink: 0 }} />

        {/* Court number */}
        <div>
          <p className="mono" style={{
            fontSize: '0.5625rem', letterSpacing: '0.15em', textTransform: 'uppercase',
            color: 'var(--text-faint)', marginBottom: '0.375rem',
          }}>
            Court Assignment
          </p>
          <p className="sport" style={{
            fontSize: '3rem', fontWeight: 800, letterSpacing: '0.04em', lineHeight: 1,
            background: 'var(--rainbow)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            backgroundClip: 'text',
          }}>
            COURT {courtIdx + 1}
          </p>
        </div>

        {/* Player list */}
        <div style={{
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.375rem',
        }}>
          {uids.map(uid => {
            const u = userMap[uid];
            if (!u) return null;
            return (
              <div key={uid} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '0.4375rem 0.75rem',
                background: 'var(--card)',
                border: '1px solid var(--border)',
                borderRadius: 8,
              }}>
                <span style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text)' }}>
                  {u.firstName} {u.lastName}
                </span>
                <span
                  className={`grade-badge ${gradeClass(u.grade)}`}
                  style={{ fontSize: '0.625rem', padding: '0.1rem 0.375rem' }}
                >
                  {u.grade}
                </span>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          className="btn btn-primary"
          style={{ width: '100%', fontSize: '0.9375rem', padding: '0.65rem 1.25rem' }}
          onClick={onDismiss}
        >
          Got it!
        </button>
      </div>
    </div>
  );
}

/* ─── Confirm End Match Modal ────────────────────────────────────── */
interface ConfirmEndMatchModalProps {
  courtLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}
function ConfirmEndMatchModal({ courtLabel, onConfirm, onCancel }: ConfirmEndMatchModalProps) {
  return (
    <div
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(0,0,0,0.72)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 999,
        backdropFilter: 'blur(4px)',
      }}
      onClick={e => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 14,
        padding: '1.75rem',
        width: 340,
        maxWidth: '92vw',
        boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
      }}>
        <div style={{ marginBottom: '1.25rem' }}>
          <div style={{
            width: 36, height: 36, borderRadius: 9,
            background: 'rgba(255,77,109,0.10)',
            border: '1px solid rgba(255,77,109,0.28)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: '0.875rem',
            fontSize: '1rem',
          }}>
            ■
          </div>
          <p className="sport" style={{
            fontSize: '1.125rem', fontWeight: 700,
            letterSpacing: '0.04em', textTransform: 'uppercase',
            color: 'var(--text)', marginBottom: '0.4rem',
          }}>
            End Match?
          </p>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
            Confirm that the match on <strong style={{ color: 'var(--text)' }}>{courtLabel}</strong> is finished.
            Players will be returned to the panel and the next queue will move in.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.625rem' }}>
          <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-danger" style={{ flex: 1 }} onClick={onConfirm}>
            End Match
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Password Modal ─────────────────────────────────────────────── */
interface PasswordModalProps {
  onSuccess: () => void;
  onCancel: () => void;
}
function PasswordModal({ onSuccess, onCancel }: PasswordModalProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value === EDIT_PASSWORD) {
      onSuccess();
    } else {
      setError('Incorrect password.');
      setValue('');
    }
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(0,0,0,0.72)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 999,
        backdropFilter: 'blur(4px)',
      }}
      onClick={e => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 14,
        padding: '1.75rem',
        width: 340,
        boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
      }}>
        {/* Header */}
        <div style={{ marginBottom: '1.25rem' }}>
          <div style={{
            width: 36, height: 36, borderRadius: 9,
            background: 'rgba(200,152,58,0.12)',
            border: '1px solid rgba(200,152,58,0.25)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: '0.875rem',
            fontSize: '1rem',
          }}>
            🔒
          </div>
          <p className="sport" style={{
            fontSize: '1.125rem', fontWeight: 700,
            letterSpacing: '0.04em', textTransform: 'uppercase',
            color: 'var(--text)', marginBottom: '0.3rem',
          }}>
            Enable Edit Mode
          </p>
          <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Enter the password to enable drag & drop.
          </p>
        </div>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
          <div className="field-group">
            <label className="field-label" htmlFor="edit-pw">Password</label>
            <input
              id="edit-pw"
              type="password"
              className="field-input"
              placeholder="••••••••••••"
              value={value}
              onChange={e => { setValue(e.target.value); setError(''); }}
              autoFocus
              autoComplete="off"
            />
            {error && <p className="msg-error" style={{ marginTop: '0.375rem', fontSize: '0.8125rem' }}>{error}</p>}
          </div>
          <div style={{ display: 'flex', gap: '0.625rem' }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
              Unlock
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─── Toggle Switch ──────────────────────────────────────────────── */
function EditSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      title={on ? 'Disable editing' : 'Enable drag & drop'}
      style={{
        display: 'flex', alignItems: 'center', gap: '0.5rem',
        background: 'none', border: 'none', cursor: 'pointer', padding: 0,
      }}
    >
      <span className="mono" style={{
        fontSize: '0.5625rem', letterSpacing: '0.1em', textTransform: 'uppercase',
        color: on ? 'var(--gold)' : 'var(--text-faint)',
        transition: 'color 0.2s',
      }}>
        {on ? 'Edit On' : 'Edit Off'}
      </span>
      {/* Track */}
      <div style={{
        position: 'relative',
        width: 38, height: 22,
        borderRadius: 11,
        background: on ? 'var(--gold)' : 'var(--border)',
        border: `1px solid ${on ? 'var(--gold)' : 'var(--border-li)'}`,
        transition: 'background 0.2s, border-color 0.2s',
        flexShrink: 0,
      }}>
        {/* Knob */}
        <div style={{
          position: 'absolute',
          top: 2, left: on ? 18 : 2,
          width: 16, height: 16,
          borderRadius: '50%',
          background: on ? '#0d0f1a' : 'var(--text-faint)',
          transition: 'left 0.18s ease, background 0.2s',
        }} />
      </div>
    </button>
  );
}

/* ─── Page ────────────────────────────────────────────────────────── */
export default function HomePage() {
  const router = useRouter();
  const { user, profile, loading } = useAuth();

  const [users,      setUsers]      = useState<UserProfile[]>([]);
  const [fetching,   setFetching]   = useState(true);
  const [courtStatuses, setCourtStatuses] = useState<Record<string, CourtStatus>>({});
  const [search,     setSearch]     = useState('');
  const [panelOrder, setPanelOrder] = useState<string[]>([]);
  const [yetToCome,  setYetToCome]  = useState<string[]>([]);

  const [courtBoxes, setCourtBoxes] = useState<string[][]>(
    Array.from({ length: COURT_COUNT }, () => [])
  );
  const [readyBoxes, setReadyBoxes] = useState<string[][]>(
    Array.from({ length: READY_COUNT }, () => [])
  );

  const [editMode,    setEditMode]    = useState(false);
  const [showPwModal, setShowPwModal] = useState(false);

  const [showSelectModal, setShowSelectModal] = useState(false);
  const [selectTarget,    setSelectTarget]    = useState<number | null>(null);

  const [pendingEndMatch,    setPendingEndMatch]    = useState<number | null>(null);
  const [courtAnnouncements, setCourtAnnouncements] = useState<{ courtIdx: number; uids: string[] }[]>([]);

  // true once the persisted board state has been loaded — prevents saving before load
  const boardLoaded = useRef(false);

  const dragUid = useRef<string | null>(null);
  const dragSrc = useRef<DragSrc | null>(null);

  const [overCourt, setOverCourt] = useState<number | null>(null);
  const [overReady, setOverReady] = useState<number | null>(null);
  const [overPanel, setOverPanel] = useState(false);
  const [overYtc,   setOverYtc]   = useState(false);

  useEffect(() => {
    if (!loading) {
      if (!user)         router.replace('/auth');
      else if (!profile) router.replace('/onboarding');
    }
  }, [user, profile, loading, router]);

  useEffect(() => {
    if (user && profile) {
      Promise.all([getAllUsers(), getCourtStatuses()]).then(([list, statuses]) => {
        const { courtBoxes, readyBoxes, panelOrder, yetToCome } = deriveBoardState(list, COURT_COUNT, READY_COUNT);
        setUsers(list);
        setCourtBoxes(courtBoxes);
        setReadyBoxes(readyBoxes);
        setPanelOrder(panelOrder);
        setYetToCome(yetToCome);
        setCourtStatuses(statuses);
        boardLoaded.current = true;
      }).finally(() => setFetching(false));
    }
  }, [user, profile]);

  // Write updated position values to every user's document after each board change
  useEffect(() => {
    if (!boardLoaded.current) return;
    const positions = buildPositions(courtBoxes, readyBoxes, panelOrder, yetToCome);
    saveUserPositions(positions);
  }, [courtBoxes, readyBoxes, panelOrder, yetToCome]);

  // Auto-move: whenever the enabled (first non-full) queue box is empty,
  // immediately place the first panel player into it.
  useEffect(() => {
    if (!boardLoaded.current) return;
    const targetIdx = readyBoxes.findIndex(b => b.length < 4);
    if (targetIdx < 0) return;
    if (readyBoxes[targetIdx].length > 0) return; // already has a player — don't cascade
    const assignedSet = new Set([...courtBoxes.flat(), ...readyBoxes.flat(), ...yetToCome]);
    const firstUid = panelOrder.find(uid => !assignedSet.has(uid));
    if (!firstUid) return;
    setPanelOrder(prev => prev.filter(id => id !== firstUid));
    setReadyBoxes(prev => {
      const n = prev.map(b => [...b]);
      n[targetIdx] = [firstUid];
      return n;
    });
  }, [courtBoxes, readyBoxes, panelOrder, yetToCome]);

  // Auto-assign: move players from the first full queue (4 players) into every
  // empty open court, processing all pairs in one batch to avoid re-render cascades.
  useEffect(() => {
    if (!boardLoaded.current) return;

    const newCourts   = courtBoxes.map(b => [...b]);
    const newReady    = readyBoxes.map(b => [...b]);
    const assignments: { courtIdx: number; uids: string[] }[] = [];

    while (true) {
      const emptyOpenCourt = newCourts.findIndex(
        (box, i) => box.length === 0 && courtStatuses[`court_${i + 1}`] === 'open'
      );
      if (emptyOpenCourt < 0) break;

      // Only use the FIRST non-empty queue — if it isn't full (4), wait
      const firstNonEmptyQueue = newReady.findIndex(box => box.length > 0);
      if (firstNonEmptyQueue < 0) break;
      if (newReady[firstNonEmptyQueue].length < 4) break;

      const movedUids = [...newReady[firstNonEmptyQueue]];
      newCourts[emptyOpenCourt] = movedUids;
      assignments.push({ courtIdx: emptyOpenCourt, uids: movedUids });
      // Shift queues up: remove the consumed queue and append an empty slot at the tail
      newReady.splice(firstNonEmptyQueue, 1);
      newReady.push([]);
    }

    if (assignments.length > 0) {
      setCourtBoxes(newCourts);
      setReadyBoxes(newReady);
      setCourtAnnouncements(prev => [...prev, ...assignments]);
    }
  }, [courtBoxes, readyBoxes, courtStatuses]);

  if (loading || !user || !profile)
    return <div className="loading-screen"><div className="spinner" /></div>;

  const userMap: Record<string, UserProfile> = Object.fromEntries(users.map(u => [u.uid, u]));
  const assignedUids = new Set([...courtBoxes.flat(), ...readyBoxes.flat(), ...yetToCome]);

  // All unassigned panel players in order (used for auto-add and modal candidates)
  const allPanelUids = panelOrder.filter(uid => !assignedUids.has(uid) && userMap[uid]);
  // First empty ready box index — the only one where "Select Players" is enabled
  const enabledReadyIdx = readyBoxes.findIndex(b => b.length < 4);

  const panelUsers = panelOrder
    .filter(uid => {
      if (assignedUids.has(uid)) return false;
      const u = userMap[uid];
      if (!u) return false;
      const q = search.toLowerCase();
      if (!q) return true;
      return `${u.firstName} ${u.lastName}`.toLowerCase().includes(q) ||
             (u.grade || '').toLowerCase().includes(q);
    })
    .map(uid => userMap[uid]);

  /* ── drag ── */
  const startDrag = (e: React.DragEvent, uid: string, src: DragSrc) => {
    if (!editMode) return;
    dragUid.current = uid;
    dragSrc.current = src;
    const el    = e.currentTarget as HTMLElement;
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.style.cssText = `position:fixed;top:-9999px;left:-9999px;width:${el.offsetWidth}px;pointer-events:none;`;
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, el.offsetWidth / 2, el.offsetHeight / 2);
    requestAnimationFrame(() => document.body.removeChild(ghost));
  };

  const endDrag = () => {
    dragUid.current = null;
    dragSrc.current = null;
    setOverCourt(null);
    setOverReady(null);
    setOverPanel(false);
    setOverYtc(false);
  };

  // Remove uid from its current source area
  const removeFromSrc = (uid: string, src: DragSrc) => {
    if (src.area === 'court')
      setCourtBoxes(p => { const n = p.map(b => [...b]); n[src.index] = n[src.index].filter(id => id !== uid); return n; });
    else if (src.area === 'ready')
      setReadyBoxes(p => { const n = p.map(b => [...b]); n[src.index] = n[src.index].filter(id => id !== uid); return n; });
    else if (src.area === 'ytc')
      setYetToCome(p => p.filter(id => id !== uid));
    else if (src.area === 'panel')
      setPanelOrder(p => p.filter(id => id !== uid));
  };

  const dropOnCourt = (targetIdx: number) => {
    if (!editMode) return;
    const uid = dragUid.current; const src = dragSrc.current;
    if (!uid || !src) return;
    removeFromSrc(uid, src);
    setCourtBoxes(p => {
      const n = p.map(b => [...b]);
      if (!n[targetIdx].includes(uid) && n[targetIdx].length < 4) n[targetIdx].push(uid);
      return n;
    });
    setOverCourt(null);
  };

  const dropOnReady = (targetIdx: number) => {
    if (!editMode) return;
    const uid = dragUid.current; const src = dragSrc.current;
    if (!uid || !src) return;
    removeFromSrc(uid, src);
    setReadyBoxes(p => {
      const n = p.map(b => [...b]);
      if (!n[targetIdx].includes(uid) && n[targetIdx].length < 4) n[targetIdx].push(uid);
      return n;
    });
    setOverReady(null);
  };

  const dropOnPanel = () => {
    if (!editMode) return;
    const uid = dragUid.current; const src = dragSrc.current;
    if (!uid || !src || src.area === 'panel') return;
    removeFromSrc(uid, src);
    setPanelOrder(prev => [...prev.filter(id => id !== uid), uid]);
    setOverPanel(false);
  };

  const dropOnYtc = () => {
    if (!editMode) return;
    const uid = dragUid.current; const src = dragSrc.current;
    if (!uid || !src || src.area === 'ytc') return;
    removeFromSrc(uid, src);
    setYetToCome(prev => [...prev.filter(id => id !== uid), uid]);
    setOverYtc(false);
  };

  const handleToggleCourtLock = async (courtIdx: number) => {
    const courtId = `court_${courtIdx + 1}`;
    const current  = courtStatuses[courtId] ?? 'open';
    const next: CourtStatus = current === 'open' ? 'locked' : 'open';
    // Optimistic local update
    setCourtStatuses(prev => ({ ...prev, [courtId]: next }));
    try {
      await updateCourtStatus(courtId, next);
    } catch (err) {
      // Revert on failure
      setCourtStatuses(prev => ({ ...prev, [courtId]: current }));
      console.error('Failed to update court status', err);
    }
  };

  const handleEndMatch = (courtIdx: number) => {
    // Only empty the court and return players to the panel.
    // The auto-assign effect will fill the court from the queue if conditions are met
    // (first non-empty queue has exactly 4 players).
    const finishedUids = [...courtBoxes[courtIdx]];
    if (finishedUids.length > 0)
      setPanelOrder(prev => [...prev.filter(id => !finishedUids.includes(id)), ...finishedUids]);
    setCourtBoxes(prev => { const n = prev.map(b => [...b]); n[courtIdx] = []; return n; });
  };

  const clearReady = (i: number) => {
    const uids = readyBoxes[i];
    setReadyBoxes(p => { const n = p.map(b => [...b]); n[i] = []; return n; });
    if (uids.length > 0)
      setPanelOrder(prev => [...prev.filter(id => !uids.includes(id)), ...uids]);
  };

  // Double-click a YTC chip → move to end of players panel
  const ytcToPanel = (uid: string) => {
    setYetToCome(prev => prev.filter(id => id !== uid));
    setPanelOrder(prev => [...prev.filter(id => id !== uid), uid]);
  };

  const handleSwitchToggle = () => {
    if (editMode) {
      setEditMode(false);
    } else {
      setShowPwModal(true);
    }
  };

  // "Select Players" button clicked: first panel player is already in the queue
  // (placed there by the auto-move effect). Open modal to pick 3 more.
  const handleSelectPlayers = (queueIdx: number) => {
    setSelectTarget(queueIdx);
    setShowSelectModal(true);
  };

  const handleSelectConfirm = (selectedUids: string[]) => {
    if (selectTarget === null) return;

    let newReady  = readyBoxes.map(b => [...b]);
    let newPanel  = panelOrder.filter(id => !selectedUids.includes(id));
    const newCourts = courtBoxes.map(b => [...b]);

    // Step 1: fill the current queue box with the 3 selected players
    newReady[selectTarget] = [...newReady[selectTarget], ...selectedUids];

    // Step 2: move the top panel player into the NEXT queue box
    const nextQueueIdx  = selectTarget + 1;
    const nextPanelUid  = newPanel.find(uid => !!userMap[uid]);
    if (nextPanelUid !== undefined && nextQueueIdx < newReady.length) {
      newPanel = newPanel.filter(id => id !== nextPanelUid);
      newReady[nextQueueIdx] = [...newReady[nextQueueIdx], nextPanelUid];
    }

    // Step 3: if there is an empty open court, move the full queue into it
    const emptyOpenCourt = newCourts.findIndex(
      (box, i) => box.length === 0 && courtStatuses[`court_${i + 1}`] === 'open'
    );
    let announcement: { courtIdx: number; uids: string[] } | null = null;
    if (emptyOpenCourt >= 0) {
      const movedUids = [...newReady[selectTarget]];
      newCourts[emptyOpenCourt] = movedUids;
      newReady[selectTarget]    = [];
      announcement = { courtIdx: emptyOpenCourt, uids: movedUids };

      // Step 4: shift queues up — remove the now-empty slot, push a fresh empty at the tail
      newReady.splice(selectTarget, 1);
      newReady.push([]);
    }

    setCourtBoxes(newCourts);
    setReadyBoxes(newReady);
    setPanelOrder(newPanel);
    if (announcement) setCourtAnnouncements(prev => [...prev, announcement!]);
    setShowSelectModal(false);
    setSelectTarget(null);
  };

  const handleSelectCancel = () => {
    setShowSelectModal(false);
    setSelectTarget(null);
  };

  return (
    <>
      <style>{`
        .pg-root {
          height: 100vh;
          display: flex;
          flex-direction: column;
          background: var(--bg);
          overflow: hidden;
        }
        .pg-body {
          flex: 1;
          display: flex;
          flex-direction: row;
          overflow: hidden;
          min-height: 0;
        }
        .courts-area {
          flex: 1;
          padding: 0.75rem;
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          grid-template-rows: repeat(3, 1fr);
          gap: 0.625rem;
          min-width: 0;
          overflow: hidden;
        }
        .ready-col {
          width: clamp(300px, 26vw, 380px);
          flex-shrink: 0;
          display: flex;
          flex-direction: column;
          border-left: 1px solid var(--border);
          overflow: hidden;
        }
        .ready-col-header {
          padding: 0.625rem 0.75rem;
          border-bottom: 1px solid var(--border);
          flex-shrink: 0;
        }
        .ready-boxes-scroll {
          flex: 1;
          overflow-y: auto;
          padding: 0.5rem;
          display: grid;
          grid-template-columns: 1fr 1fr;
          grid-template-rows: repeat(3, 1fr);
          gap: 0.5rem;
          min-height: 0;
        }
        .ready-box-wrap {
          min-height: 0;
        }
        .players-panel {
          width: clamp(160px, 13vw, 210px);
          flex-shrink: 0;
          display: flex;
          flex-direction: column;
          border-left: 1px solid var(--border);
          overflow: hidden;
          transition: border-color 0.1s, background 0.1s;
        }
        .players-panel-inner {
          flex: 1;
          overflow-y: auto;
          padding: 0.5rem;
        }
        .ytc-panel {
          width: clamp(160px, 13vw, 210px);
          flex-shrink: 0;
          display: flex;
          flex-direction: column;
          border-left: 1px solid var(--border);
          overflow: hidden;
          transition: border-color 0.1s, background 0.1s;
        }
        .ytc-panel-inner {
          flex: 1;
          overflow-y: auto;
          padding: 0.5rem;
        }
        @media (max-width: 768px) {
          .pg-root  { height: auto; min-height: 100vh; overflow-y: auto; }
          .pg-body  { flex-direction: column; overflow: visible; height: auto; }
          .courts-area { overflow: visible; grid-template-columns: repeat(2, 1fr); grid-template-rows: none; }
          .ready-col    { width: 100%; border-left: none; border-top: 1px solid var(--border); }
          .ready-boxes-scroll { grid-template-columns: 1fr 1fr; grid-template-rows: none; }
          .players-panel { width: 100%; border-left: none; border-top: 1px solid var(--border); }
          .ytc-panel     { width: 100%; border-left: none; border-top: 1px solid var(--border); }
        }
      `}</style>

      {showPwModal && (
        <PasswordModal
          onSuccess={() => { setEditMode(true); setShowPwModal(false); }}
          onCancel={() => setShowPwModal(false)}
        />
      )}

      {courtAnnouncements.length > 0 && (
        <GoToCourtModal
          courtIdx={courtAnnouncements[0].courtIdx}
          uids={courtAnnouncements[0].uids}
          userMap={userMap}
          onDismiss={() => setCourtAnnouncements(prev => prev.slice(1))}
        />
      )}

      {pendingEndMatch !== null && (
        <ConfirmEndMatchModal
          courtLabel={`Court ${pendingEndMatch + 1}`}
          onConfirm={() => { handleEndMatch(pendingEndMatch); setPendingEndMatch(null); }}
          onCancel={() => setPendingEndMatch(null)}
        />
      )}

      {showSelectModal && selectTarget !== null && (
        <SelectPlayersModal
          candidates={allPanelUids.slice(0, 30).map(uid => userMap[uid]).filter(Boolean) as UserProfile[]}
          currentUid={user.uid}
          targetLabel={`Queue ${selectTarget + 1}`}
          onConfirm={handleSelectConfirm}
          onCancel={handleSelectCancel}
        />
      )}

      <div className="pg-root">

        {/* ── Nav ── */}
        <nav className="nav" style={{ flexShrink: 0 }}>
          <span className="nav-brand sport">SMASHERS <span className="nav-dot" /></span>
          <div className="nav-actions">
            <EditSwitch on={editMode} onToggle={handleSwitchToggle} />
            <Link href="/profile" className="btn btn-outline btn-sm">My Profile</Link>
            <button className="btn btn-ghost btn-sm" onClick={() => signOut(auth)}>Sign out</button>
          </div>
        </nav>
        <div className="rainbow-line" style={{ flexShrink: 0 }} />

        {/* ── Body ── */}
        <div className="pg-body">

          {/* 1. Courts */}
          <main className="courts-area">
            {Array.from({ length: COURT_COUNT }, (_, i) => (
              <DropBox
                key={i}
                label={`Court ${i + 1}`}
                uids={courtBoxes[i]}
                userMap={userMap}
                currentUid={user.uid}
                isOver={overCourt === i}
                accentColor="var(--gold)"
                editMode={editMode}
                maxCount={4}
                style={{ height: '100%' }}
                onDragOver={e => { e.preventDefault(); setOverCourt(i); }}
                onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverCourt(null); }}
                onDrop={() => dropOnCourt(i)}
                onChipDragStart={(e, uid) => startDrag(e, uid, { area: 'court', index: i })}
                onChipDragEnd={endDrag}
                onEndMatch={() => setPendingEndMatch(i)}
                courtStatus={courtStatuses[`court_${i + 1}`]}
                onToggleLock={() => handleToggleCourtLock(i)}
              />
            ))}
          </main>

          {/* 2. Ready to Play */}
          <aside className="ready-col">
            <div className="ready-col-header">
              <p className="sport" style={{
                fontSize: '0.75rem', fontWeight: 700,
                letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--green)',
              }}>
                Ready to Play
              </p>
            </div>
            <div className="ready-boxes-scroll">
              {Array.from({ length: READY_COUNT }, (_, i) => (
                <div key={i} className="ready-box-wrap">
                  <DropBox
                    label={`Queue ${i + 1}`}
                    uids={readyBoxes[i]}
                    userMap={userMap}
                    currentUid={user.uid}
                    isOver={overReady === i}
                    accentColor="var(--green)"
                    editMode={editMode}
                    maxCount={4}
                    style={{ height: '100%' }}
                    onDragOver={e => { e.preventDefault(); setOverReady(i); }}
                    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverReady(null); }}
                    onDrop={() => dropOnReady(i)}
                    onClear={() => clearReady(i)}
                    onChipDragStart={(e, uid) => startDrag(e, uid, { area: 'ready', index: i })}
                    onChipDragEnd={endDrag}
                    onSelectPlayers={() => handleSelectPlayers(i)}
                    selectBtnEnabled={i === enabledReadyIdx && allPanelUids.length >= 3}
                  />
                </div>
              ))}
            </div>
          </aside>

          {/* 3. Players */}
          <aside
            className="players-panel"
            onDragOver={editMode ? e => { e.preventDefault(); setOverPanel(true); } : undefined}
            onDragLeave={editMode ? e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverPanel(false); } : undefined}
            onDrop={editMode ? dropOnPanel : undefined}
            style={{
              borderLeftColor: overPanel ? 'var(--gold)' : undefined,
              background: overPanel ? 'rgba(200,152,58,0.04)' : undefined,
            }}
          >
            <div style={{ padding: '0.625rem 0.875rem', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                <p className="sport" style={{
                  fontSize: '0.875rem', fontWeight: 700,
                  letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text)',
                }}>
                  Players
                </p>
                {!fetching && (
                  <span className="mono" style={{ fontSize: '0.5rem', color: 'var(--text-faint)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                    {panelUsers.length} left
                  </span>
                )}
              </div>
              <input
                type="search"
                className="field-input"
                placeholder="Search…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ fontSize: '0.8125rem', height: 32, padding: '0 0.625rem' }}
              />
            </div>

            <div className="players-panel-inner">
              {fetching ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '2.5rem 0' }}>
                  <div className="spinner" style={{ width: 22, height: 22 }} />
                </div>
              ) : panelUsers.length === 0 ? (
                <p style={{ textAlign: 'center', padding: '1.5rem 0.5rem', fontSize: '0.75rem', color: 'var(--text-faint)', fontStyle: 'italic' }}>
                  {search ? 'No results' : 'All players assigned'}
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  {panelUsers.map(u => (
                    <PlayerChip
                      key={u.uid}
                      user={u}
                      isMe={u.uid === user.uid}
                      editMode={editMode}
                      onDragStart={e => startDrag(e, u.uid, { area: 'panel' })}
                      onDragEnd={endDrag}
                    />
                  ))}
                </div>
              )}
            </div>

            {!fetching && (
              <div style={{ padding: '0.5rem 0.875rem', borderTop: '1px solid var(--border)', flexShrink: 0 }}>
                <p className="mono" style={{ fontSize: '0.5rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-faint)' }}>
                  {assignedUids.size} / {users.length} assigned
                </p>
                {overPanel && dragSrc.current !== null && dragSrc.current.area !== 'panel' && (
                  <p style={{ fontSize: '0.625rem', color: 'var(--gold)', marginTop: '0.25rem', fontStyle: 'italic' }}>
                    Drop to unassign
                  </p>
                )}
              </div>
            )}
          </aside>

          {/* 4. Yet to Come */}
          <aside
            className="ytc-panel"
            onDragOver={editMode ? e => { e.preventDefault(); setOverYtc(true); } : undefined}
            onDragLeave={editMode ? e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverYtc(false); } : undefined}
            onDrop={editMode ? dropOnYtc : undefined}
            style={{
              borderLeftColor: overYtc ? 'var(--purple)' : undefined,
              background: overYtc ? 'rgba(167,139,250,0.04)' : undefined,
            }}
          >
            <div style={{ padding: '0.625rem 0.875rem', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                <p className="sport" style={{
                  fontSize: '0.875rem', fontWeight: 700,
                  letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--purple)',
                }}>
                  Yet to Come
                </p>
                {!fetching && (
                  <span className="mono" style={{ fontSize: '0.5rem', color: 'var(--text-faint)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                    {yetToCome.length}
                  </span>
                )}
              </div>
            </div>

            <div className="ytc-panel-inner">
              {fetching ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '2.5rem 0' }}>
                  <div className="spinner" style={{ width: 22, height: 22 }} />
                </div>
              ) : yetToCome.length === 0 ? (
                <p style={{ textAlign: 'center', padding: '1.5rem 0.5rem', fontSize: '0.75rem', color: 'var(--text-faint)', fontStyle: 'italic' }}>
                  {overYtc ? 'Drop here' : 'No one yet'}
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  {yetToCome.map(uid => {
                    const u = userMap[uid];
                    if (!u) return null;
                    return (
                      <div
                        key={uid}
                        onDoubleClick={() => ytcToPanel(uid)}
                        title="Double-click to move to Players"
                        style={{ cursor: editMode ? undefined : 'pointer' }}
                      >
                        <PlayerChip
                          user={u}
                          isMe={u.uid === user.uid}
                          editMode={editMode}
                          onDragStart={e => startDrag(e, u.uid, { area: 'ytc' })}
                          onDragEnd={endDrag}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {!fetching && overYtc && dragSrc.current !== null && dragSrc.current.area !== 'ytc' && (
              <div style={{ padding: '0.5rem 0.875rem', borderTop: '1px solid var(--border)', flexShrink: 0 }}>
                <p style={{ fontSize: '0.625rem', color: 'var(--purple)', fontStyle: 'italic' }}>
                  Drop to move here
                </p>
              </div>
            )}
          </aside>

        </div>
      </div>
    </>
  );
}
