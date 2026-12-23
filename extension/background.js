// Fetches the member's own Letterboxd export, once per click, using the sign-in already in this browser.
// It reads no passwords or cookies, stores nothing, and answers only to letterboxfree (see manifest.json).
const LETTERBOXD = 'https://letterboxd.com';

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.type !== 'get') return;
  getExport(message.openTab).then(reply, () => reply({ problem: 'offline' }));
  return true; // the answer comes later
});

// Pages that were open before the extension was added can't see it until they reload.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return;
  const url = chrome.runtime.getManifest().content_scripts[0].matches;
  for (const tab of await chrome.tabs.query({ url })) chrome.tabs.reload(tab.id);
});

async function getExport(openTab) {
  const first = await grab(`${LETTERBOXD}/data/export/`);
  if (first.zip || first.status === 0 || first.status === 429) return answer(first);
  // Letterboxd may only answer its own pages, so ask from one if it's open.
  const tabs = await chrome.tabs.query({ url: `${LETTERBOXD}/*` });
  for (const tab of tabs.slice(0, 3)) {
    try {
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: grab, args: [`${LETTERBOXD}/data/export/`] });
      if (result?.zip) return answer(result);
    } catch { /* that tab closed or is still loading */ }
  }
  if (openTab) await chrome.tabs.create({ url: `${LETTERBOXD}/sign-in/` });
  return answer(first);
}

const answer = ({ zip, status }) => (zip ? { zip } : { problem: status === 0 ? 'offline' : status === 429 || status >= 500 && status !== 503 ? 'busy' : 'signin' });

// Also runs inside a Letterboxd tab, so it can't use anything outside itself. Messages carry text, hence base64.
async function grab(url) {
  try {
    const r = await fetch(url, { credentials: 'include', cache: 'no-store' });
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes[0] !== 80 || bytes[1] !== 75) return { status: r.status };
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { zip: btoa(text) };
  } catch { return { status: 0 }; }
}
