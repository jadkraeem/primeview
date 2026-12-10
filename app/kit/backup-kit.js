// =========================================================
// النسخة الاحتياطية: تنزيل نسخة الآن، أو نسخة تلقائية يومية/أسبوعية على هذا الجهاز.
// النسخة من الخادم (backup_export، للمالك فقط، دون أسرار). تُحفظ في مجلد يختاره المالك
// (إذا دعم المتصفح ذلك) أو في مجلد التنزيلات. السجل والخطة في هذا الجهاز فقط.
// =========================================================
const planKey = (cafe) => `pv-backup-plan-${cafe.id}`;
const logKey = (cafe) => `pv-backup-log-${cafe.id}`;
export const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const readJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
export const getPlan = (cafe) => ({ mode: 'off', time: '23:30', day: 5, ...readJSON(planKey(cafe), {}) });
export const setPlan = (cafe, p) => localStorage.setItem(planKey(cafe), JSON.stringify(p));
export const getLog = (cafe) => readJSON(logKey(cafe), []);
const addLog = (cafe, entry) => localStorage.setItem(logKey(cafe), JSON.stringify([entry, ...getLog(cafe)].slice(0, 15)));

// ---------- مجلد الحفظ (Chrome على الكمبيوتر) ----------
export const canPickFolder = 'showDirectoryPicker' in window;
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('pv-backup', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function kv(key, value) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', value === undefined ? 'readonly' : 'readwrite');
    const st = tx.objectStore('kv');
    const r = value === undefined ? st.get(key) : value === null ? st.delete(key) : st.put(value, key);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
export const getFolder = (cafe) => kv(`dir-${cafe.id}`).catch(() => null);
export async function pickFolder(cafe) {
  const dir = await window.showDirectoryPicker({ id: 'pv-backup', mode: 'readwrite' });
  await kv(`dir-${cafe.id}`, dir);
  return dir;
}
export const forgetFolder = (cafe) => kv(`dir-${cafe.id}`, null).catch(() => {});

const pad = (n) => String(n).padStart(2, '0');
function stamp(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}_${p.hour}-${p.minute}`;
}

/** يجلب النسخة من الخادم ويحفظها. يرجع { name, size, where, counts } */
export async function makeBackup(sb, cafe, { auto = false, interactive = true } = {}) {
  const { data, error } = await sb.rpc('backup_export', { p_cafe: cafe.id });
  if (error) throw error;
  const text = JSON.stringify(data);
  const name = `primeview-${cafe.slug}-${stamp()}.json`;
  const blob = new Blob([text], { type: 'application/json' });
  let where = 'التنزيلات';
  const dir = canPickFolder ? await getFolder(cafe) : null;
  let saved = false;
  if (dir) {
    try {
      let perm = await dir.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted' && interactive) perm = await dir.requestPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        const fh = await dir.getFileHandle(name, { create: true });
        const w = await fh.createWritable(); await w.write(blob); await w.close();
        saved = true; where = `المجلد «${dir.name}»`;
      }
    } catch { /* نرجع إلى التنزيل */ }
  }
  if (!saved) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const counts = Object.fromEntries(Object.entries(data.tables || {}).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]));
  addLog(cafe, { at: new Date().toISOString(), name, size: blob.size, where, auto });
  return { name, size: blob.size, where, counts, blob };
}

/** موعد النسخة التلقائية القادمة (Date) أو null */
export function nextDue(cafe, now = new Date()) {
  const plan = getPlan(cafe);
  if (plan.mode === 'off') return null;
  const last = getLog(cafe).find((x) => x.auto)?.at;
  const [h, m] = String(plan.time || '23:30').split(':').map(Number);
  // آخر موعد مستحق قبل الآن
  const due = new Date(now); due.setHours(h, m, 0, 0);
  if (due > now) due.setDate(due.getDate() - 1);
  if (plan.mode === 'weekly') while (due.getDay() !== Number(plan.day)) due.setDate(due.getDate() - 1);
  if (plan.since && due < new Date(plan.since)) return null;   // لا نسخة فورية لحظة تفعيل الخطة
  return !last || new Date(last) < due ? due : null;
}

/** يُستدعى عند فتح أي أداة على جهاز المالك: ينفّذ النسخة إذا حان موعدها */
let running = false;
export async function runDueBackup(sb, cafe, notify) {
  if (running || cafe.role !== 'owner' || !navigator.onLine) return;
  if (!nextDue(cafe)) return;
  running = true;
  try {
    const r = await makeBackup(sb, cafe, { auto: true, interactive: false });
    notify?.(`💾 حُفظت النسخة الاحتياطية التلقائية في ${r.where}`);
  } catch { /* نحاول في المرة القادمة */ } finally { running = false; }
}
