// SPDX-License-Identifier: GPL-3.0-or-later
export interface Settings {
  /** Random wait between actions (ms) */
  actionDelayMin: number;
  actionDelayMax: number;
  /** Take a long break after this many actions */
  pauseEvery: number;
  pauseMs: number;
  /** Wait between pages while scanning lists (ms) */
  scanDelay: number;
  /** Items removed at once on activity pages */
  activityBatchSize: number;
  /** Unsending messages: wait between messages and breaks */
  dmDelayMin: number;
  dmDelayMax: number;
  dmPauseEvery: number;
  dmPauseMs: number;
}

const KEY = "unstagram:settings";

export const defaultSettings: Settings = {
  actionDelayMin: 4000,
  actionDelayMax: 8000,
  pauseEvery: 10,
  pauseMs: 5 * 60_000,
  scanDelay: 1200,
  activityBatchSize: 20,
  dmDelayMin: 2500,
  dmDelayMax: 5000,
  dmPauseEvery: 50,
  dmPauseMs: 2 * 60_000,
};

export function loadSettings(): Settings {
  try {
    return { ...defaultSettings, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { ...defaultSettings };
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export const settings: Settings = loadSettings();

const WL_KEY = "unstagram:whitelist";

export function loadWhitelist(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(WL_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

export function saveWhitelist(wl: Set<string>) {
  try {
    localStorage.setItem(WL_KEY, JSON.stringify([...wl]));
  } catch {
    /* ignore */
  }
}
