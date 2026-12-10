// =========================================================
// تطبيق PrimeView — أداة «سعر الدولار» (من ديلي دوز، للمالك فقط)
// يكتب المالك سعر الصرف، ويحدّد لبعض الأصناف سعراً بالدولار. عند الحفظ يُحسب سعرها بالليرة
// في الخادم (pv_0021) بالتقريب لأقرب 5 للأعلى. الزبون والكاشير يرون الليرة فقط.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, registerSW } from './core.js';
import { bootTool, withBusy } from './kit/kit.js';

let cafe = null, root = null, data = null, search = '';
const fmtDT = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
/** نفس حساب الخادم (الخادم هو المعتمد) */
const sypPrice = (usd, rate) => Math.ceil(Number((usd * rate / 5).toFixed(6))) * 5;
/** رقم عشري: يقبل الأرقام العربية والفاصلة العربية. فارغ = null، خطأ = NaN */
const parseMoney = (v) => {
  const s = String(v ?? '').trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٫,]/g, '.').replace(/[\s٬]/g, '');
  return s === '' ? null : /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
};
const fmtUsd = (n) => (n == null ? '' : String(Number(n)));

async function start() {
  const r = await bootTool({ sb, active: 'fx', title: '💵 سعر الدولار', module: 'menu', label: 'سعر الدولار' });
  if (!r) return;
  ({ cafe, root } = r);
  root.innerHTML = '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>';
  await load();
}

async function load() {
  const { data: d, error } = await sb.rpc('fx_admin', { p_cafe: cafe.id });
  if (error) { root.innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p><button class="btn" type="button" data-retry>إعادة المحاولة</button></div>`; return; }
  data = d;
  render();
}

function render() {
  root.innerHTML = `<div class="page-head"><h2>سعر الدولار</h2></div>
    <p class="muted" style="margin-bottom:14px">للمالك فقط. حدّد سعراً بالدولار للأصناف التي تتأثر بالصرف، وعند تغيير سعر الصرف تتحدّث أسعارها بالليرة وحدها (بالتقريب لأقرب 5 للأعلى). الزبون والكاشير يرون الليرة فقط.</p>
    <form data-fx-form novalidate>
      <section class="panel stack fx-rate">
        <div class="field"><label for="fx-rate">سعر صرف الدولار (ليرة لكل 1$)</label>
          <input class="input num" id="fx-rate" name="rate" inputmode="decimal" dir="ltr" value="${data.rate == null ? '' : esc(String(Number(data.rate)))}" placeholder="مثال: 13000"></div>
        <small class="muted">${data.updated_at && data.rate != null ? `آخر تغيير: ${esc(fmtDT(data.updated_at))}` : 'لم يُحدَّد سعر الصرف بعد.'}</small>
      </section>
      <div class="row" style="margin:14px 0 10px">
        <input class="input" type="search" data-search placeholder="🔍 ابحث عن صنف…" value="${esc(search)}" aria-label="بحث عن صنف" style="flex:1;min-width:180px">
        <span class="badge" data-linked></span>
      </div>
      <div data-items></div>
      <div class="fx-save">
        <p class="form-error" role="alert"></p>
        <button class="btn btn-add" type="submit">💾 حفظ وتحديث الأسعار</button>
      </div>
    </form>`;
  paintItems();
}

function paintItems() {
  const box = $('[data-items]');
  if (!data.items.length) { box.innerHTML = '<div class="state"><h3>لا توجد أصناف</h3><p>أضف الأصناف من «إدارة المنيو» أولاً.</p></div>'; return; }
  const q = search.trim();
  let cat = null;
  box.innerHTML = `<div class="fx-list">${data.items.map((i) => {
    const head = i.category !== cat ? `<h4 class="fx-cat">${esc(i.category)}</h4>` : '';
    cat = i.category;
    const hide = q && !i.name.includes(q) ? ' hidden' : '';
    return `${head}<div class="fx-row${hide}" data-id="${i.id}">
      <b class="fx-name">${esc(i.name)}</b>
      <span class="fx-now muted num">${esc(fmtPrice(i.price))}</span>
      <label class="fx-usd"><span>$</span><input class="input num" name="u${i.id}" inputmode="decimal" dir="ltr" value="${esc(fmtUsd(i.usd))}" placeholder="—" aria-label="سعر ${esc(i.name)} بالدولار"></label>
      <span class="fx-new num" data-new></span></div>`;
  }).join('')}</div>`;
  previewAll();
}

function previewAll() {
  const f = $('[data-fx-form]');
  const rate = parseMoney(f.rate.value);
  let linked = 0;
  for (const row of root.querySelectorAll('.fx-row')) {
    const id = Number(row.dataset.id), it = data.items.find((x) => x.id === id);
    const usd = parseMoney(f[`u${id}`].value), out = row.querySelector('[data-new]');
    row.classList.toggle('linked', usd != null && !Number.isNaN(usd));
    if (usd != null && !Number.isNaN(usd)) linked++;
    if (usd == null) { out.textContent = 'بالليرة'; out.className = 'fx-new muted'; continue; }
    if (Number.isNaN(usd) || usd <= 0) { out.textContent = 'رقم غير صالح'; out.className = 'fx-new bad'; continue; }
    if (rate == null || Number.isNaN(rate) || rate <= 0) { out.textContent = 'حدّد سعر الصرف'; out.className = 'fx-new muted'; continue; }
    const p = sypPrice(usd, rate);
    out.textContent = p === it.price ? 'بلا تغيير' : `← ${fmtPrice(p)}`;
    out.className = `fx-new num${p === it.price ? ' muted' : ' changed'}`;
  }
  $('[data-linked]').textContent = `${fmtNum(linked)} صنف مرتبط بالدولار`;
}

document.addEventListener('input', (e) => {
  if (!root || !root.contains(e.target)) return;
  if (e.target.matches('[data-search]')) {
    search = e.target.value;
    const q = search.trim();
    root.querySelectorAll('.fx-row').forEach((row) => {
      const it = data.items.find((x) => x.id === Number(row.dataset.id));
      row.classList.toggle('hidden', !!q && !it.name.includes(q));
    });
    return;
  }
  previewAll();
});

document.addEventListener('submit', async (e) => {
  if (!e.target.matches('[data-fx-form]')) return;
  e.preventDefault();
  const f = e.target, err = $('.form-error', f);
  err.textContent = '';
  const rate = parseMoney(f.rate.value);
  if (Number.isNaN(rate) || (rate != null && (rate <= 0 || rate > 100000000))) { err.textContent = 'سعر الصرف غير صالح.'; f.rate.focus(); return; }
  const items = [];
  for (const it of data.items) {
    const inp = f[`u${it.id}`], usd = parseMoney(inp.value);
    if (Number.isNaN(usd) || (usd != null && (usd <= 0 || usd > 100000))) { err.textContent = `سعر «${it.name}» بالدولار غير صالح.`; inp.focus(); return; }
    const was = it.usd == null ? null : Number(it.usd);
    const now = usd == null ? null : Math.round(usd * 100) / 100;
    if (was !== now) items.push({ id: it.id, usd: now });
  }
  if (rate == null && data.items.some((it) => parseMoney(f[`u${it.id}`].value) != null)) {
    err.textContent = 'حدّد سعر الصرف حتى تُحسب أسعار الأصناف المرتبطة بالدولار.'; f.rate.focus(); return;
  }
  const btn = f.querySelector('[type=submit]');
  withBusy(btn, true);
  const { data: res, error } = await sb.rpc('fx_save', { p_cafe: cafe.id, p_rate: rate, p_items: items });
  withBusy(btn, false);
  if (error) { err.textContent = errText(error); return; }
  toast(res.changed ? `حُفظ ✓ تغيّر سعر ${fmtNum(res.changed)} صنف في المنيو` : 'حُفظ ✓ لم يتغيّر أي سعر');
  await load();
});

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-retry]')) load();
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
