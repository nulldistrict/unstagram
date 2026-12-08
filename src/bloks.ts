// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Capturing and replaying the activity page's "next page" Bloks request.
 *
 * Why: the likes page re-renders the whole list every 9 items; with 1000+ items every
 * append locks the page for hundreds of ms and the browser stops responding. If we capture
 * the page's own request (`…activity_center.liked_next`) once and replay it with the same
 * session fields, changing only the `cursor`, we can read the list without drawing it.
 *
 * Response format (in the decoded Bloks "lispy" text):
 *   item:  (dkc, "media_id", "short_code", "product_type", (ety, N), "image_url", "location", "icon", "margin", "accessibility_label")
 *   next:  "com.instagram.privacy.activity_center.liked_next", (f4i, (dkc, "page_size", …), (dkc, "9", "<params>", "<cursor>", "<container>", "<element>"))
 * No next means the list has ended.
 */

export interface MediaRow {
  id: string;
  code: string;
  url: string;
  label: string;
}

export interface NextParams {
  page_size: string;
  activity_center_params: string;
  cursor: string;
  container_id: string;
  element_id: string;
}

const S = '"((?:[^"\\\\]|\\\\.)*)"';

function unquote(s: string) {
  try {
    return JSON.parse(`"${s}"`) as string;
  } catch {
    return s;
  }
}

function lispyStrings(o: unknown, acc: string[] = []): string[] {
  if (typeof o === "string") {
    if (o.includes("(dkc")) acc.push(o);
  } else if (o && typeof o === "object") {
    for (const v of Object.values(o)) lispyStrings(v, acc);
  }
  return acc;
}

const ITEM_RE = new RegExp(`\\(dkc, ${S}, ${S}, ${S}, \\(ety, (\\d+)\\), ${S}, ${S}, ${S}, ${S}, ${S}\\)`, "g");

function nextRe(action: string) {
  const a = action.replace(/\./g, "\\.");
  return new RegExp(
    `"${a}", \\(f4i, \\(dkc, "page_size", "activity_center_params", "cursor", "container_id", "element_id"\\), \\(dkc, ${S}, ${S}, ${S}, ${S}, ${S}\\)\\)`,
  );
}

export function parseMediaPage(text: string, action: string): { rows: MediaRow[]; next: NextParams | null } {
  const obj = JSON.parse(text.replace(/^for \(;;\);/, ""));
  const src = lispyStrings(obj).join("\n");
  const rows: MediaRow[] = [];
  for (const m of src.matchAll(ITEM_RE)) {
    if (!/^\d+_\d+$/.test(m[1])) continue;
    rows.push({ id: unquote(m[1]), code: unquote(m[2]), url: unquote(m[5]), label: unquote(m[9]) });
  }
  const n = src.match(nextRe(action));
  const next = n
    ? {
        page_size: unquote(n[1]),
        activity_center_params: unquote(n[2]),
        cursor: unquote(n[3]),
        container_id: unquote(n[4]),
        element_id: unquote(n[5]),
      }
    : null;
  return { rows, next };
}

/** Wraps `window.fetch` and captures the first Bloks request whose URL contains `action` (body + response). */
export class NextCapture {
  private orig: typeof fetch;
  request: { url: string; body: string } | null = null;
  response: string | null = null;

  constructor(private action: string) {
    this.orig = window.fetch;
    const self = this;
    window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
      const p = self.orig.call(window, input, init);
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!self.request && url.includes(self.action)) {
        const b = init?.body;
        const body = b instanceof URLSearchParams ? b.toString() : typeof b === "string" ? b : null;
        if (body) {
          self.request = { url, body };
          p.then((r) => r.clone().text())
            .then((t) => (self.response = t))
            .catch(() => {});
        }
      }
      return p;
    } as typeof fetch;
  }

  restore() {
    window.fetch = this.orig;
  }

  /** Replays the captured request with new paging parameters. */
  async fetchNext(params: NextParams): Promise<string> {
    if (!this.request) throw new Error("No Bloks request was captured");
    const q = new URLSearchParams(this.request.body);
    q.set("params", JSON.stringify(params));
    const res = await this.orig.call(window, this.request.url, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: q.toString(),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Instagram returned ${res.status}`);
    return text;
  }
}
