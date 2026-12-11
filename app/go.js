// =========================================================
// تطبيق PrimeView القديم انتقل إلى برايم كاش (2026-12-11). كل صفحة هنا تحوّل إلى مثيلتها هناك،
// فتبقى الروابط المرسلة والمفضلة تعمل. الجلسة والإعدادات والطلبات غير المرسلة نفسها (نفس النطاق والمفاتيح).
// لا تحذف هذا المجلد: رابط استعادة كلمة المرور في البريد يصل إلى ‎/primeview/app/ أولاً.
// =========================================================
(function () {
  var TO = { menu: 'catalog', 'print-log': 'printlog', dashboard: '', index: '' };
  var page = (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '');
  var to = page in TO ? TO[page] : page, q = location.search, h = location.hash;
  if (page === 'index') {
    var p = new URLSearchParams(q);
    q = '';
    if (/(^|[#&])(type|error_code)=/.test(h)) to = 'reset';            // رابط من البريد، ومعه الرمز بعد #
    else { h = ''; if (p.has('forgot')) to = 'forgot'; else if (p.has('staff')) { to = 'activate'; q = '?staff=1'; } }
  }
  location.replace('/primecash/' + to + q + h);
})();
