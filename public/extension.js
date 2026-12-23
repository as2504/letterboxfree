// Talks to the letterboxfree browser extension (see extension/), which hands over the member's own export.
export const STORE_URL = ''; // the Chrome Web Store page, once it's published
export const hasExtension = () => document.documentElement.dataset.extension === 'on';

const PROBLEMS = {
  offline: 'Couldn’t reach Letterboxd. Check your connection and try again.',
  busy: 'Letterboxd is busy right now. Try again in a few minutes.',
  reload: 'The extension was just updated. Reload this page and try again.',
  signin: 'Letterboxd says you’re not signed in. Sign in there, then click Get my stats again.',
};

// Resolves with the export's bytes. Failures carry a `problem`, so the page can wait for a sign-in.
export function askExtension(openTab, win = window, timeout = 120000) {
  return new Promise((resolve, reject) => {
    const fail = (problem) => reject(Object.assign(new Error(PROBLEMS[problem] ?? PROBLEMS.offline), { problem }));
    const on = (e) => {
      if (e.source !== win || e.origin !== win.location.origin || e.data?.type !== 'letterboxfree:got') return;
      stop();
      if (typeof e.data.zip !== 'string') return fail(e.data.problem);
      try { resolve(Uint8Array.from(atob(e.data.zip), (c) => c.charCodeAt(0)).buffer); } catch { fail('busy'); }
    };
    const timer = setTimeout(() => { stop(); fail('busy'); }, timeout);
    const stop = () => { clearTimeout(timer); win.removeEventListener('message', on); };
    win.addEventListener('message', on);
    win.postMessage({ type: 'letterboxfree:get', openTab }, win.location.origin);
  });
}
