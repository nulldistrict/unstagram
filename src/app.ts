// SPDX-License-Identifier: GPL-3.0-or-later
import { ActivityDriver, ActivityItem, ActivityKind } from "./activity";
import { IgUser, currentUserId, iterFollowers, iterFollowing, unfollow } from "./api";
import { DmMessage, DmThread, iterMyMessages, iterThreads, messageDate, unsendMessage } from "./direct";
import { clear, h } from "./dom";
import { ListView } from "./listview";
import { runQueue } from "./queue";
import { defaultSettings, loadWhitelist, saveSettings, saveWhitelist, settings, Settings } from "./settings";
import { css } from "./styles";
import { AbortError, downloadJson, formatDuration, randomBetween, wait } from "./utils";

interface ActivityTexts {
  noun: string;
  scanLabel: string;
  removeLabel: string;
  button: string;
  ask: (n: number) => string;
  file: string;
  hint: string;
}

const ACTIVITY_TEXTS: Record<ActivityKind, ActivityTexts> = {
  likes: {
    noun: "likes",
    scanLabel: "Scanning likes",
    removeLabel: "Removing likes",
    button: "Unlike selected",
    ask: (n) => `Remove your like from ${n} post(s)?`,
    file: "likes.json",
    hint: "Likes are listed and removed through Instagram's 'Your activity › Likes' page.",
  },
  comments: {
    noun: "comments",
    scanLabel: "Scanning comments",
    removeLabel: "Deleting comments",
    button: "Delete selected",
    ask: (n) => `Delete ${n} comment(s)? This cannot be undone.`,
    file: "comments.json",
    hint: "Comments are listed and deleted through Instagram's 'Your activity › Comments' page.",
  },
  reposts: {
    noun: "reposts",
    scanLabel: "Scanning reposts",
    removeLabel: "Deleting reposts",
    button: "Delete selected",
    ask: (n) => `Delete ${n} repost(s)? This cannot be undone.`,
    file: "reposts.json",
    hint: "Reposts are listed and deleted through Instagram's 'Your activity › Reposts' page. Deleting only removes your repost; the original post is untouched.",
  },
  story_replies: {
    noun: "story replies",
    scanLabel: "Scanning story replies",
    removeLabel: "Deleting story replies",
    button: "Delete selected",
    ask: (n) => `Delete ${n} story repl(ies)? This cannot be undone.`,
    file: "story-replies.json",
    hint: "Story replies (poll votes, emoji reactions, etc.) are listed and deleted through Instagram's 'Your activity › Story replies' page.",
  },
};

/** Instagram's current theme: the brightness of the page background, else the system theme. */
function pageTheme(): "light" | "dark" {
  for (const el of [document.body, document.documentElement]) {
    const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
    if (m && m.length >= 3 && (m.length < 4 || Number(m[3]) > 0)) {
      const [r, g, b] = m.map(Number);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128 ? "dark" : "light";
    }
  }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export class App {
  private host: HTMLElement;
  private logEl!: HTMLElement;
  private statusEl!: HTMLElement;
  private stopBtn!: HTMLButtonElement;
  private main!: HTMLElement;
  private controller: AbortController | null = null;
  private busyButtons = new Set<HTMLButtonElement>();

  constructor() {
    this.host = h("div", { id: "unstagram-root" });
    const shadow = this.host.attachShadow({ mode: "open" });
    shadow.append(h("style", null, css), this.build());
    document.body.append(this.host);
    this.log("Ready. Pick a tab and press 'Scan' to start.");
  }

  destroy() {
    this.controller?.abort();
    this.host.remove();
  }

  // ------------------------------------------------------------ skeleton

  private build() {
    this.main = h("main");
    this.statusEl = h("div", { class: "status" }, "Idle");
    this.stopBtn = h("button", { class: "danger", disabled: true, onclick: () => this.controller?.abort() }, "Stop");
    this.logEl = h("div", { class: "log" });

    const tabs: [string, () => HTMLElement][] = [
      ["Following", () => this.followPanel()],
      ["Likes", () => this.activityPanel("likes")],
      ["Comments", () => this.activityPanel("comments")],
      ["Reposts", () => this.activityPanel("reposts")],
      ["Story replies", () => this.activityPanel("story_replies")],
      ["Messages", () => this.dmPanel()],
      ["Settings", () => this.settingsPanel()],
    ];
    const panels = new Map<string, HTMLElement>();
    const nav = h("nav");
    const show = (name: string, btn: HTMLButtonElement) => {
      nav.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      if (!panels.has(name)) panels.set(name, tabs.find((t) => t[0] === name)![1]());
      clear(this.main);
      this.main.append(panels.get(name)!);
    };
    for (const [name] of tabs) {
      const b: HTMLButtonElement = h("button", { onclick: () => show(name, b) }, name);
      nav.append(b);
    }

    const app = h(
      "div",
      { class: "app" },
      h(
        "header",
        null,
        h("h1", null, h("span", { class: "mark" }), "unstagram"),
        h("button", { class: "icon close", title: "Close", onclick: () => this.destroy() }, "✕"),
      ),
      nav,
      this.main,
      this.logEl,
      h("footer", null, this.statusEl, this.stopBtn),
    );
    queueMicrotask(() => show("Following", nav.querySelector("button")!));
    return h("div", { class: "wrap", "data-theme": pageTheme() }, app);
  }

  log(msg: string) {
    const t = new Date().toLocaleTimeString();
    this.logEl.append(`[${t}] ${msg}\n`);
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  status(msg: string) {
    this.statusEl.textContent = msg;
  }

  private actionBtn(label: string, cls: string, fn: () => void) {
    const b = h("button", { class: cls, onclick: fn }, label);
    this.busyButtons.add(b);
    return b;
  }

  /** Runs one long operation at a time; handles stopping and error logging. */
  private async run(label: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (this.controller) return;
    this.controller = new AbortController();
    this.busyButtons.forEach((b) => (b.disabled = true));
    this.stopBtn.disabled = false;
    this.status(label + "…");
    this.log(label + " started.");
    try {
      await fn(this.controller.signal);
      this.log(label + " finished.");
    } catch (e) {
      if (e instanceof AbortError) this.log(label + " stopped.");
      else {
        console.error("[unstagram]", e);
        this.log(`Error: ${(e as Error).message}`);
      }
    } finally {
      this.controller = null;
      this.busyButtons.forEach((b) => (b.disabled = false));
      this.stopBtn.disabled = true;
      this.status("Idle");
    }
  }

  // ------------------------------------------------------------ Following

  private followPanel() {
    type Row = IgUser & { iFollow: boolean; followsMe: boolean };
    const whitelist = loadWhitelist();
    let mode: "nonFollowers" | "fans" | "following" = "nonFollowers";

    const list = new ListView<Row>({
      key: (u) => u.id,
      searchText: (u) => u.username + " " + u.fullName,
      selectable: (u) => u.iFollow && !whitelist.has(u.id),
      emptyText: "No scan yet.",
      render: (u) => {
        const star = h(
          "button",
          {
            class: "ghost icon",
            title: whitelist.has(u.id) ? "Remove from whitelist" : "Add to whitelist (never unfollowed)",
            onclick: (e: Event) => {
              e.preventDefault();
              if (whitelist.has(u.id)) whitelist.delete(u.id);
              else whitelist.add(u.id);
              saveWhitelist(whitelist);
              list.render();
            },
          },
          whitelist.has(u.id) ? "★" : "☆",
        );
        return h(
          "div",
          { class: "body", style: { display: "flex", alignItems: "center", gap: "10px" } },
          h("img", { class: "avatar", src: u.pic, loading: "lazy", referrerPolicy: "no-referrer" }),
          h(
            "div",
            { class: "body" },
            h(
              "div",
              { class: "title" },
              h("a", { href: `/${u.username}/`, target: "_blank" }, u.username),
              u.verified && h("span", { class: "badge verified", title: "Verified account" }, "✓"),
              u.isPrivate && h("span", { class: "badge" }, "private"),
              u.followsMe && u.iFollow && h("span", { class: "badge" }, "mutual"),
            ),
            h("div", { class: "sub" }, u.fullName),
          ),
          star,
        );
      },
    });

    const applyMode = () =>
      list.setFilter((u) =>
        mode === "nonFollowers" ? u.iFollow && !u.followsMe : mode === "fans" ? u.followsMe && !u.iFollow : u.iFollow,
      );
    applyMode();

    const modeSel = h(
      "select",
      {
        onchange: (e: Event) => {
          mode = (e.target as HTMLSelectElement).value as typeof mode;
          applyMode();
        },
      },
      h("option", { value: "nonFollowers" }, "Not following you back"),
      h("option", { value: "fans" }, "Followers you don't follow"),
      h("option", { value: "following" }, "Everyone you follow"),
    );

    const scan = () =>
      this.run("Scanning follow lists", async (signal) => {
        const uid = currentUserId();
        const map = new Map<string, Row>();
        let n = 0;
        for await (const page of iterFollowing(uid)) {
          for (const u of page) map.set(u.id, { ...u, iFollow: true, followsMe: false });
          n += page.length;
          this.status(`Following: ${n}`);
          await wait(settings.scanDelay, signal);
        }
        n = 0;
        for await (const page of iterFollowers(uid)) {
          for (const u of page) {
            const ex = map.get(u.id);
            if (ex) ex.followsMe = true;
            else map.set(u.id, { ...u, iFollow: false, followsMe: true });
          }
          n += page.length;
          this.status(`Followers: ${n}`);
          await wait(settings.scanDelay, signal);
        }
        const rows = [...map.values()];
        list.setItems(rows);
        const non = rows.filter((r) => r.iFollow && !r.followsMe).length;
        this.log(
          `Following ${rows.filter((r) => r.iFollow).length}, ${rows.filter((r) => r.followsMe).length} followers, ${non} not following you back.`,
        );
      });

    const doUnfollow = () => {
      const sel = list.selectedItems().filter((u) => u.iFollow && !whitelist.has(u.id));
      if (!sel.length) return this.log("Select accounts to unfollow.");
      if (!confirm(`Unfollow ${sel.length} account(s)?`)) return;
      this.run("Unfollowing", async (signal) => {
        let i = 0;
        await runQueue(sel, (u) => unfollow(u.id), signal, {
          log: (m) => this.log(m),
          onDone: (u) => {
            u.iFollow = false;
            list.render();
            this.status(`Unfollowed: ${++i}/${sel.length} (@${u.username})`);
          },
          onError: (u, e) => this.log(`@${u.username}: ${(e as Error).message}`),
        });
      });
    };

    return h(
      "section",
      { class: "panel" },
      h(
        "div",
        { class: "actions" },
        this.actionBtn("Scan", "primary", scan),
        modeSel,
        this.actionBtn("Unfollow selected", "danger", doUnfollow),
        h("button", { class: "ghost", onclick: () => downloadJson("following.json", list.getItems()) }, "Download JSON"),
      ),
      h("p", { class: "hint" }, "Accounts you whitelist with ☆ are never unfollowed."),
      list.el,
    );
  }

  // ------------------------------------------------------------ Likes / Comments / Reposts / Story replies

  private activityPanel(kind: ActivityKind) {
    const t = ACTIVITY_TEXTS[kind];
    const list = new ListView<ActivityItem>(this.rowListOptions("No scan yet."));

    const scan = () =>
      this.run(t.scanLabel, async (signal) => {
        const d = new ActivityDriver(kind, (m) => this.log(m));
        const items = await d.scan(signal, (n) => this.status(`Loaded: ${n}`));
        list.setItems(items);
        this.log(`Found ${items.length} ${t.noun}.`);
      });

    const remove = () => {
      const sel = list.selectedItems();
      if (!sel.length) return this.log(`Select some ${t.noun} first.`);
      if (!confirm(t.ask(sel.length))) return;
      this.run(t.removeLabel, (signal) => this.activityRemove(kind, sel.map((r) => r.key), list, signal));
    };

    return h(
      "section",
      { class: "panel" },
      h(
        "div",
        { class: "actions" },
        this.actionBtn("Scan", "primary", scan),
        this.actionBtn(t.button, "danger", remove),
        h("button", { class: "ghost", onclick: () => downloadJson(t.file, list.getItems()) }, "Download JSON"),
      ),
      h("p", { class: "hint" }, t.hint, " The page behind this window changes during the scan and comes back when it is done."),
      list.el,
    );
  }

  private async activityRemove<T extends { key: string }>(
    kind: ActivityKind,
    keys: string[],
    list: ListView<T>,
    signal: AbortSignal,
  ) {
    const d = new ActivityDriver(kind, (m) => this.log(m));
    let total = 0;
    try {
      await d.remove(
        keys,
        settings.activityBatchSize,
        signal,
        (removed) => {
          total += removed.length;
          list.removeKeys(removed);
          this.status(`Processed: ${total}/${keys.length}`);
        },
        () => wait(randomBetween(settings.actionDelayMin, settings.actionDelayMax) * 2, signal),
      );
    } finally {
      d.close();
    }
  }

  private rowListOptions(emptyText: string, avatar = false) {
    return {
      key: (r: { key: string }) => r.key,
      searchText: (r: { title: string; sub: string }) => r.title + " " + r.sub,
      emptyText,
      render: (r: { thumb: string; title: string; sub: string; href?: string }) =>
        h(
          "div",
          { class: "body", style: { display: "flex", alignItems: "center", gap: "10px" } },
          h("img", { class: avatar ? "avatar" : null, src: r.thumb || null, loading: "lazy", referrerPolicy: "no-referrer" }),
          h(
            "div",
            { class: "body" },
            r.title &&
              h("div", { class: "title" }, r.href ? h("a", { href: r.href, target: "_blank" }, r.title) : r.title),
            h("div", { class: "sub", title: r.sub }, r.sub),
          ),
        ),
    };
  }

  // ------------------------------------------------------------ Messages (DM)

  private dmPanel() {
    const threads = new ListView<DmThread>({
      ...this.rowListOptions("Press 'Scan chats' first.", true),
      key: (t) => t.key,
      searchText: (t) => t.title + " " + t.sub,
    });
    const messages = new ListView<DmMessage>({
      key: (m) => m.key,
      searchText: (m) => m.text + " " + m.thread + " " + m.kind,
      emptyText: "Select chats on the left and press 'Load my messages'.",
      render: (m) =>
        h(
          "div",
          { class: "body" },
          h("div", { class: "title", title: m.text }, m.text || `[${m.kind}]`),
          h("div", { class: "sub" }, [m.thread, m.text ? m.kind : "", messageDate(m.timestamp)].filter(Boolean).join(" · ")),
        ),
    });

    let before = 0;
    const dateInput = h("input", {
      type: "date",
      title: "Only show messages sent before this date",
      onchange: (e: Event) => {
        const v = (e.target as HTMLInputElement).value;
        before = v ? new Date(v + "T00:00:00").getTime() : 0;
        messages.setFilter((m) => !before || m.timestamp < before);
      },
    });

    const scanThreads = () =>
      this.run("Scanning chats", async (signal) => {
        const all: DmThread[] = [];
        for await (const page of iterThreads()) {
          all.push(...page);
          threads.setItems([...all]);
          this.status(`Chats: ${all.length}`);
          await wait(randomBetween(400, 900), signal);
        }
        this.log(`Found ${all.length} chats.`);
      });

    const loadMessages = () => {
      const sel = threads.selectedItems();
      if (!sel.length) return this.log("Select at least one chat on the left first.");
      this.run("Loading messages", async (signal) => {
        const all: DmMessage[] = [];
        messages.setItems([]);
        for (const [i, t] of sel.entries()) {
          let mine = 0;
          for await (const page of iterMyMessages(t)) {
            all.push(...page.mine);
            mine += page.mine.length;
            messages.setItems([...all]);
            this.status(`${i + 1}/${sel.length} ${t.title}: ${page.seen} messages scanned, ${mine} yours`);
            await wait(randomBetween(400, 900), signal);
          }
          this.log(`${t.title}: found ${mine} of your messages.`);
        }
        this.log(`Listed ${all.length} of your messages in total.`);
      });
    };

    const doUnsend = () => {
      const sel = messages.selectedItems();
      if (!sel.length) return this.log("Select messages to unsend.");
      const avg = (settings.dmDelayMin + settings.dmDelayMax) / 2;
      const pauses = settings.dmPauseEvery > 0 ? Math.floor((sel.length - 1) / settings.dmPauseEvery) : 0;
      const eta = formatDuration(sel.length * (avg + 500) + pauses * settings.dmPauseMs);
      if (!confirm(`Unsend ${sel.length} message(s)?\nThey are removed for everyone in the chat and cannot be recovered.\nEstimated time: ~${eta}`))
        return;
      this.run("Unsending messages", async (signal) => {
        let i = 0;
        await runQueue(
          sel,
          (m) => unsendMessage(m),
          signal,
          {
            log: (m) => this.log(m),
            onDone: (m) => {
              messages.removeKeys([m.key]);
              this.status(`Unsent: ${++i}/${sel.length}`);
            },
            onError: (m, e) => this.log(`${messageDate(m.timestamp)} "${(m.text || m.kind).slice(0, 40)}": ${(e as Error).message}`),
          },
          {
            delayMin: settings.dmDelayMin,
            delayMax: settings.dmDelayMax,
            pauseEvery: settings.dmPauseEvery,
            pauseMs: settings.dmPauseMs,
          },
        );
        this.log(`Unsent ${i} message(s).`);
      });
    };

    return h(
      "section",
      { class: "panel" },
      h(
        "p",
        { class: "hint" },
        "Lists your own messages in your chats and unsends the ones you select, for everyone. Other people's messages are never touched.",
      ),
      h(
        "div",
        { class: "split" },
        h(
          "div",
          { class: "col" },
          h(
            "div",
            { class: "actions" },
            this.actionBtn("Scan chats", "primary", scanThreads),
            this.actionBtn("Load my messages", "", loadMessages),
          ),
          threads.el,
        ),
        h(
          "div",
          { class: "col" },
          h(
            "div",
            { class: "actions" },
            this.actionBtn("Unsend selected", "danger", doUnsend),
            h("label", { class: "muted" }, "Before: ", dateInput),
            h("button", { class: "ghost", onclick: () => downloadJson("messages.json", messages.getItems()) }, "Download JSON"),
          ),
          messages.el,
        ),
      ),
    );
  }

  // ------------------------------------------------------------ Settings

  private settingsPanel() {
    const fields: [keyof Settings, string, number][] = [
      ["actionDelayMin", "Minimum wait between actions (s)", 1000],
      ["actionDelayMax", "Maximum wait between actions (s)", 1000],
      ["pauseEvery", "Take a break every N actions", 1],
      ["pauseMs", "Break length (min)", 60_000],
      ["scanDelay", "Wait between scanned pages (s)", 1000],
      ["activityBatchSize", "Batch size on activity pages", 1],
      ["dmDelayMin", "Messages: minimum wait between unsends (s)", 1000],
      ["dmDelayMax", "Messages: maximum wait between unsends (s)", 1000],
      ["dmPauseEvery", "Messages: take a break every N unsends", 1],
      ["dmPauseMs", "Messages: break length (min)", 60_000],
    ];
    const grid = h("div", { class: "settings" });
    const inputs = new Map<keyof Settings, HTMLInputElement>();
    const fill = () => fields.forEach(([k, , mul]) => (inputs.get(k)!.value = String(settings[k] / mul)));
    for (const [k, label] of fields) {
      const inp = h("input", { type: "number", min: "0", step: "any" });
      inputs.set(k, inp);
      grid.append(h("label", null, label), inp);
    }
    fill();
    const save = () => {
      for (const [k, , mul] of fields) {
        const v = Number(inputs.get(k)!.value);
        if (Number.isFinite(v) && v >= 0) settings[k] = Math.round(v * mul);
      }
      if (settings.actionDelayMax < settings.actionDelayMin) settings.actionDelayMax = settings.actionDelayMin;
      if (settings.dmDelayMax < settings.dmDelayMin) settings.dmDelayMax = settings.dmDelayMin;
      saveSettings(settings);
      fill();
      this.log("Settings saved.");
    };
    const reset = () => {
      Object.assign(settings, defaultSettings);
      saveSettings(settings);
      fill();
      this.log("Settings reset to defaults.");
    };
    return h(
      "section",
      { class: "panel" },
      h(
        "p",
        { class: "hint" },
        "Lowering the waits too much can get your account temporarily restricted. The defaults are on the safe side.",
      ),
      grid,
      h("div", { class: "actions" }, h("button", { class: "primary", onclick: save }, "Save"), h("button", { onclick: reset }, "Reset to defaults")),
    );
  }
}
