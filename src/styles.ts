// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The visual language of Instagram's web UI: system font, thin gray separators, a blue
 * primary button, gray secondary buttons, destructive actions in red text, round avatars
 * and an uppercase tab bar like the profile tabs. The theme follows the page's current
 * theme (`data-theme` is set by App).
 */
export const css = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap {
  --bg: #ffffff; --fg: #000000; --muted: #737373; --line: #dbdbdb; --soft: #efefef; --hover: #fafafa;
  --elev: #ffffff; --blue: #0095f6; --blue-hover: #1877f2; --link: #00376b; --red: #ed4956;
  --scrim: rgba(0,0,0,.65);
  position: fixed; inset: 0; z-index: 2147483647; background: var(--scrim);
  display: flex; align-items: center; justify-content: center;
  font: 14px/18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: var(--fg); -webkit-font-smoothing: antialiased;
}
.wrap[data-theme=dark] {
  --bg: #000000; --fg: #f5f5f5; --muted: #a8a8a8; --line: #262626; --soft: #363636; --hover: #121212;
  --elev: #262626; --link: #e0f1ff; --scrim: rgba(0,0,0,.75);
}
.app {
  background: var(--bg); width: min(960px, calc(100vw - 32px)); height: min(88vh, 100vh);
  border-radius: 12px; display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid var(--line);
}
@media (max-width: 640px) { .app { width: 100vw; border-radius: 0; height: 100vh; border: 0; } }

/* header: centered with a thin rule, like Instagram's modal headers */
header { position: relative; display: flex; align-items: center; justify-content: center; height: 48px; border-bottom: 1px solid var(--line); flex: none; }
header h1 { font-size: 16px; line-height: 24px; font-weight: 700; margin: 0; display: flex; align-items: center; gap: 8px; }
/* a "u" inside a colorful story-style ring */
header .mark {
  width: 26px; height: 26px; border-radius: 50%; flex: none; padding: 2px;
  background: conic-gradient(from 200deg, #feda75, #fa7e1e, #d62976, #962fbf, #4f5bd5, #feda75);
  display: grid;
}
header .mark::after {
  content: "u"; border-radius: 50%; background: var(--bg); border: 2px solid var(--bg);
  display: grid; place-items: center; font-size: 13px; line-height: 1; font-weight: 700; padding-bottom: 2px;
}
header .close { position: absolute; right: 8px; top: 8px; }

/* tabs: uppercase like the profile tabs, underlined when active */
nav { display: flex; justify-content: center; gap: 4px 28px; border-bottom: 1px solid var(--line); overflow-x: auto; flex: none; padding: 0 16px; scrollbar-width: none; }
nav button {
  border: 0; border-radius: 0; background: none; padding: 0; height: 44px; margin-bottom: -1px;
  font-size: 12px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase;
  color: var(--muted); border-bottom: 1px solid transparent; white-space: nowrap;
}
nav button:hover:not(:disabled) { background: none; color: var(--fg); }
nav button.active { color: var(--fg); border-bottom-color: var(--fg); }

main { flex: 1; overflow: hidden; display: flex; flex-direction: column; min-height: 0; }
.panel { display: flex; flex-direction: column; flex: 1; min-height: 0; padding: 16px 20px; gap: 12px; overflow-y: auto; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.hint { color: var(--muted); font-size: 12px; line-height: 16px; margin: 0; }

/* buttons: blue primary, gray secondary, red-text destructive, text-only "ghost" */
button {
  font: inherit; font-weight: 600; cursor: pointer; border-radius: 8px; padding: 7px 16px;
  border: 0; background: var(--soft); color: var(--fg); line-height: 18px;
}
button:hover:not(:disabled) { filter: brightness(.94); }
.wrap[data-theme=dark] button:hover:not(:disabled) { filter: brightness(1.2); }
button:disabled { opacity: .4; cursor: default; }
button.primary { background: var(--blue); color: #fff; }
button.primary:hover:not(:disabled) { background: var(--blue-hover); filter: none; }
button.danger { color: var(--red); }
button.ghost { background: none; color: var(--blue); padding: 7px 8px; }
button.ghost:hover:not(:disabled) { color: var(--link); filter: none; }
button.icon { background: none; color: var(--fg); padding: 4px 8px; font-size: 18px; font-weight: 400; }

select, input[type=search], input[type=number], input[type=date] {
  font: inherit; color: var(--fg); background: var(--soft); border: 0;
  border-radius: 8px; padding: 7px 12px; outline: none; color-scheme: inherit;
}
.wrap[data-theme=dark] select, .wrap[data-theme=dark] input { color-scheme: dark; }
input[type=search]::placeholder { color: var(--muted); }
select:focus, input:focus { box-shadow: 0 0 0 1px var(--muted); }

/* lists */
.listview { display: flex; flex-direction: column; flex: 1; min-height: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
.toolbar { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.toolbar input { flex: 1; min-width: 140px; }
.list { overflow-y: auto; flex: 1; scrollbar-width: thin; }
.row { display: flex; align-items: center; gap: 12px; padding: 8px 16px; cursor: pointer; }
.row:hover { background: var(--hover); }
.row.disabled { opacity: .45; cursor: default; }
.row img { width: 44px; height: 44px; object-fit: cover; flex: none; border-radius: 4px; background: var(--soft); }
.row img.avatar { border-radius: 50%; }
.row .body { flex: 1; min-width: 0; }
.row .title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row .sub { color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row a { color: inherit; text-decoration: none; }
.row a:hover { color: var(--muted); }

/* checkbox: Instagram's round check mark */
.row input[type=checkbox] {
  appearance: none; -webkit-appearance: none; margin: 0; flex: none; cursor: pointer;
  width: 22px; height: 22px; border-radius: 50%; border: 1.5px solid var(--muted); display: grid; place-items: center;
}
.row input[type=checkbox]:checked { background: var(--blue); border-color: var(--blue); }
.row input[type=checkbox]:checked::after {
  content: ""; width: 6px; height: 11px; margin-top: -2px;
  border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg);
}
.row input[type=checkbox]:disabled { cursor: default; }

.badge { font-size: 12px; padding: 0 6px; border-radius: 4px; background: var(--soft); color: var(--muted); margin-left: 6px; font-weight: 400; }
.badge.verified { background: var(--blue); color: #fff; border-radius: 50%; width: 14px; height: 14px; padding: 0; display: inline-grid; place-items: center; font-size: 9px; vertical-align: 1px; }
.empty { padding: 48px 24px; text-align: center; color: var(--muted); }
.more { margin: 8px auto; display: block; }
.muted { color: var(--muted); font-size: 12px; }

footer { border-top: 1px solid var(--line); padding: 8px 20px; display: flex; gap: 12px; align-items: center; flex: none; }
footer .status { flex: 1; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.log { max-height: 96px; overflow-y: auto; font: 12px/16px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted);
  padding: 8px 20px; border-top: 1px solid var(--line); white-space: pre-wrap; flex: none; scrollbar-width: thin; }

.split { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 16px; flex: 1; min-height: 0; }
.split > .col { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
@media (max-width: 640px) { .split { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); } }

.settings { display: grid; grid-template-columns: minmax(0, 1fr) 120px; gap: 12px 16px; align-items: center; max-width: 560px; }
.settings label { font-size: 14px; }
.settings input { text-align: right; }
`;
