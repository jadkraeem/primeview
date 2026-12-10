// فحص التجاوب العام لأي مشروع: node rsweep.js <BASE> <tag> <page> [page...]
// الصفحة مع ?login=manager تدخل بزر الدخول السريع (نسخ التطوير المحلية)، ومع #tabs تمرّ على كل أقسام .side-link[data-tab]
const puppeteer = require('puppeteer-core');
const [BASE, TAG, ...PAGES] = process.argv.slice(2);
const WIDTHS = (process.env.W || '320,360,390,430,600,768,820,1024,1180,1280,1440,1920').split(',').map(Number);
const SH = `shots/rs/${TAG}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function measure(p) {
  return p.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const bad = [...document.body.querySelectorAll('*')].filter((e) => {
      const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false;
      const cs = getComputedStyle(e); if (cs.position === 'fixed' || cs.visibility === 'hidden') return false;
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (s.position === 'fixed') return false; if (['auto', 'scroll', 'hidden', 'clip'].includes(s.overflowX)) { const ar = a.getBoundingClientRect(); if (ar.left >= -1 && ar.right <= W + 1) return false; } }
      return r.left < -1 || r.right > W + 1;
    }).map((e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${[...e.classList].slice(0, 2).join('.')}[${Math.round(e.getBoundingClientRect().left)},${Math.round(e.getBoundingClientRect().right)}]`);
    return { W, docW: document.documentElement.scrollWidth, bad: bad.slice(0, 5) };
  });
}
async function sweep(p, name) {
  const out = [];
  for (const w of WIDTHS) {
    await p.setViewport({ width: w, height: w < 700 ? 844 : 900, isMobile: w < 1024, hasTouch: w < 1024 }); await sleep(450);
    const m = await measure(p);
    if (m.docW > m.W + 1 || m.bad.length) { out.push(`${w}: doc=${m.docW} ${m.bad.join(' ')}`); await p.screenshot({ path: `${SH}${name}-${w}.png` }); }
  }
  console.log(out.length ? `✗ ${name}\n   ${out.join('\n   ')}` : `✓ ${name}`);
}
(async () => {
  require('fs').mkdirSync(SH, { recursive: true });
  const b = await puppeteer.launch({ protocolTimeout: 240000, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--lang=ar'] });
  const errs = [];
  for (const pg of PAGES) {
    const c = await b.createBrowserContext(); const p = await c.newPage();
    p.on('pageerror', (e) => errs.push(pg + ': ' + e.message));
    const tabs = pg.includes('#tabs'); const url = pg.replace('#tabs', ''); const login = (url.match(/[?&]login=(\w+)/) || [])[1];
    const name = url.replace(/[?#].*/, '').replace(/[\/.]/g, '_') || 'root';
    await p.setViewport({ width: 1280, height: 900 });
    const via = (url.match(/[?&]via=([^&#]+)/) || [])[1];
    if (via && login) { await p.goto(BASE + decodeURIComponent(via), { waitUntil: 'networkidle2' }); const q = await p.waitForSelector(`.pvd-quick [data-as=${login}]`, { timeout: 8000 }); await q.click(); await sleep(3000); }
    await p.goto(BASE + url, { waitUntil: 'networkidle2' }); await sleep(1500);
    if (login && !via) { const q = await p.waitForSelector(`.pvd-quick [data-as=${login}]`, { timeout: 6000 }).catch(() => null); if (q) { await q.click(); await sleep(3000); } else console.log(`  (${name}: لا يوجد دخول سريع)`); }
    await sweep(p, name);
    if (tabs) {
      const keys = await p.$$eval('.side-link[data-tab]', (x) => [...new Set(x.map((e) => e.dataset.tab))]);
      for (const k of keys) { await p.setViewport({ width: 1280, height: 900 }); await p.evaluate((k) => document.querySelector(`.side-link[data-tab="${k}"]`).click(), k); await sleep(900); await sweep(p, name + '~' + k); }
    }
    await c.close();
  }
  console.log('errors:', errs.length ? [...new Set(errs)].slice(0, 8).join(' | ') : 'none');
  await b.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
