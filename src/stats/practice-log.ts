/**
 * Practice log: one row per graded attempt (EVALUATE), stored in IndexedDB.
 * Powers the "your progress" strip in the song picker: totals, recent
 * activity histogram, average accuracy and a day streak.
 */

import { openDB } from "../engine/midi-storage";

export interface PracticeEntry {
  id?: number;
  t: number; // Date.now()
  track: string;
  bpm: number;
  accuracy: number; // 0..1
  passed: boolean;
}

export interface PracticeSummary {
  attempts: number;
  songs: number;
  avgAccuracy: number; // 0..1
  streakDays: number; // consecutive days (incl. today/yesterday) with attempts
  last14: number[]; // attempts per day, oldest first (14 buckets)
}

export async function logPractice(entry: PracticeEntry): Promise<void> {
  const db = await openDB();
  const tx = db.transaction("practice-log", "readwrite");
  tx.objectStore("practice-log").add(entry);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getPracticeSummary(): Promise<PracticeSummary> {
  const db = await openDB();
  const tx = db.transaction("practice-log", "readonly");
  const all = await new Promise<PracticeEntry[]>((resolve, reject) => {
    const req = tx.objectStore("practice-log").getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();

  const empty: PracticeSummary = {
    attempts: 0,
    songs: 0,
    avgAccuracy: 0,
    streakDays: 0,
    last14: new Array(14).fill(0),
  };
  if (all.length === 0) return empty;

  const songs = new Set(all.map((e) => e.track));
  const avg = all.reduce((s, e) => s + (e.accuracy || 0), 0) / all.length;

  // Bucket attempts into the last 14 UTC-ish local days
  const today0 = new Date();
  today0.setHours(0, 0, 0, 0);
  const dayIdx = (t: number) =>
    Math.floor((new Date(t).setHours(0, 0, 0, 0) - today0.getTime()) / DAY_MS);

  const last14 = new Array(14).fill(0);
  const days = new Set<number>();
  for (const e of all) {
    const d = dayIdx(e.t);
    days.add(d);
    if (d >= 0 && d < 14) last14[13 - d]++; // oldest on the left
  }

  // Streak: today counts, or start from yesterday if nothing today yet
  let streak = 0;
  let cursor = days.has(0) ? 0 : days.has(-1) ? -1 : null;
  while (cursor !== null && days.has(cursor)) {
    streak++;
    cursor--;
  }

  return {
    attempts: all.length,
    songs: songs.size,
    avgAccuracy: avg,
    streakDays: streak,
    last14,
  };
}

export async function clearPracticeLog(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction("practice-log", "readwrite");
  tx.objectStore("practice-log").clear();
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
