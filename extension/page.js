// Runs on letterboxfree only. Tells the page the extension is here and passes its request on.
document.documentElement.dataset.extension = 'on';
addEventListener('message', async (e) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.type !== 'letterboxfree:get') return;
  let answer;
  try { answer = await chrome.runtime.sendMessage({ type: 'get', openTab: e.data.openTab === true }); }
  catch { answer = { problem: 'reload' }; } // the extension was updated or restarted under this page
  postMessage({ type: 'letterboxfree:got', ...(answer ?? { problem: 'reload' }) }, location.origin);
});
