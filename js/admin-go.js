// روابط صفحة الإعدادات القديمة (admin.html#sec-…) تفتح القسم نفسه في اللوحة الجديدة (admin/)
(function () {
  var TO = {
    orders: 'company/orders', cafes: 'primecash/clients', primecash: 'primecash', brand: 'company/home', stats: 'company/home',
    services: 'company/services', work: 'company/work', plans: 'company/plans', builder: 'company/builder', extras: 'company/plans',
    why: 'company/texts', steps: 'company/texts', testimonials: 'company/texts', contact: 'company/contact',
  };
  location.replace('admin/#/' + (TO[location.hash.replace('#sec-', '')] || ''));
})();
