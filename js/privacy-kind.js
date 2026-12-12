// سياسة الخصوصية بحسب نوع النشاط: الرابط privacy.html?k=flowers#customers يعرض ما يخص هذا النشاط فقط
// (بلا طاولات أو واي فاي لمحل الورود مثلاً)، ويبدّل كلمة «المقهى» باسم النشاط. بلا ?k= تُعرض السياسة كاملة.
(() => {
  const K = {
    cafe: { bare: 'مقهى', al: 'المقهى', lam: 'للمقهى', pl: 'المقاهي', menu: 'المنيو', title: 'زبائن المقهى' },
    restaurant: { bare: 'مطعم', al: 'المطعم', lam: 'للمطعم', pl: 'المطاعم', menu: 'المنيو', title: 'زبائن المطعم' },
    shop: { bare: 'محل', al: 'المحل', lam: 'للمحل', pl: 'المحلات', menu: 'قائمة المنتجات', title: 'زبائن المحل' },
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
    t = t.replace(/زبائن الأنشطة \(المنيو الرقمي\)/g, `${T.title} (${T.menu})`)
      .replace(/للمقهى/g, T.lam).replace(/المقاهي/g, T.pl).replace(/المقهى/g, T.al).replace(/مقهى/g, T.bare)
      .replace(/المنيو/g, T.menu);
    if (t !== n.nodeValue) n.nodeValue = t;
  });
  // إعادة ترقيم العناوين الظاهرة
  let i = 0; root.querySelectorAll('h2').forEach((h) => { if (!h.hidden) { i += 1; h.firstChild.nodeValue = h.firstChild.nodeValue.replace(/^\d+\./, `${i}.`); } });
  document.title = `سياسة الخصوصية · ${T.al} · PrimeView`;
  const lead = root.querySelector('.lead');
  if (lead) lead.textContent = `هذه الصفحة توضح بلغة بسيطة ما يُجمع من بيانات عندما تتصفح ${T.al} وتطلب منه، وكيف تُحفظ وتُحمى، وما هي حقوقك. المنصة التقنية من PrimeView (برايم فيو).`;
})();
