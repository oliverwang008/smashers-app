import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  getDocs,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';

/* ── User profile ─────────────────────────────────────────────────── */
export type UserProfile = {
  uid: string;
  email: string;
  firstName: string;
  lastName: string;
  title: string;
  grade: string;
  /**
   * Single integer encoding where this user sits on the board:
   *   0 – 9 999    → Players panel  (value = display order index)
   *  10 000 – 19 999 → Court box     (Math.floor((pos-10000)/10) = courtIdx, (pos-10000)%10 = slotIdx)
   *  20 000 – 29 999 → Ready queue   (Math.floor((pos-20000)/10) = queueIdx, (pos-20000)%10 = slotIdx)
   *  undefined        → Not yet positioned; appended to panel tail on load
   */
  position?: number;
  createdAt?: unknown;
};

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const docRef = doc(db, 'users', uid);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return null;
  return { uid, ...snap.data() } as UserProfile;
}

export async function createUserProfile(
  uid: string,
  data: Omit<UserProfile, 'uid' | 'createdAt'>
): Promise<void> {
  await setDoc(doc(db, 'users', uid), { ...data, createdAt: serverTimestamp() });
}

export async function updateUserProfile(
  uid: string,
  data: Partial<Pick<UserProfile, 'firstName' | 'lastName' | 'title'>>
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), data);
}

export async function getAllUsers(): Promise<UserProfile[]> {
  const snap = await getDocs(collection(db, 'users'));
  return snap.docs.map(d => ({ uid: d.id, ...d.data() } as UserProfile));
}

/**
 * Batch-write `position` to every user document whose uid appears in `updates`.
 * All writes are committed atomically in a single batch (≤ 500 ops).
 */
export async function saveUserPositions(updates: Record<string, number>): Promise<void> {
  const batch = writeBatch(db);
  for (const [uid, position] of Object.entries(updates)) {
    batch.update(doc(db, 'users', uid), { position });
  }
  await batch.commit();
}

/* ── Courts ───────────────────────────────────────────────────────── */
export type CourtStatus = 'open' | 'locked';

/** Returns a map of courtId → status for all docs in the `courts` collection. */
export async function getCourtStatuses(): Promise<Record<string, CourtStatus>> {
  const snap = await getDocs(collection(db, 'courts'));
  const result: Record<string, CourtStatus> = {};
  snap.docs.forEach(d => {
    result[d.id] = (d.data().status as CourtStatus) ?? 'open';
  });
  return result;
}

/** Batch-write (upsert) all 12 courts with status = 'open'. */
export async function initCourts(courtCount: number): Promise<void> {
  const batch = writeBatch(db);
  for (let i = 1; i <= courtCount; i++) {
    batch.set(doc(db, 'courts', `court_${i}`), { status: 'open' });
  }
  await batch.commit();
}

/** Update the status of a single court. */
export async function updateCourtStatus(courtId: string, status: CourtStatus): Promise<void> {
  await updateDoc(doc(db, 'courts', courtId), { status });
}
