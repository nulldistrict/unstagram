// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Instagram DMs (Direct) via instagram.com's own GraphQL queries.
 *
 * The old `/api/v1/direct_v2/…` REST endpoints return 404 on the web. The web client
 * loads the inbox and messages with Relay GraphQL (`/api/graphql`, `doc_id` + `variables`).
 * The query ids (doc_id) can change as Instagram updates its UI; if this breaks, the
 * `DOCS` table below is the first place to look. The unsend mutation was inspired by
 * github.com/dustfeather/uninsta.
 *
 * Session tokens (fb_dtsg, lsd) are read from the page's own module system (`require`),
 * falling back to the page's inline scripts.
 */
import { ApiError, currentUserId } from "./api";
import { getCookie } from "./utils";

const IG_APP_ID = "936619743392459";

const DOCS = {
  threads: { name: "IGDThreadListOffMsysPaginationQuery", id: "29461858216751557" },
  messages: { name: "IGDMessageListOffMsysQuery", id: "26252548844395561" },
  unsend: { name: "IGDMessageUnsendDialogOffMsysMutation", id: "24812777031749983" },
};

// ---------------------------------------------------------------- session

interface Session {
  dtsg: string;
  lsd: string;
  /** Relay "actor" id */
  av: string;
  /** DM mailbox id (interop fbid) */
  mailbox: string;
}

function pageModule(name: string): any {
  try {
    const req = (window as any).require;
    return typeof req === "function" ? req(name) : null;
  } catch {
    return null;
  }
}

function fromScripts(re: RegExp): string | null {
  for (const s of document.querySelectorAll("script:not([src])")) {
    const m = s.textContent?.match(re);
    if (m) return m[1];
  }
  return null;
}

let session: Session | null = null;

function getSession(): Session {
  if (session) return session;
  const dtsg = pageModule("DTSGInitialData")?.token ?? fromScripts(/"DTSGInitialData",\[\],\{"token":"([^"]+)"/);
  const lsd = pageModule("LSD")?.token ?? fromScripts(/"LSD",\[\],\{"token":"([^"]+)"/);
  const user = pageModule("CurrentUserInitialData");
  const mailbox = user?.IG_USER_EIMU ?? fromScripts(/"IG_USER_EIMU":"(\d+)"/);
  const av = user?.ACCOUNT_ID ?? fromScripts(/"ACCOUNT_ID":"(\d+)"/) ?? "0";
  if (!dtsg || !lsd) throw new Error("Could not find Instagram's session tokens. Reload the page and run the script again.");
  if (!mailbox) throw new Error("Could not find your DM mailbox id. Reload the page and run the script again.");
  return (session = { dtsg, lsd, av, mailbox });
}

async function gql(doc: { name: string; id: string }, variables: Record<string, unknown>): Promise<any> {
  const s = getSession();
  const body = new URLSearchParams({
    av: s.av,
    __d: "www",
    __user: "0",
    __a: "1",
    __comet_req: "7",
    fb_dtsg: s.dtsg,
    lsd: s.lsd,
    fb_api_caller_class: "RelayModern",
    fb_api_req_friendly_name: doc.name,
    server_timestamps: "true",
    variables: JSON.stringify(variables),
    doc_id: doc.id,
  });
  const res = await fetch("/api/graphql", {
    method: "POST",
    credentials: "include",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-csrftoken": getCookie("csrftoken") ?? "",
      "x-fb-friendly-name": doc.name,
      "x-fb-lsd": s.lsd,
      "x-ig-app-id": IG_APP_ID,
    },
    body,
  });
  const text = (await res.text()).replace(/^for \(;;\);/, "");
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${text.slice(0, 200)}`);
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    // In streamed (@defer) responses the first line holds the main data.
    try {
      json = JSON.parse(text.split("\n")[0]);
    } catch {
      throw new ApiError(res.status, "Non-JSON response (you may be logged out)");
    }
  }
  if (json.errors?.length) {
    const e = json.errors[0];
    const msg = [e.summary, e.description || e.message].filter(Boolean).join(": ");
    throw new ApiError(/rate|limit|wait|spam/i.test(msg) ? 429 : res.status, msg || "GraphQL error");
  }
  if (!json.data) throw new ApiError(res.status, "Empty response");
  return json.data;
}

// ---------------------------------------------------------------- chats

export interface DmThread {
  key: string;
  /** id used by the message list query */
  fbid: string;
  /** long id used by the unsend mutation */
  igid: string;
  title: string;
  sub: string;
  thumb: string;
  href: string;
  isGroup: boolean;
  lastActivity: number;
}

const dateFmt = (ms: number) =>
  ms ? new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";

function toThread(t: any): DmThread {
  const others: any[] = (t.users ?? []).filter((u: any) => String(u.id) !== String(t.viewer_id));
  const names = others.map((u) => u.username).filter(Boolean);
  const title = t.thread_title || names.join(", ") || "(untitled chat)";
  const last = Number(t.last_activity_timestamp_ms) || 0;
  return {
    key: String(t.thread_fbid),
    fbid: String(t.thread_fbid),
    igid: String(t.thread_id),
    title,
    sub: [t.is_group ? `Group · ${others.length + 1} people` : names[0] && t.thread_title ? "@" + names[0] : "", dateFmt(last)]
      .filter(Boolean)
      .join(" · "),
    thumb: t.thread_image_url || others[0]?.profile_pic_url || "",
    href: `/direct/t/${t.thread_fbid}/`,
    isGroup: !!t.is_group,
    lastActivity: last,
  };
}

/** Yields the inbox chats page by page (newest first). */
export async function* iterThreads(folder = "INBOX") {
  const s = getSession();
  let cursor: string | null = null;
  for (;;) {
    const data = await gql(DOCS.threads, {
      count: 15,
      cursor,
      folder,
      id: s.mailbox,
      newer_than_timestamp_ms: null,
      __relay_internal__pv__IGDMaxUnreadMessagesCountrelayprovider: 5,
      __relay_internal__pv__IGDPinnedThreadsRenderEnabledGKrelayprovider: true,
      __relay_internal__pv__IGDThreadListActionsEnabledGKrelayprovider: true,
    });
    const conn = data?.fetch__SlideMailbox?.threads_by_folder;
    if (!conn) throw new ApiError(200, "Unexpected inbox response");
    yield (conn.edges ?? [])
      .map((e: any) => e?.node?.as_ig_direct_thread)
      .filter((t: any) => t?.thread_fbid && t?.thread_id)
      .map(toThread) as DmThread[];
    cursor = conn.page_info?.end_cursor ?? null;
    if (!conn.page_info?.has_next_page || !cursor) return;
  }
}

// ---------------------------------------------------------------- messages

export interface DmMessage {
  /** mid.$… */
  key: string;
  threadIgid: string;
  threadFbid: string;
  thread: string;
  text: string;
  kind: string;
  timestamp: number;
}

const KIND_LABELS: Record<string, string> = {
  TEXT: "text",
  MESSAGE_INLINE_SHARE: "share",
  MONTAGE_SHARE_XMA: "story share",
  IMAGE: "photo",
  VIDEO: "video",
  AUDIO: "voice message",
  STICKER: "sticker",
  ANIMATED_IMAGE: "GIF",
  LIKE: "like",
};

function messageText(n: any): string {
  const c = n.content ?? {};
  return (
    n.text_body ||
    c.text_body ||
    c.xma_text_body ||
    c.xma?.title_text ||
    c.xma?.caption_body_text ||
    ""
  ).trim();
}

/**
 * Yields a chat's messages page by page, newest first, keeping only the ones the user
 * sent. `seen`: total number of messages scanned so far.
 */
export async function* iterMyMessages(t: DmThread) {
  const me = currentUserId();
  let after: string | null = null;
  let seen = 0;
  for (;;) {
    const data = await gql(DOCS.messages, {
      id: t.fbid,
      first: 20,
      after,
      before: null,
      last: null,
      newer_than_message_id: null,
      older_than_message_id: null,
      __relay_internal__pv__IGDInitialMessagePageCountrelayprovider: 20,
      __relay_internal__pv__IGDEnableOffMsysPinnedMessagesQErelayprovider: false,
    });
    const conn = data?.fetch__SlideThread?.as_ig_direct_thread?.slide_messages;
    if (!conn) throw new ApiError(200, "Unexpected messages response");
    const nodes: any[] = (conn.edges ?? []).map((e: any) => e?.node).filter(Boolean);
    seen += nodes.length;
    const mine: DmMessage[] = nodes
      .filter((n) => String(n.sender?.igid ?? "") === me && n.message_id)
      .map((n) => {
        const kind = KIND_LABELS[n.content_type] ?? String(n.content_type ?? "message").toLowerCase();
        return {
          key: String(n.message_id),
          threadIgid: t.igid,
          threadFbid: t.fbid,
          thread: t.title,
          text: messageText(n),
          kind,
          timestamp: Number(n.timestamp_ms) || 0,
        };
      });
    yield { mine, seen };
    after = conn.page_info?.end_cursor ?? null;
    if (!conn.page_info?.has_next_page || !after) return;
  }
}

export const messageDate = dateFmt;

/** Unsends a message for everyone in the chat. */
export async function unsendMessage(m: DmMessage) {
  const data = await gql(DOCS.unsend, { message_id: m.key, send_data: { thread_id: m.threadIgid } });
  if (data.direct_unsend_message === null) throw new ApiError(200, "Instagram did not unsend the message");
}
