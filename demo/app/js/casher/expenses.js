import{sb as f,html as s,setHTML as g,$ as b,money as y,fmtDateTime as _,errMsg as T,toast as h,toastError as C,withBusy as E,confirmDialog as M,openModal as D,formData as N,downloadCSV as O,addDays as v,dayStart as w}from"../common.js";import{loadingTpl as L,errorTpl as q,emptyTpl as z,intOr as j}from"./util.js";import{presetRange as x,rangeBarTpl as B}from"./reports.js";export const EXPENSE_CATS={supplies:"🥛 مواد خام ومشتريات",salaries:"👥 رواتب وأجور",rent:"🏠 إيجار",utilities:"💡 فواتير (كهرباء، ماء، إنترنت)",maintenance:"🔧 صيانة",marketing:"📣 تسويق",other:"📌 أخرى"};export function mount(p,d){let m="today";let[i,l]=x(m);let o=[];async function c(){g(p,s`${B(m,i,l)}<div id="ex-body">${L()}</div>`);const[a,r]=await Promise.all([f.from("expenses").select("*").gte("spent_at",w(i).toISOString()).lt("spent_at",w(l).toISOString()).order("spent_at",{ascending:false}).limit(1e3),f.from("profiles").select("id, full_name")]);const n=b("#ex-body",p);if(!n)return;if(a.error){g(n,q(a.error));return}const t=new Map((r.data||[]).map(e=>[e.id,e.full_name]));o=a.data.map(e=>({...e,by:t.get(e.created_by)}));S(n)}function S(a){const r=o.reduce((t,e)=>t+Number(e.amount),0);const n=Object.entries(o.reduce((t,e)=>{t[e.category]=(t[e.category]||0)+Number(e.amount);return t},{})).sort((t,e)=>e[1]-t[1]);g(a,s`
      <div class="page-head">
        <h2>المصاريف <span class="muted num" style="font-size:14px">${i} → ${v(l,-1)}</span></h2>
        <div class="row no-print">
          <button class="btn btn-gold" data-add type="button">+ مصروف جديد</button>
          ${o.length?s`<button class="btn btn-sm" data-csv type="button">⬇ CSV</button>`:""}
        </div>
      </div>
      <div class="kpis">
        <div class="kpi danger"><small>إجمالي المصاريف</small><b>${y(r)}</b></div>
        ${n.slice(0,4).map(([t,e])=>s`<div class="kpi"><small>${EXPENSE_CATS[t]}</small><b>${y(e)}</b></div>`)}
      </div>
      ${o.length?s`<div class="table-wrap"><table class="data">
        <thead><tr><th>التاريخ</th><th>النوع</th><th>الوصف</th><th>المبلغ</th><th>من الصندوق</th><th>بواسطة</th>${d.isManager?s`<th></th>`:""}</tr></thead>
        <tbody>${o.map(t=>s`<tr data-id="${t.id}">
          <td class="num" style="font-size:12px">${_(t.spent_at)}</td><td>${EXPENSE_CATS[t.category]}</td>
          <td class="wrap">${t.description??""}</td><td class="num"><b>${y(t.amount)}</b></td>
          <td>${t.from_drawer?s`<span class="badge badge-warn">نعم</span>`:s`<span class="muted">لا</span>`}</td>
          <td>${t.by??"—"}</td>
          ${d.isManager?s`<td><button class="btn btn-sm btn-danger" data-del type="button">حذف</button></td>`:""}
        </tr>`)}</tbody></table></div>`:z("لا توجد مصاريف في هذه الفترة","سجّل كل مصروف (مشتريات، فواتير، رواتب…) لتظهر الأرباح الحقيقية في التقارير.")}`)}function k(){const a=D("💸 مصروف جديد",s`
      <form novalidate>
        <div class="field"><label for="ex-cat">النوع</label>
          <select class="input" id="ex-cat" name="category">${Object.entries(EXPENSE_CATS).map(([t,e])=>s`<option value="${t}">${e}</option>`)}</select></div>
        <div class="field"><label for="ex-amt">المبلغ (${d.settings.currency})</label>
          <input class="input num" id="ex-amt" name="amount" type="number" min="1" step="1" inputmode="numeric" required></div>
        <div class="field"><label for="ex-desc">الوصف (اختياري)</label>
          <input class="input" id="ex-desc" name="description" maxlength="200" placeholder="مثال: 10 لتر حليب"></div>
        <label class="check" style="margin-bottom:6px"><input type="checkbox" name="from_drawer" ${d.shift?s`checked`:s`disabled`}> دُفع من صندوق الوردية الحالية</label>
        ${!d.shift?s`<p class="muted" style="font-size:12px">لا توجد وردية مفتوحة، لذا يُسجَّل كمصروف عام.</p>`:""}
        <p class="form-error" role="alert" style="margin-top:8px"></p>
        <button class="btn btn-gold" type="submit">حفظ المصروف</button>
      </form>`);const r=b("form",a.body);const n=b(".form-error",r);r.addEventListener("submit",async t=>{t.preventDefault();const e=N(r);const u=j(e.amount);if(!u||u<=0){n.textContent="اكتب مبلغاً صحيحاً.";return}await E(r.querySelector("[type=submit]"),async()=>{const{error:$}=await f.rpc("add_expense",{p_category:e.category,p_amount:u,p_description:(e.description||"").trim()||null,p_from_drawer:!!e.from_drawer,p_spent_at:null});if($){n.textContent=T($);return}a.close();h("تم تسجيل المصروف","success");d.refreshShift?.();c()})})}p.addEventListener("click",async a=>{const r=a.target.closest("[data-preset]");if(r){m=r.dataset.preset;[i,l]=x(m);c();return}if(a.target.closest("[data-apply]")){const t=b("[data-from]",p).value,e=b("[data-to]",p).value;if(!t||!e||e<t){h("اختر فترة صحيحة.","error");return}m="custom";i=t;l=v(e,1);c();return}if(a.target.closest("[data-retry]"))return c();if(a.target.closest("[data-add]"))return k();if(a.target.closest("[data-csv]")){return O(`mrblack-expenses-${i}_${v(l,-1)}.csv`,[["التاريخ","النوع","الوصف","المبلغ","من الصندوق","بواسطة"],...o.map(t=>[_(t.spent_at),EXPENSE_CATS[t.category],t.description??"",Number(t.amount),t.from_drawer?"نعم":"لا",t.by??""])])}const n=a.target.closest("[data-del]");if(n){const t=o.find(u=>u.id===Number(n.closest("[data-id]").dataset.id));if(!await M(`حذف مصروف ${y(t.amount)}؟`,{danger:true,okLabel:"حذف"}))return;const{error:e}=await f.from("expenses").delete().eq("id",t.id);if(e)return C(e);h("تم الحذف","success");d.refreshShift?.();c()}});c()}
