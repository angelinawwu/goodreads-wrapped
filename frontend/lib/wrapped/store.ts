import type { WrappedStats } from './types';

/**
 * Hands the computed stats from the upload page to the story. Kept in memory for the
 * client-side navigation, and in sessionStorage so a refresh doesn't lose the story.
 */
const KEY = 'gw-stats-v2'; // v2 added shelf facts and backfill
let current: WrappedStats | null = null;

export function saveStats(stats: WrappedStats) {
  current = stats;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(stats));
  } catch {
    // Private mode or storage full: the in-memory copy still works until a refresh
  }
}

export function loadStats(): WrappedStats | null {
  if (current) return current;
  try {
    const saved = sessionStorage.getItem(KEY);
    current = saved ? JSON.parse(saved) : null;
  } catch {
    current = null;
  }
  return current;
}

export function clearStats() {
  current = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear
  }
}
