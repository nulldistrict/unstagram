// SPDX-License-Identifier: GPL-3.0-or-later
import { ApiError } from "./api";
import { settings } from "./settings";
import { AbortError, formatDuration, randomBetween, wait } from "./utils";

export interface QueueHooks<T> {
  onDone?: (item: T, index: number) => void;
  onError?: (item: T, err: unknown) => void;
  log: (msg: string) => void;
}

export interface QueuePacing {
  delayMin: number;
  delayMax: number;
  pauseEvery: number;
  pauseMs: number;
}

const defaultPacing = (): QueuePacing => ({
  delayMin: settings.actionDelayMin,
  delayMax: settings.actionDelayMax,
  pauseEvery: settings.pauseEvery,
  pauseMs: settings.pauseMs,
});

/**
 * Processes items one by one: waits a random time between them, takes a break at set
 * intervals, and on a rate limit waits a long time and retries once.
 */
export async function runQueue<T>(
  items: T[],
  fn: (item: T) => Promise<void>,
  signal: AbortSignal,
  hooks: QueueHooks<T>,
  pacing: QueuePacing = defaultPacing(),
) {
  let done = 0;
  for (let i = 0; i < items.length; i++) {
    if (signal.aborted) throw new AbortError();
    const item = items[i];
    try {
      await fn(item);
    } catch (e) {
      if (e instanceof ApiError && e.isRateLimit) {
        const ms = Math.max(pacing.pauseMs, 10 * 60_000);
        hooks.log(`Instagram rate-limited us. Waiting ${formatDuration(ms)}…`);
        await wait(ms, signal);
        try {
          await fn(item);
        } catch (e2) {
          hooks.onError?.(item, e2);
          hooks.log("Still rate-limited; stopped. Try again later.");
          return done;
        }
      } else {
        hooks.onError?.(item, e);
        continue;
      }
    }
    done++;
    hooks.onDone?.(item, i);
    if (i === items.length - 1) break;
    if (pacing.pauseEvery > 0 && done % pacing.pauseEvery === 0) {
      hooks.log(`${done} done, taking a ${formatDuration(pacing.pauseMs)} break…`);
      await wait(pacing.pauseMs, signal);
    } else {
      await wait(randomBetween(pacing.delayMin, pacing.delayMax), signal);
    }
  }
  return done;
}
