// SPDX-License-Identifier: GPL-3.0-or-later
import { App } from "./app";

declare global {
  interface Window {
    __unstagram?: App;
    __UNSTAGRAM_DEV__?: boolean;
  }
}

(() => {
  if (!window.__UNSTAGRAM_DEV__ && !/(^|\.)instagram\.com$/.test(location.hostname)) {
    alert("unstagram only works on instagram.com. Go to instagram.com and log in first.");
    return;
  }
  window.__unstagram?.destroy();
  window.__unstagram = new App();
})();
