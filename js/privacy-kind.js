// سياسة الخصوصية بحسب نوع النشاط: الرابط privacy.html?k=flowers#customers يعرض ما يخص هذا النشاط فقط
// (بلا طاولات أو واي فاي لمحل الورود مثلاً)، ويبدّل كلمة «النشاط» باسم نوعه (المقهى، المطعم…). بلا ?k= تُعرض السياسة كاملة.
(() => {
  const K = {
    cafe: { bare: 'مقهى', al: 'المقهى', lam: 'للمقهى', pl: 'المقاهي', menu: 'المنيو', title: 'زبائن المقهى' },
    restaurant: { bare: 'مطعم', al: 'المطعم', lam: 'للمطعم', pl: 'المطاعم', menu: 'المنيو', title: 'زبائن المطعم' },
    shop: { bare: 'محل', al: 'المحل', lam: 'للمحل', pl: 'المحلات', menu: 'قائمة المنتجات', title: 'زبائن المحل' },
    pharmacy: { bare: 'صيدلية', al: 'الصيدلية', lam: 'للصيدلية', pl: 'الصيدليات', menu: 'قائمة المنتجات', title: 'زبائن الصيدلية' },
    library: { bare: 'مكتبة', al: 'المكتبة', lam: 'للمكتبة', pl: 'المكتبات', menu: 'قائمة الكتب والقرطاسية', title: 'زبائن المكتبة' },
    flowers: { bare: 'محل ورود', al: 'محل الورود', lam: 'لمحل الورود', pl: 'محلات الورود', menu: 'معرض المنتجات', title: 'زبائن محل الورود' },
  };
  const k = new URLSearchParams(location.search).get('k');
  const T = K[k];
  if (!T) return;
  document.documentElement.dataset.kind = k;
  const root = document.querySelector('main') || document.body;
  // 1) إخفاء بنود لا تخص هذا النشاط، وأقسام المالكين وزوار موقع الشركة
  root.querySelectorAll('[data-k]').forEach((el) => { if (!el.dataset.k.split(' ').includes(k)) el.hidden = true; });
  root.querySelectorAll('[data-owner]').forEach((h) => {
    let el = h; const drop = [];
    do { drop.push(el); el = el.nextElementSibling; } while (el && !/^H2$/.test(el.tagName));
    drop.forEach((x) => { x.hidden = true; });
    document.querySelectorAll(`a[href="#${h.id}"]`).forEach((a) => { const li = a.closest('li'); if (li) li.hidden = true; });
  });
  // 2) استبدال الكلمات في النصوص
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((n) => {
    let t = n.nodeValue;
    // النص الأصلي محايد («النشاط» و«صفحة الطلب»)، ويُستبدل هنا باسم نوع النشاط
    t = t.replace(/زبائن الأنشطة \(صفحة الطلب الرقمية\)/g, `${T.title} (${T.menu})`)
      .replace(/للنشاط/g, T.lam).replace(/الأنشطة/g, T.pl).replace(/النشاط/g, T.al).replace(/لنشاط/g, `ل${T.bare}`).replace(/نشاطك/g, `${T.al} الخاص بك`).replace(/نشاط/g, T.bare)
      .replace(/صفحة الطلب الرقمية/g, T.menu).replace(/صفحة الطلب/g, T.menu);
    if (t !== n.nodeValue) n.nodeValue = t;
  });
  // إعادة ترقيم العناوين الظاهرة
  let i = 0; root.querySelectorAll('h2').forEach((h) => { if (!h.hidden) { i += 1; h.firstChild.nodeValue = h.firstChild.nodeValue.replace(/^\d+\./, `${i}.`); } });
  document.title = `سياسة الخصوصية · ${T.al} · PrimeView`;
  const lead = root.querySelector('.lead');
  if (lead) lead.textContent = `هذه الصفحة توضح بلغة بسيطة ما يُجمع من بيانات عندما تتصفح ${T.al} وتطلب منه، وكيف تُحفظ وتُحمى، وما هي حقوقك. المنصة التقنية من PrimeView (برايم فيو).`;
})();
