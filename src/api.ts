// SPDX-License-Identifier: GPL-3.0-or-later
import { getCookie } from "./utils";

/** App id used by the instagram.com web client */
const IG_APP_ID = "936619743392459";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
  /** Instagram's rate-limit / "please wait" responses */
  get isRateLimit() {
    return this.status === 429 || /feedback_required|please wait|rate/i.test(this.message);
  }
}

function headers(isPost: boolean): HeadersInit {
  const h: Record<string, string> = {
    "x-csrftoken": getCookie("csrftoken") ?? "",
    "x-ig-app-id": IG_APP_ID,
    "x-requested-with": "XMLHttpRequest",
    "x-instagram-ajax": "1",
  };
  if (isPost) h["content-type"] = "application/x-www-form-urlencoded";
  return h;
}

async function igFetch<T = any>(path: string, body?: Record<string, string>): Promise<T> {
  const isPost = body !== undefined;
  const res = await fetch(path, {
    method: isPost ? "POST" : "GET",
    credentials: "include",
    headers: headers(isPost),
    body: isPost ? new URLSearchParams(body).toString() : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${text.slice(0, 200)}`);
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError(res.status, "Non-JSON response (you may be logged out)");
  }
  if (data.status === "fail") throw new ApiError(res.status, data.message || "fail");
  return data as T;
}

export function currentUserId(): string {
  const id = getCookie("ds_user_id");
  if (!id) throw new Error("You do not seem to be logged in (no ds_user_id cookie).");
  return id;
}

// ---------------------------------------------------------------- Users

export interface IgUser {
  id: string;
  username: string;
  fullName: string;
  pic: string;
  verified: boolean;
  isPrivate: boolean;
}

function toUser(u: any): IgUser {
  return {
    id: String(u.pk ?? u.pk_id ?? u.id),
    username: u.username,
    fullName: u.full_name ?? "",
    pic: u.profile_pic_url ?? "",
    verified: !!u.is_verified,
    isPrivate: !!u.is_private,
  };
}

async function* friendshipList(kind: "followers" | "following", userId: string) {
  let maxId: string | undefined;
  do {
    const q = new URLSearchParams({ count: "100" });
    if (maxId) q.set("max_id", maxId);
    if (kind === "followers") q.set("search_surface", "follow_list_page");
    const data = await igFetch(`/api/v1/friendships/${userId}/${kind}/?${q}`);
    yield (data.users ?? []).map(toUser) as IgUser[];
    maxId = data.next_max_id ?? undefined;
  } while (maxId);
}

export const iterFollowers = (uid: string) => friendshipList("followers", uid);
export const iterFollowing = (uid: string) => friendshipList("following", uid);

export async function unfollow(userId: string) {
  await igFetch(`/api/v1/friendships/destroy/${userId}/`, {
    user_id: userId,
    container_module: "profile",
  });
}
