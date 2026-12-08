// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Driver for Instagram's "Your activity" pages.
 *
 * Instagram has no usable web API that lists your comments or likes
 * (`/api/v1/feed/liked/` answers "useragent mismatch" from the browser and the pages are
 * rendered with Bloks), and the pages are served with `X-Frame-Options: DENY`, so they
 * cannot be put in an iframe either. The script therefore stays in the same tab, switches
 * to the activity page with Instagram's own client-side routing (pushState + popstate, no
 * reload) and drives its DOM. Our overlay stays on top of the page meanwhile.
 *
 * Instagram's UI changes often: selectors and button labels are kept in one place below.
 */
import { MediaRow, NextCapture, parseMediaPage } from "./bloks";
import { AbortError, randomBetween, sleep, wait } from "./utils";

export const ACTIVITY_PATHS = {
  comments: "/your_activity/interactions/comments",
  likes: "/your_activity/interactions/likes",
  reposts: "/your_activity/interactions/reposts",
  story_replies: "/your_activity/interactions/story_replies",
};

export type ActivityKind = keyof typeof ACTIVITY_PATHS;

const SEL = {
  checkbox: '[data-testid="bulk_action_checkbox"]',
  postThumb: '[data-testid="post_collection_item"] img',
  scrollRoot: '[data-testid$="_container_non_empty_state"]',
};

/** Button labels as Instagram shows them, in English and Turkish. */
const WORDS = {
  select: ["Select", "Seç"],
  comments: ["Delete", "Sil"],
  likes: ["Unlike", "Beğenmekten Vazgeç", "Beğeniyi Kaldır"],
  reposts: ["Delete", "Sil"],
  story_replies: ["Delete", "Sil"],
};

export interface ActivityItem {
  key: string;
  /** "user · 18w" for comments, "@owner · Reel" for likes, "Reel" for reposts */
  title: string;
  /** Comment text for comments, share date for likes and reposts, reply text for story replies */
  sub: string;
  thumb: string;
  /** Link to the post when known (likes read from the network) */
  href?: string;
}

const norm = (s: string) => s.trim().toLowerCase();

const EMPTY_MSG =
  "Instagram shows this list as empty. If you do have items, Instagram may have temporarily limited your activity page " +
  "(this can happen after many deletions). Open instagram.com/your_activity yourself to check; if it is empty there too, try again in a few hours.";

/** Stable file name of an image URL ("…_n.jpg"); the query string is signed and changes. */
function imageId(src: string) {
  if (!src) return "";
  try {
    return new URL(src, location.href).pathname.split("/").pop() ?? "";
  } catch {
    return "";
  }
}

const IMG = "#img:";
const DUP = /#dup\d+$/;
const makeKey = (base: string, img: string) => (img ? base + IMG + img : base);

function parseKey(key: string) {
  const [base, img = ""] = key.replace(DUP, "").split(IMG);
  return { base, img };
}

function navigate(path: string) {
  history.pushState({}, "", path);
  dispatchEvent(new PopStateEvent("popstate", { state: {} }));
}

/**
 * Like / repost row: "Carousel with 8 items, 1 of 18, by @user, shared October 29, 2026"
 * (reposts have no ", by @…"). Produces the same key from DOM rows and from network responses.
 */
function mediaItem(label: string, thumb: string, code = ""): ActivityItem {
  const clean = label.replace(/, \d+ of \d+/, "");
  const m = clean.match(/^(.*?)(?:, by (@\S+?))?, shared (.*)$/);
  let title = "";
  let sub = clean;
  if (m) {
    title = m[2] ? `${m[2]} · ${m[1]}` : m[1];
    sub = `Shared ${m[3]}`;
  }
  // Posts shared by the same account on the same day carry the same text; when the image
  // is loaded they are told apart by its file name. Otherwise matching uses the text only.
  const item: ActivityItem = { key: makeKey(`${title}|${sub}`, imageId(thumb)), title, sub, thumb };
  if (code) item.href = `/p/${code}/`;
  return item;
}

export class ActivityDriver {
  private returnTo: string;

  constructor(private kind: ActivityKind, private log: (m: string) => void) {
    this.returnTo = location.pathname + location.search;
  }

  // ------------------------------------------------------------ navigation

  /** Opens (or reopens) the activity page. If already there, visits another tab first to refresh the list. */
  async open(signal?: AbortSignal) {
    const target = ACTIVITY_PATHS[this.kind];
    if (location.pathname.startsWith("/your_activity/")) {
      const other = this.kind === "likes" ? ACTIVITY_PATHS.comments : ACTIVITY_PATHS.likes;
      navigate(other);
      await wait(1500, signal);
    }
    navigate(target);
    await wait(800, signal);
    await this.waitFor(
      () => this.findByText(WORDS.select) || this.isEmpty(),
      30_000,
      signal,
      "The activity page did not load (no 'Select' button found).",
    );
  }

  /** Takes the user back to the page the script was started on. */
  close() {
    if (location.pathname + location.search !== this.returnTo) navigate(this.returnTo);
  }

  /** Whether Instagram shows the list as empty ("You haven't liked anything" etc.). */
  private isEmpty() {
    return /_empty_state"/.test(document.body.innerHTML) && !document.querySelector(SEL.scrollRoot);
  }

  // ------------------------------------------------------------ DOM helpers

  private async waitFor<T>(fn: () => T, timeout: number, signal?: AbortSignal, errMsg = "Timed out") {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (signal?.aborted) throw new AbortError();
      const v = fn();
      if (v) return v;
      await sleep(300);
    }
    throw new Error(errMsg);
  }

  /** Finds the innermost element whose text matches exactly (our UI lives in a shadow DOM, so it never matches). */
  private findByText(words: string[], root: ParentNode = document): HTMLElement | null {
    const w = words.map(norm);
    for (const el of Array.from(root.querySelectorAll<HTMLElement>("span, div"))) {
      if (w.includes(norm(el.textContent || "")) && !Array.from(el.children).some((c) => w.includes(norm(c.textContent || ""))))
        return el;
    }
    return null;
  }

  /**
   * The action button in the bottom bar. Instagram puts the same aria-label on two nested
   * elements; the outer one has `pointer-events: none` and swallows the click, so we pick
   * the clickable one.
   */
  private findAction(words: string[]): HTMLElement | null {
    const sel = words.map((w) => `[role="button"][aria-label="${w}"]`).join(",");
    const all = Array.from(document.querySelectorAll<HTMLElement>(sel));
    const clickable = all.filter((el) => getComputedStyle(el).pointerEvents !== "none");
    return clickable[clickable.length - 1] ?? all[all.length - 1] ?? null;
  }

  /**
   * Finds the button in the confirmation dialog. The page also holds an empty
   * `role="dialog"`, so we look for a dialog with a <button> whose text matches rather
   * than taking the first dialog.
   */
  private findConfirm(words: string[]): HTMLElement | null {
    const w = words.map(norm);
    return (
      Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="dialog"] [role="button"]')).find(
        (b) => w.includes(norm(b.innerText || b.textContent || "")),
      ) ?? null
    );
  }

  private click(el: Element) {
    const t = (el.closest('[role="button"], button') as HTMLElement) ?? (el as HTMLElement);
    t.click();
  }

  private checkboxes() {
    return Array.from(document.querySelectorAll<HTMLElement>(SEL.checkbox));
  }

  private rowOf(cb: HTMLElement) {
    return (cb.closest('[role="button"][aria-label]') as HTMLElement) ?? cb.parentElement!;
  }

  /** The widest container of a checkbox that holds no other checkbox. */
  private boxOf(cb: HTMLElement) {
    let el = cb;
    while (el.parentElement && el.parentElement.querySelectorAll(SEL.checkbox).length === 1) el = el.parentElement;
    return el;
  }

  private describe(cb: HTMLElement): ActivityItem {
    const label = (this.rowOf(cb).getAttribute("aria-label") || "").trim();
    let title = "";
    let sub = label;
    let thumb = "";

    const firstImg = (root: Element, sel = "img") =>
      Array.from(root.querySelectorAll<HTMLImageElement>(sel)).find((i) => i.src)?.src ?? "";
    // The key comes from the row text only: thumbnails load as they scroll into view, so
    // their src may be set or empty on each visit, and the position ("1 of 18") and the
    // relative time ("18w") can change too. None of these go into the key.
    let key: string;

    if (this.kind === "comments") {
      // "user commented 18w, comment text"
      const m = label.match(/^(\S+) commented ([^,]+), ([\s\S]*)$/);
      if (m) {
        title = `${m[1]} · ${m[2]}`;
        sub = m[3];
      }
      thumb = firstImg(this.boxOf(cb), SEL.postThumb);
      key = `${m ? m[1] : ""}|${sub}`;
    } else if (this.kind === "story_replies") {
      // The row label is always "Select media"; the information is in the row text:
      // "user voted good Poll from account 1y"
      const text = (this.boxOf(cb).innerText || "").replace(/\s+/g, " ").trim();
      const m = text.match(/^(.*) (\d+[smhdwy])$/);
      sub = m ? m[1] : text;
      title = m ? m[2] : "";
      thumb = firstImg(this.boxOf(cb));
      key = sub;
    } else {
      return mediaItem(label, firstImg(this.rowOf(cb)));
    }
    return { key, title, sub, thumb };
  }

  private scroller(): HTMLElement {
    let el: HTMLElement | null = this.checkboxes()[0] ?? null;
    while (el) {
      const s = getComputedStyle(el);
      if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight) return el;
      el = el.parentElement;
    }
    return document.scrollingElement as HTMLElement;
  }

  private async enterSelectMode(signal?: AbortSignal) {
    if (this.checkboxes().length) return;
    const btn = this.findByText(WORDS.select);
    if (!btn) throw new Error("No 'Select' button found");
    this.click(btn);
    await this.waitFor(() => this.checkboxes().length > 0, 10_000, signal, "Selection checkboxes did not appear");
  }

  /** The loading spinner under the list: while it is there, Instagram has more items to send. */
  private hasSpinner() {
    const sc = this.scroller();
    return !!sc.querySelector('[role="progressbar"]');
  }

  /**
   * Scrolls to the end of the list. The list counts as finished when the item count has not
   * changed for a few rounds AND the loading spinner is gone. If the spinner stays but no new
   * items arrive for ~70 s, it gives up. Time spent with the tab in the background does not
   * count, because the browser throttles the page then. Returns true if the list really ended.
   */
  private async scrollToEnd(
    signal?: AbortSignal,
    onProgress?: (n: number) => void,
    stopWhen?: () => boolean,
  ): Promise<boolean> {
    let last = -1;
    let stable = 0;
    let warnedHidden = false;
    for (;;) {
      if (signal?.aborted) throw new AbortError();
      if (stopWhen?.()) return true;

      if (document.hidden) {
        if (!warnedHidden) {
          this.log("The tab is in the background: Instagram stops loading. Keep this tab in front to continue.");
          warnedHidden = true;
        }
        await wait(1000, signal);
        continue;
      }
      warnedHidden = false;

      const sc = this.scroller();
      if (stable > 0) {
        // When loading stalls, moving the spinner out of view and back triggers the next page
        sc.scrollTop = Math.max(0, sc.scrollTop - 600);
        await wait(300, signal);
      }
      sc.scrollTop = 1e9;
      await wait(1500, signal);

      const n = this.checkboxes().length;
      onProgress?.(n);
      stable = n === last ? stable + 1 : 0;
      last = n;

      if (stable >= 3 && !this.hasSpinner()) return true;
      if (stable >= 40) return false;
    }
  }

  private keyed() {
    const seen = new Map<string, number>();
    return this.checkboxes().map((cb) => {
      const item = this.describe(cb);
      const n = seen.get(item.key) ?? 0;
      seen.set(item.key, n + 1);
      if (n) item.key += `#dup${n}`;
      return { cb, item };
    });
  }

  /**
   * Matches the items on the page against the target keys. Exact keys first, then (when one
   * of the images has not loaded yet) the text alone. Each target goes to at most one item.
   */
  private match(targets: Set<string>) {
    const cur = this.keyed();
    const hits: { cb: HTMLElement; target: string }[] = [];
    const usedTargets = new Set<string>();
    const usedCbs = new Set<HTMLElement>();
    for (const k of cur) {
      if (targets.has(k.item.key) && !usedTargets.has(k.item.key)) {
        hits.push({ cb: k.cb, target: k.item.key });
        usedTargets.add(k.item.key);
        usedCbs.add(k.cb);
      }
    }
    for (const k of cur) {
      if (usedCbs.has(k.cb)) continue;
      const c = parseKey(k.item.key);
      for (const t of targets) {
        if (usedTargets.has(t)) continue;
        const p = parseKey(t);
        if (p.base === c.base && (!p.img || !c.img)) {
          hits.push({ cb: k.cb, target: t });
          usedTargets.add(t);
          usedCbs.add(k.cb);
          break;
        }
      }
    }
    return hits;
  }

  // ------------------------------------------------------------ operations

  async scan(signal?: AbortSignal, onProgress?: (n: number) => void): Promise<ActivityItem[]> {
    if (this.kind === "likes") return this.scanLikes(signal, onProgress);
    try {
      await this.open(signal);
      if (this.isEmpty()) {
        this.log(EMPTY_MSG);
        return [];
      }
      await this.enterSelectMode(signal);
      const complete = await this.scrollToEnd(signal, onProgress);
      if (!complete) {
        this.log("Instagram has not sent new items for a long time; the list may be incomplete. Wait a bit and scan again.");
      }
      return this.keyed().map((k) => k.item);
    } finally {
      this.close();
    }
  }

  /**
   * Likes: reads the first pages from the page, captures Instagram's first "next page"
   * request and fetches the rest by replaying that request (see bloks.ts), so 1000+ items
   * are never drawn on the page. Without a capture (short list, or Instagram changed) it
   * falls back to scrolling.
   */
  private async scanLikes(signal?: AbortSignal, onProgress?: (n: number) => void): Promise<ActivityItem[]> {
    const action = "com.instagram.privacy.activity_center.liked_next";
    const cap = new NextCapture(action);
    try {
      await this.open(signal);
      if (this.isEmpty()) {
        this.log(EMPTY_MSG);
        return [];
      }
      await this.enterSelectMode(signal);
      const ended = await this.scrollToEnd(signal, onProgress, () => !!cap.response);

      if (!cap.response) {
        if (!ended) this.log("Instagram has not sent new items for a long time; the list may be incomplete.");
        return this.keyed().map((k) => k.item);
      }

      const items = this.keyed().map((k) => k.item);
      const seen = new Set(items.map((i) => i.key));
      const add = (rows: MediaRow[]) => {
        for (const r of rows) {
          const it = mediaItem(r.label, r.url, r.code);
          if (!seen.has(it.key)) {
            seen.add(it.key);
            items.push(it);
          }
        }
        onProgress?.(items.length);
      };

      let page = parseMediaPage(cap.response, action);
      if (!page.rows.length && !page.next) {
        this.log("Could not read the likes response; continuing by scrolling the page (slow).");
        await this.scrollToEnd(signal, onProgress);
        return this.keyed().map((k) => k.item);
      }
      this.log("Reading likes directly from Instagram (without drawing them on the page).");
      add(page.rows);

      let failures = 0;
      while (page.next) {
        if (signal?.aborted) throw new AbortError();
        if (document.hidden) {
          await wait(1000, signal);
          continue;
        }
        await wait(randomBetween(250, 600), signal);
        try {
          page = parseMediaPage(await cap.fetchNext(page.next), action);
          failures = 0;
          add(page.rows);
        } catch (e) {
          if (++failures >= 4) {
            this.log(`Error while reading likes: ${(e as Error).message}. The list may be incomplete.`);
            break;
          }
          await wait(5000 * failures, signal);
        }
      }
      return items;
    } finally {
      cap.restore();
      this.close();
    }
  }

  /**
   * Selects and removes the items with the given keys in batches. The page is reloaded
   * before each batch so the list is current.
   */
  async remove(
    keys: string[],
    batchSize: number,
    signal: AbortSignal,
    onBatch: (removedKeys: string[]) => void,
    pauseBetween: () => Promise<void>,
  ) {
    const remaining = new Set(keys);
    const actionWords = WORDS[this.kind];
    try {
      while (remaining.size) {
        await this.open(signal);
        if (this.isEmpty()) throw new Error(EMPTY_MSG);
        await this.enterSelectMode(signal);

        const pick = () => this.match(remaining);
        await this.scrollToEnd(signal, undefined, () => pick().length >= batchSize);
        const batch = pick().slice(0, batchSize);
        if (!batch.length) {
          this.log(`${remaining.size} item(s) not found on the page (they may already be gone).`);
          break;
        }

        for (const { cb } of batch) {
          this.click(this.rowOf(cb));
          await sleep(200);
        }
        await sleep(500);
        this.log(`${batch.length} item(s) selected, pressing '${actionWords[0]}'…`);

        const action = await this.waitFor(
          () => this.findAction(actionWords),
          5_000,
          signal,
          `No '${actionWords[0]}' button found`,
        );
        this.click(action);

        const confirm = await this.waitFor(
          () => this.findConfirm(actionWords),
          8_000,
          signal,
          "The confirmation dialog did not open (the button press may not have registered).",
        );
        await sleep(300);
        this.click(confirm);
        this.log("Confirmation dialog accepted.");
        await this.waitFor(() => !this.findConfirm(actionWords), 10_000, signal, "The confirmation dialog did not close.");
        await wait(3000, signal);

        // Were they really removed? Items still on the page count as not removed.
        const stillThere = new Set(this.match(new Set(batch.map((b) => b.target))).map((h) => h.target));
        const failed = batch.filter((b) => stillThere.has(b.target));
        if (failed.length === batch.length) {
          throw new Error("Instagram did not apply the removal; the items are still listed.");
        }
        if (failed.length) this.log(`${failed.length} item(s) could not be removed; retrying in the next round.`);

        const removed = batch.map((b) => b.target).filter((k) => !stillThere.has(k));
        removed.forEach((k) => remaining.delete(k));
        onBatch(removed);
        if (remaining.size) await pauseBetween();
      }
    } finally {
      this.close();
    }
  }
}
