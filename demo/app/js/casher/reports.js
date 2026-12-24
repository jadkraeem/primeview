import{sb as w,html as c,setHTML as _,$ as g,money as n,fmtNum as f,todayYMD as x,addDays as u,dayStart as S,downloadCSV as E,toast as D}from"../common.js";import{loadingTpl as I,errorTpl as L,emptyTpl as V}from"./util.js";export function presetRange(m){const l=x();const[p,o]=l.split("-").map(Number);const i=`${p}-${String(o).padStart(2,"0")}-01`;const r=o===1?`${p-1}-12-01`:`${p}-${String(o-1).padStart(2,"0")}-01`;switch(m){case"today":return[l,u(l,1)];case"yesterday":return[u(l,-1),l];case"week":return[u(l,-6),u(l,1)];case"month":return[i,u(l,1)];case"last_month":return[r,i];default:return[l,u(l,1)]}}export const PRESETS=[["today","اليوم"],["yesterday","أمس"],["week","آخر 7 أيام"],["month","هذا الشهر"],["last_month","الشهر الماضي"]];export function rangeBarTpl(m,l,p){return c`<div class="filters no-print">
    ${PRESETS.map(([o,i])=>c`<button class="btn btn-sm ${m===o?"on":""}" data-preset="${o}" type="button">${i}</button>`)}
    <span class="muted" style="margin-inline-start:8px">من</span>
    <input class="input" type="date" data-from value="${l}" max="${x()}">
    <span class="muted">إلى</span>
    <input class="input" type="date" data-to value="${u(p,-1)}" max="${x()}">
    <button class="btn btn-sm" data-apply type="button">عرض</button>
  </div>`}const h=(m,l)=>c`<div class="bar-track"><div class="bar" style="width:${l?Math.max(2,Math.round(m/l*100)):0}%"></div></div>`;export function mount(m,l){let p="today";let[o,i]=presetRange(p);let r=null;let s=null;const k={supplies:"مواد خام ومشتريات",salaries:"رواتب وأجور",rent:"إيجار",utilities:"فواتير",maintenance:"صيانة",marketing:"تسويق",other:"أخرى"};async function y(){_(m,c`${rangeBarTpl(p,o,i)}<div id="r-body">${I("جارٍ إعداد التقرير…")}</div>`);const e={p_from:S(o).toISOString(),p_to:S(i).toISOString()};const[d,b]=await Promise.all([w.rpc("report_sales",e),w.rpc("report_pnl",e)]);const a=d.data;const $=d.error||b.error;s=b.data;const v=g("#r-body",m);if(!v)return;if($){_(v,L($));return}r=a;M(v)}function M(e){const d=r.summary;const b=`${o} → ${u(i,-1)}`;if(!d.orders&&!d.cancelled&&!s.expenses&&!s.revenue){_(e,V("لا توجد مبيعات ولا مصاريف في هذه الفترة",b));return}const a=Math.max(...s.expenses_by_category.map(t=>t.total),0);const $=Math.max(...r.by_day.map(t=>t.revenue),0);const v=Math.max(...r.by_hour.map(t=>t.orders),0);const q=Math.max(...r.top_items.map(t=>t.qty),0);const C=Math.max(...r.by_category.map(t=>t.revenue),0);_(e,c`
      <div class="page-head">
        <h2>تقرير المبيعات <span class="muted num" style="font-size:14px">${b}</span></h2>
        <div class="row no-print">
          <button class="btn btn-sm" data-csv type="button">⬇ تصدير CSV</button>
          <button class="btn btn-sm" data-print type="button">🖨 طباعة</button>
        </div>
      </div>
      <div class="section"><h3>💰 الأرباح والخسائر (حسب التحصيل الفعلي)</h3>
        <div class="kpis">
          <div class="kpi gold"><small>الإيرادات المحصّلة</small><b>${n(s.revenue)}</b></div>
          <div class="kpi danger"><small>المصاريف</small><b>${n(s.expenses)}</b></div>
          <div class="kpi ${s.net_profit>=0?"ok":"danger"}"><small>صافي الربح</small><b>${n(s.net_profit)}</b></div>
          <div class="kpi"><small>💵 كاش</small><b>${n(s.cash)}</b></div>
          <div class="kpi"><small>💳 بطاقة</small><b>${n(s.card)}</b></div>
          <div class="kpi ${s.unpaid_count?"warn":""}"><small>غير محصّل (${s.unpaid_count} طلب)</small><b>${n(s.unpaid_total)}</b></div>
        </div>
        ${s.expenses_by_category.length?c`<div class="table-wrap"><table class="data">
          <thead><tr><th>بند المصروف</th><th>عدد</th><th>المبلغ</th><th></th></tr></thead>
          <tbody>${s.expenses_by_category.map(t=>c`<tr><td>${k[t.category]??t.category}</td><td class="num">${t.count}</td>
            <td class="num">${n(t.total)}</td><td class="bar-cell">${h(t.total,a)}</td></tr>`)}</tbody></table></div>`:""}
      </div>
      <div class="section"><h3>🧾 المبيعات (حسب وقت الطلب)</h3></div>
      <div class="kpis">
        <div class="kpi gold"><small>إجمالي المبيعات</small><b>${n(d.revenue)}</b></div>
        <div class="kpi"><small>عدد الطلبات</small><b>${f(d.orders)}</b></div>
        <div class="kpi"><small>متوسط الطلب</small><b>${n(d.avg_order)}</b></div>
        <div class="kpi"><small>الأصناف المباعة</small><b>${f(d.items_sold)}</b></div>
        <div class="kpi"><small>الخصومات</small><b>${n(d.discount)}</b></div>
        <div class="kpi"><small>رسوم الخدمة</small><b>${n(d.service)}</b></div>
        <div class="kpi"><small>الضريبة</small><b>${n(d.tax)}</b></div>
        <div class="kpi"><small>طلبات ملغاة</small><b>${f(d.cancelled)}</b></div>
        <div class="kpi"><small>متوسط وقت التحضير</small><b>${d.avg_prep_min!=null?`${d.avg_prep_min} د`:"—"}</b></div>
      </div>

      <div class="cols-2">
        <div class="section"><h3>المبيعات حسب اليوم</h3><div class="table-wrap"><table class="data">
          <thead><tr><th>اليوم</th><th>الطلبات</th><th>الإيراد</th><th></th></tr></thead>
          <tbody>${r.by_day.map(t=>c`<tr><td class="num">${t.day}</td><td class="num">${t.orders}</td>
            <td class="num">${n(t.revenue)}</td><td class="bar-cell">${h(t.revenue,$)}</td></tr>`)}</tbody></table></div></div>

        <div class="section"><h3>أوقات الذروة (حسب الساعة)</h3><div class="table-wrap"><table class="data">
          <thead><tr><th>الساعة</th><th>الطلبات</th><th>الإيراد</th><th></th></tr></thead>
          <tbody>${r.by_hour.map(t=>c`<tr><td class="num">${String(t.hour).padStart(2,"0")}:00</td><td class="num">${t.orders}</td>
            <td class="num">${n(t.revenue)}</td><td class="bar-cell">${h(t.orders,v)}</td></tr>`)}</tbody></table></div></div>

        <div class="section"><h3>الأصناف الأكثر مبيعاً</h3><div class="table-wrap"><table class="data">
          <thead><tr><th>الصنف</th><th>الكمية</th><th>الإيراد</th><th></th></tr></thead>
          <tbody>${r.top_items.map(t=>c`<tr><td>${t.item_name}</td><td class="num">${t.qty}</td>
            <td class="num">${n(t.revenue)}</td><td class="bar-cell">${h(t.qty,q)}</td></tr>`)}</tbody></table></div></div>

        <div class="section"><h3>حسب القسم</h3><div class="table-wrap"><table class="data">
          <thead><tr><th>القسم</th><th>الكمية</th><th>الإيراد</th><th></th></tr></thead>
          <tbody>${r.by_category.map(t=>c`<tr><td>${t.category}</td><td class="num">${t.qty}</td>
            <td class="num">${n(t.revenue)}</td><td class="bar-cell">${h(t.revenue,C)}</td></tr>`)}</tbody></table></div></div>

        <div class="section"><h3>حسب الطاولة</h3><div class="table-wrap"><table class="data">
          <thead><tr><th>الطاولة</th><th>الطلبات</th><th>الإيراد</th></tr></thead>
          <tbody>${r.by_table.map(t=>c`<tr><td class="num">${t.table_number??"سفري"}</td><td class="num">${t.orders}</td>
            <td class="num">${n(t.revenue)}</td></tr>`)}</tbody></table></div></div>
      </div>`)}function T(){const e=r.summary;const d=l.settings.currency;const b=[["تقرير مبيعات Mr Black",`${o} إلى ${u(i,-1)}`],[],["الملخص"],["صافي الإيرادات",e.revenue],["عدد الطلبات",e.orders],["متوسط الطلب",e.avg_order],["المجموع قبل الخصم",e.subtotal],["الخصومات",e.discount],["رسوم الخدمة",e.service],["الضريبة",e.tax],["الأصناف المباعة",e.items_sold],["طلبات ملغاة",e.cancelled],["متوسط وقت التحضير (دقيقة)",e.avg_prep_min??""],["العملة",d],[],["الأرباح والخسائر"],["الإيرادات المحصّلة",s.revenue],["كاش",s.cash],["بطاقة",s.card],["المصاريف",s.expenses],["صافي الربح",s.net_profit],["غير محصّل",s.unpaid_total],...s.expenses_by_category.map(a=>["مصروف: "+(k[a.category]??a.category),a.total]),[],["حسب اليوم"],["اليوم","الطلبات","الإيراد"],...r.by_day.map(a=>[a.day,a.orders,a.revenue]),[],["حسب الساعة"],["الساعة","الطلبات","الإيراد"],...r.by_hour.map(a=>[a.hour,a.orders,a.revenue]),[],["الأصناف الأكثر مبيعاً"],["الصنف","الكمية","الإيراد"],...r.top_items.map(a=>[a.item_name,a.qty,a.revenue]),[],["حسب القسم"],["القسم","الكمية","الإيراد"],...r.by_category.map(a=>[a.category,a.qty,a.revenue]),[],["حسب الطاولة"],["الطاولة","الطلبات","الإيراد"],...r.by_table.map(a=>[a.table_number,a.orders,a.revenue])];E(`mrblack-sales-${o}_${u(i,-1)}.csv`,b)}m.addEventListener("click",e=>{const d=e.target.closest("[data-preset]");if(d){p=d.dataset.preset;[o,i]=presetRange(p);y();return}if(e.target.closest("[data-apply]")){const b=g("[data-from]",m).value;const a=g("[data-to]",m).value;if(!b||!a||a<b){D("اختر فترة صحيحة (تاريخ النهاية بعد البداية).","error");return}p="custom";o=b;i=u(a,1);y();return}if(e.target.closest("[data-retry]"))return y();if(e.target.closest("[data-csv]")&&r)return T();if(e.target.closest("[data-print]"))window.print()});y()}
