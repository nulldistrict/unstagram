# unstagram

A tool for Instagram that you paste into your browser's developer console. Nothing to install, no extension, no password: it uses the Instagram session that is already open in your browser.

**Website:** https://nulldistrict.github.io/unstagram/ (copy the script with one click)
Mirrors: [Codeberg Pages](https://erenkaplan.codeberg.page/unstagram/) · [SourceHut Pages](https://erenkaplan.srht.site/unstagram/)

## Features

| Tab | What it does |
| --- | --- |
| **Following** | Scans who you follow and who follows you. Lists accounts that don't follow you back, followers you don't follow, or everyone you follow, and unfollows the ones you select. Accounts you whitelist with ☆ are never unfollowed. |
| **Likes** | Lists posts you liked (owner, type, share date) and removes your like from the ones you select. |
| **Comments** | Lists your comments and deletes the ones you select. |
| **Reposts** | Lists posts you reposted and deletes the selected reposts (the original post is untouched). |
| **Story replies** | Lists your replies to stories (poll votes, emoji reactions, etc.) and deletes the ones you select. |
| **Messages** | Lists your DM chats. Loads your own messages (text, shares, photos…) from the chats you pick, lets you filter them by date, and unsends the selected ones for everyone. Other people's messages are never touched. |
| **Settings** | Wait times, break frequency and batch size (separate ones for messages). Stored in your browser. |

Every list has search, bulk selection and JSON export. Long operations can be cancelled with **Stop** at the bottom. The window follows Instagram's light or dark theme.

## Usage

1. Open the [website](https://nulldistrict.github.io/unstagram/) and press **Copy script**, or build it yourself: `npm install && npm run build` creates `dist/unstagram.js`.
2. On a computer, open [instagram.com](https://www.instagram.com) in your browser and log in.
3. Open the developer tools (`F12` / `Ctrl+Shift+J` / `Cmd+Option+J`) → **Console**.
4. Paste the script and press Enter.
   The first time, Chrome may ask you to type `allow pasting` before it lets you paste.

## How it works

- **Following:** calls the endpoints that instagram.com's own web client uses (`/api/v1/friendships/<id>/following|followers/`, `/api/v1/friendships/destroy/<id>/`) with your session cookies and `csrftoken`. See [src/api.ts](src/api.ts).
- **Likes, comments, reposts and story replies:** there is no usable web API that lists these (`/api/v1/feed/liked/` answers `useragent mismatch` from the browser, and the *Your activity* pages are rendered with Bloks). The pages are served with `X-Frame-Options: DENY`, so they cannot be put in an iframe either. The script therefore stays in the same tab and switches to the right page under *Your activity › Interactions* with Instagram's own in-page navigation (no reload). There it enters "Select" mode, scrolls to the end of the list and reads the rows. To delete, it ticks the selected rows and presses "Delete"/"Unlike". When it is done it takes you back to the page you started on. See [src/activity.ts](src/activity.ts).
- **Many likes:** the likes page re-renders the whole list every 9 items, which locks up the browser at 1000+ items. So after reading the first pages from the page, the script captures Instagram's own "next page" request (`…activity_center.liked_next`) and fetches the rest by replaying it straight from the network; the list is never drawn (~300 likes a minute, no freezing). See [src/bloks.ts](src/bloks.ts). If that fails it falls back to scrolling. **Keep the tab in front while scanning:** in a background tab the script waits.
- **Messages:** the old `/api/v1/direct_v2/` endpoints now return 404 on the web. The script calls the GraphQL queries that instagram.com's DM screen uses (`IGDThreadListOffMsysPaginationQuery`, `IGDMessageListOffMsysQuery`) and the unsend mutation (`IGDMessageUnsendDialogOffMsysMutation`) with the same session. The page does not change and nothing is drawn. Query ids (`doc_id`) can change as Instagram updates; if this breaks, look at the `DOCS` table at the top of [src/direct.ts](src/direct.ts).
- A list counts as finished when the loading spinner at the bottom disappears. If Instagram sends no new items for ~70 s, the scan stops and the log says the list may be incomplete.

## Safety and limits

- Instagram throttles actions done too quickly and can temporarily restrict your account. By default the script waits 4–8 s between actions and takes a 5 min break every 10 actions; when rate-limited it waits 10 min and retries once. Lowering these values increases the risk.
- Unsending messages waits 2.5–5 s between messages by default and takes a 2 min break every 50 messages.
- Deleted comments, removed likes and unsent messages cannot be restored. An unsent message disappears for everyone in the chat.
- Instagram's UI and internal endpoints can change without notice. The activity page selectors (`data-testid="bulk_action_checkbox"`, the rows' `aria-label` format) and button labels are kept in one place at the top of [src/activity.ts](src/activity.ts); if something breaks, look there first.
- This project is not affiliated with Instagram or Meta. Use it at your own risk.

## Development

```bash
npm install
npm run build      # dist/unstagram.js
npm run watch      # rebuild on change (not minified)
npm run typecheck  # TypeScript check
```

```
src/
  main.ts       entry point, instagram.com check
  app.ts        UI and tabs
  api.ts        Instagram web API calls (following)
  direct.ts     DM chats, messages and unsend (GraphQL)
  activity.ts   driver for the "Your activity" pages (same tab)
  bloks.ts      captures and replays the likes "next page" request
  queue.ts      action queue with waits, breaks and rate-limit handling
  listview.ts   list component with search, selection and paging
  settings.ts   settings and whitelist (localStorage)
  styles.ts     overlay styles
site/           website
scripts/
  build.mjs           esbuild bundle
  publish-pages.sh    publishes the website to Codeberg and SourceHut Pages
```

### Website

- **GitHub Pages** is deployed by [.github/workflows/pages.yml](.github/workflows/pages.yml) on every push to `main`: it builds the script and publishes `site/` together with `unstagram.js`.
- **Codeberg Pages and SourceHut Pages** are published from your machine with `npm run pages` (or `npm run pages -- codeberg` / `npm run pages -- sourcehut`). The working tree must be clean.
  - Codeberg serves the repository's `pages` branch; each run replaces it with one new commit holding the built site.
  - SourceHut needs the [`hut`](https://sr.ht/~xenrox/hut/) CLI, logged in once with `hut init`.

## Mirrors

- GitHub: https://github.com/nulldistrict/unstagram
- Codeberg: https://codeberg.org/erenkaplan/unstagram
- SourceHut: https://git.sr.ht/~erenkaplan/unstagram

## License

[GPL-3.0-or-later](LICENSE). Copyright © 2026 Eren Kaplan.

## Credits

Inspired by [InstagramUnfollowers](https://github.com/davidarroyo1234/InstagramUnfollowers) and, for unsending messages, [uninsta](https://github.com/dustfeather/uninsta).
