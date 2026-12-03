// Optional daily token budget (EMERALD_DAILY_TOKEN_BUDGET). Counts the input
// and output tokens that cloud providers report, per local calendar day, and
// refuses new cloud requests once the day's total reaches the budget. Local
// providers (Ollama) cost nothing and are not counted or blocked.
//
// The running total is kept in a small JSON file next to the server so a
// restart does not reset it. The file holds only the day, the token count and
// the request count: never prompts, answers or model names.

import { readFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';

/**
 * @typedef {{ day: string, tokens: number, requests: number }} BudgetState
 * @typedef {{ allowed: true } | { allowed: false, used: number, limit: number, retryAfterSec: number }} BudgetCheck
 */

/** @param {number} ms */
export function dayKey(ms) {
  const d = new Date(ms);
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Seconds until the next local midnight. */
function secondsToMidnight(ms) {
  const next = new Date(ms);
  next.setHours(24, 0, 0, 0);
  return Math.max(1, Math.ceil((next.getTime() - ms) / 1000));
}

/**
 * @param {{
 *   dailyTokens?: number | null,
 *   file?: string | null,
 *   now?: () => number,
 *   onError?: (message: string) => void,
 * }} options
 */
export function createBudget({ dailyTokens, file = null, now = Date.now, onError = () => {} }) {
  const limit = typeof dailyTokens === 'number' && dailyTokens > 0 ? Math.floor(dailyTokens) : null;
  /** @type {BudgetState} */
  let state = { day: dayKey(now()), tokens: 0, requests: 0 };

  if (limit !== null && file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (typeof saved?.day === 'string' && Number.isFinite(saved.tokens)) {
        state = { day: saved.day, tokens: Math.max(0, Number(saved.tokens)), requests: Math.max(0, Number(saved.requests) || 0) };
      }
    } catch {
      // No file yet, or unreadable: start from zero.
    }
  }

  const rollover = () => {
    const today = dayKey(now());
    if (state.day !== today) state = { day: today, tokens: 0, requests: 0 };
  };

  /** @type {Promise<void>} */
  let writing = Promise.resolve();
  const persist = () => {
    if (!file) return writing;
    const snapshot = JSON.stringify(state);
    const target = file;
    writing = writing
      .then(async () => {
        const tmp = `${target}.tmp`;
        await writeFile(tmp, snapshot, 'utf8');
        await rename(tmp, target);
      })
      .catch(() => onError('could not save the token budget file'));
    return writing;
  };

  return {
    enabled: limit !== null,
    /** @returns {BudgetCheck} */
    check() {
      if (limit === null) return { allowed: true };
      rollover();
      if (state.tokens >= limit) {
        return { allowed: false, used: state.tokens, limit, retryAfterSec: secondsToMidnight(now()) };
      }
      return { allowed: true };
    },
    /** @param {{ inputTokens: number | null, outputTokens: number | null } | null} usage */
    record(usage) {
      if (limit === null || !usage) return;
      rollover();
      state.tokens += (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
      state.requests += 1;
      void persist();
    },
    /** For /health: the limit and today's usage (no content). */
    snapshot() {
      if (limit === null) return null;
      rollover();
      return { dailyTokens: limit, usedToday: state.tokens, requestsToday: state.requests, day: state.day };
    },
    /** Resolves when pending writes are done (tests). */
    flush() {
      return writing;
    },
  };
}
