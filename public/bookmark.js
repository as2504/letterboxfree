// The "Get my stats" bookmark. It runs on letterboxd.com when the member clicks it, asks Letterboxd
// for their own data export once, and hands the file to a letterboxfree tab. No server sees it.
export const LETTERBOXD = 'https://letterboxd.com';
const READY = 'letterboxfree:ready', EXPORT = 'letterboxfree:export';

export const bookmarkCode = (site) => `javascript:${encodeURIComponent(`(()=>{
const site=${JSON.stringify(site)};
if(location.origin!=='${LETTERBOXD}'){if(confirm('This works on letterboxd.com. Go there now? Then click the bookmark again.'))location.href='${LETTERBOXD}/';return}
const tab=open(site+'/#import');
if(!tab){alert('Your browser blocked the letterboxfree tab. Allow pop-ups for letterboxd.com, then click the bookmark again.');return}
const ready=new Promise(done=>addEventListener('message',function on(e){if(e.source===tab&&e.origin===site&&e.data==='${READY}'){removeEventListener('message',on);done()}}));
const file=fetch('/data/export/').then(async r=>{const zip=await r.arrayBuffer(),b=new Uint8Array(zip);return b[0]===80&&b[1]===75?{zip}:{error:r.status}}).catch(()=>({error:0}));
Promise.all([file,ready]).then(([m])=>tab.postMessage({type:'${EXPORT}',...m},site,m.zip?[m.zip]:[]));
})()`.replace(/\n/g, ''))}`;

// Runs on letterboxfree in the tab the bookmark opened. Resolves with the ZIP's bytes.
export function receiveExport(win = window, timeout = 90000) {
  return new Promise((resolve, reject) => {
    if (!win.opener) return reject(new Error('This tab lost its link to Letterboxd. Go back to letterboxd.com and click the bookmark again.'));
    const finish = (act, value) => { clearTimeout(timer); win.removeEventListener('message', on); act(value); };
    const on = ({ origin, source, data }) => {
      if (origin !== LETTERBOXD || source !== win.opener || data?.type !== EXPORT) return;
      if (data.zip instanceof ArrayBuffer) finish(resolve, data.zip);
      else finish(reject, new Error('Letterboxd didn’t hand over your export. Check that you’re logged in on letterboxd.com, reload that page, then click the bookmark again.'));
    };
    const timer = setTimeout(() => finish(reject, new Error('Letterboxd took too long to answer. Click the bookmark again in a minute.')), timeout);
    win.addEventListener('message', on);
    win.opener.postMessage(READY, LETTERBOXD);
  });
}
