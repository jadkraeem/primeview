import{sb as _,html as c,setHTML as u,$ as m,fmtNum as k,addDays as p,dayStart as b,downloadCSV as v,toast as w,fmtDateTime as q}from"../common.js";import{loadingTpl as S,errorTpl as T,emptyTpl as y}from"./util.js";import{presetRange as $,rangeBarTpl as x}from"./reports.js";export function mount(l){let i="today";let[d,n]=$(i);let o=[];async function h(){u(l,c`${x(i,d,n)}<div id="s-body">${S("جارٍ إعداد الجرد…")}</div>`);const{data:s,error:t}=await _.rpc("report_inventory",{p_from:b(d).toISOString(),p_to:b(n).toISOString()});const e=m("#s-body",l);if(!e)return;if(t){u(e,T(t));return}o=s;g(e)}function g(s){const t=o.filter(a=>a.track_stock);const e=o.filter(a=>!a.track_stock&&a.sold_qty>0);const r=`${d} → ${p(n,-1)}`;if(!o.length){u(s,y("لا توجد أصناف"));return}u(s,c`
      <div class="page-head">
        <h2>الجرد <span class="muted num" style="font-size:14px">${r}</span></h2>
        <div class="row no-print">
          <button class="btn btn-sm" data-csv type="button">⬇ تصدير CSV</button>
          <button class="btn btn-sm" data-print type="button">🖨 طباعة</button>
        </div>
      </div>
      <p class="print-only">Mr Black — تقرير جرد ${r} — طُبع في ${q(new Date)}</p>

      <div class="section"><h3>الأصناف المتتبَّعة</h3>
        ${t.length?c`<div class="table-wrap"><table class="data">
          <thead><tr><th>الصنف</th><th>القسم</th><th>رصيد البداية</th><th>+ توريد</th><th>− مبيع</th><th>− تالف</th><th>± تصحيح</th><th>+ مرتجع</th><th>رصيد النهاية</th><th>الحالي</th></tr></thead>
          <tbody>${t.map(a=>c`<tr>
            <td><b>${a.name}</b></td><td>${a.category}</td>
            <td class="num">${a.opening_qty}</td><td class="num">${a.restocked||""}</td><td class="num">${a.sold_qty||""}</td>
            <td class="num">${a.wasted||""}</td><td class="num">${a.adjusted||""}</td><td class="num">${a.returned||""}</td>
            <td class="num"><b>${a.closing_qty}</b></td>
            <td class="num"><span class="badge ${a.current_qty<=0?"badge-danger":a.current_qty<=a.low_stock_threshold?"badge-warn":""}">${a.current_qty}</span></td>
          </tr>`)}</tbody></table></div>`:y("لا توجد أصناف متتبَّعة","فعّل تتبّع المخزون من تبويب المنيو.")}
      </div>

      <div class="section"><h3>مبيعات الأصناف غير المتتبَّعة</h3>
        ${e.length?c`<div class="table-wrap"><table class="data">
          <thead><tr><th>الصنف</th><th>القسم</th><th>الكمية المباعة</th></tr></thead>
          <tbody>${e.map(a=>c`<tr><td>${a.name}</td><td>${a.category}</td><td class="num">${k(a.sold_qty)}</td></tr>`)}</tbody>
          </table></div>`:y("لا توجد مبيعات لأصناف غير متتبَّعة")}
      </div>`)}function f(){const s=[["جرد Mr Black",`${d} إلى ${p(n,-1)}`],[],["الصنف","القسم","متتبَّع","رصيد البداية","توريد","مبيع","تالف","تصحيح","مرتجع","رصيد النهاية","الحالي"],...o.map(t=>[t.name,t.category,t.track_stock?"نعم":"لا",t.track_stock?t.opening_qty:"",t.restocked,t.sold_qty,t.wasted,t.adjusted,t.returned,t.track_stock?t.closing_qty:"",t.track_stock?t.current_qty:""])];v(`mrblack-stocktake-${d}_${p(n,-1)}.csv`,s)}l.addEventListener("click",s=>{const t=s.target.closest("[data-preset]");if(t){i=t.dataset.preset;[d,n]=$(i);h();return}if(s.target.closest("[data-apply]")){const e=m("[data-from]",l).value;const r=m("[data-to]",l).value;if(!e||!r||r<e){w("اختر فترة صحيحة (تاريخ النهاية بعد البداية).","error");return}i="custom";d=e;n=p(r,1);h();return}if(s.target.closest("[data-retry]"))return h();if(s.target.closest("[data-csv]")&&o.length)return f();if(s.target.closest("[data-print]"))window.print()});h()}
