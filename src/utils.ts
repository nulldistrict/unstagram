// SPDX-License-Identifier: GPL-3.0-or-later
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const randomBetween = (min: number, max: number) =>
  Math.floor(min + Math.random() * Math.max(0, max - min));

export function getCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}

/** Abortable wait. */
export async function wait(ms: number, signal?: AbortSignal) {
  const step = 250;
  let left = ms;
  while (left > 0) {
    if (signal?.aborted) throw new AbortError();
    await sleep(Math.min(step, left));
    left -= step;
  }
}

export class AbortError extends Error {
  constructor() {
    super("Stopped");
  }
}

export function formatDuration(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
