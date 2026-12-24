import{sb as i,html as a,setHTML as p,$ as y,toast as q,errMsg as j,withBusy as x,openModal as T,formData as M,fmtDateTime as C}from"../common.js";import{loadingTpl as D,errorTpl as E,emptyTpl as g,intOr as L}from"./util.js";const N={restock:"توريد",sale:"بيع",waste:"تالف",adjust:"تصحيح جرد",cancel:"إرجاع (إلغاء طلب)"};export function mount(c,O){let r=[];let m=[];async function u(){p(c,D());const[e,t,n]=await Promise.all([i.from("menu_items").select("id, name, track_stock, stock_qty, low_stock_threshold, available, categories(name)").eq("track_stock",true).order("name"),i.from("stock_movements").select("id, change, reason, note, created_at, order_id, created_by, menu_items(name)").order("created_at",{ascending:false}).limit(60),i.from("profiles").select("id, full_name")]);if(e.error){p(c,E(e.error));return}r=e.data;const d=new Map((n.data||[]).map(s=>[s.id,s.full_name]));m=(t.error?[]:t.data).map(s=>({...s,by:d.get(s.created_by)}));k()}function $(e){if(e.stock_qty<=0)return a`<span class="badge badge-danger">نفد</span>`;if(e.stock_qty<=e.low_stock_threshold)return a`<span class="badge badge-warn">منخفض</span>`;return a`<span class="badge badge-ok">جيد</span>`}function k(){const e=r.filter(t=>t.stock_qty<=t.low_stock_threshold).length;p(c,a`
      <div class="page-head"><h2>المخزون</h2>
        ${e?a`<span class="badge badge-warn">${e} صنف يحتاج توريد</span>`:""}</div>
      <p class="muted" style="margin-bottom:12px">تظهر هنا الأصناف المفعّل لها "تتبّع المخزون" فقط (من تبويب المنيو). المبيعات تُخصم تلقائياً، والإلغاء يُرجع الكمية.</p>

      ${r.length?a`<div class="table-wrap section"><table class="data">
        <thead><tr><th>الصنف</th><th>القسم</th><th>الكمية</th><th>حد التنبيه</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${r.map(t=>a`<tr data-id="${t.id}">
          <td><b>${t.name}</b></td><td>${t.categories?.name??""}</td>
          <td class="num"><b>${t.stock_qty}</b></td><td class="num">${t.low_stock_threshold}</td>
          <td>${$(t)}</td>
          <td><div class="row">
            <button class="btn btn-sm btn-ok" data-act="restock" type="button">+ توريد</button>
            <button class="btn btn-sm btn-danger" data-act="waste" type="button">− تالف</button>
            <button class="btn btn-sm" data-act="adjust" type="button">جرد فعلي</button>
          </div></td></tr>`)}</tbody></table></div>`:g("لا توجد أصناف متتبَّعة",'فعّل "تتبّع المخزون" للأصناف من تبويب المنيو.')}

      <div class="section"><h3>آخر الحركات</h3>
        ${m.length?a`<div class="table-wrap"><table class="data">
          <thead><tr><th>الوقت</th><th>الصنف</th><th>الحركة</th><th>الكمية</th><th>ملاحظة</th><th>بواسطة</th></tr></thead>
          <tbody>${m.map(t=>a`<tr>
            <td class="num">${C(t.created_at)}</td><td>${t.menu_items?.name??"—"}</td>
            <td>${N[t.reason]}${t.order_id?a` <span class="muted num">#${t.order_id}</span>`:""}</td>
            <td class="num" style="color:${t.change>0?"var(--ok)":"var(--danger)"}">${t.change>0?"+":""}${t.change}</td>
            <td class="wrap">${t.note??""}</td><td>${t.by??(t.reason==="sale"?"زبون":"—")}</td></tr>`)}
          </tbody></table></div>`:g("لا توجد حركات بعد")}
      </div>`)}function w(e,t){const n={restock:`توريد — ${e.name}`,waste:`تسجيل تالف — ${e.name}`,adjust:`جرد فعلي — ${e.name}`};const d=t==="adjust"?"الكمية الموجودة فعلياً الآن":"الكمية";const s=T(n[t],a`
      <form novalidate>
        <p class="muted" style="margin-bottom:12px">الكمية الحالية في النظام: <b class="num">${e.stock_qty}</b></p>
        <div class="field"><label for="mv-qty">${d}</label>
          <input class="input" id="mv-qty" name="qty" type="number" min="${t==="adjust"?0:1}" step="1" inputmode="numeric" required></div>
        <div class="field"><label for="mv-note">ملاحظة (اختياري)</label>
          <input class="input" id="mv-note" name="note" maxlength="200"></div>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-gold" type="submit">حفظ</button>
      </form>`);const l=y("form",s.body);const b=y(".form-error",l);l.addEventListener("submit",async v=>{v.preventDefault();const h=M(l);const o=L(h.qty);if(o===null||o<0||t!=="adjust"&&o===0){b.textContent="أدخل كمية صحيحة.";return}const f=t==="restock"?o:t==="waste"?-o:o-e.stock_qty;if(f===0){b.textContent="الكمية مطابقة للنظام، لا حاجة لتصحيح.";return}await x(l.querySelector("[type=submit]"),async()=>{const{error:_}=await i.rpc("adjust_stock",{p_item_id:e.id,p_change:f,p_reason:t,p_note:(h.note||"").trim()||null});if(_){b.textContent=j(_);return}s.close();q("تم تحديث المخزون","success");u()})})}c.addEventListener("click",e=>{if(e.target.closest("[data-retry]"))return u();const t=e.target.closest("[data-act]");if(!t)return;const n=r.find(d=>d.id===Number(t.closest("[data-id]").dataset.id));if(n)w(n,t.dataset.act)});u()}
