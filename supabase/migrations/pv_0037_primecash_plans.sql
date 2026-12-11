-- =========================================================
-- pv_0037 — باقات برايم كاش تنتقل من موقع الشركة إلى برايم كاش (موافقة المالك 2026-12-11)
-- 1) primecash.plans: المنيو الرقمي، نظام الطلبات، النظام الكامل (تخرج من باقات الشركة في pv_0038).
-- 2) pc_submit_plan: طلب بباقة مع إضافات فوقها. السعر = سعر الباقة + ما اختير خارجها، ويُحسب هنا لا في المتصفح.
--    الحساب كله في private.pc_order_core، وpc_submit_request القديمة تستعمله دون باقة (النتيجة نفسها كما كانت).
-- =========================================================
update public.pv_content set data = jsonb_set(jsonb_set(data, '{primecash,plans}', $j$[
  {"id": "menu", "name": "المنيو الرقمي", "monthly": 8, "setup": 50, "featured": false, "kinds": ["cafe", "restaurant"], "modules": ["menu"],
   "features": ["منيو عبر QR بهوية نشاطك", "تعديل الأصناف والأسعار بنفسك", "إيقاف صنف نفد بضغطة", "يعمل على كل الجوالات"]},
  {"id": "orders", "name": "نظام الطلبات", "monthly": 25, "setup": 120, "featured": true, "kinds": ["cafe", "restaurant"], "modules": ["menu", "orders", "kitchen"],
   "features": ["كل ما في المنيو الرقمي", "الطلب من الطاولة مباشرة", "شاشة مطبخ بتنبيه صوتي", "لوحة كاشير لحظية"]},
  {"id": "full", "name": "النظام الكامل", "monthly": 40, "setup": 200, "featured": false, "kinds": ["cafe", "restaurant"], "modules": ["menu", "orders", "kitchen", "accounting", "inventory", "ai", "loyalty"],
   "features": ["كل ما في نظام الطلبات", "محاسبة، ورديات، مصاريف وأرباح", "مخزون وجرد وتقارير", "مساعد ذكاء اصطناعي", "بطاقة ولاء بالأختام"]}
]$j$::jsonb), '{primecash,plans_note}', '"الدفع بالليرة السورية حسب سعر اليوم أو USDT. الاشتراك السنوي يوفّر عليك شهرين."'::jsonb)
where id = 1 and not (data -> 'primecash' ? 'plans');

create or replace function private.pc_order_core(p_name text, p_phone text, p_business text, p_kind text, p_plan text, p_selection jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_pc jsonb; v_mods jsonb; v_m jsonb; v_key text; v_req text; v_qty numeric; v_max integer; v_plan jsonb; v_in jsonb := '[]'::jsonb;
  v_setup numeric := 0; v_monthly numeric := 0; v_s numeric; v_mo numeric; v_items jsonb := '[]'::jsonb; v_digits text; v_ref text;
begin
  p_name := btrim(coalesce(p_name, '')); p_phone := btrim(coalesce(p_phone, ''));
  p_business := btrim(coalesce(p_business, '')); p_note := btrim(coalesce(p_note, ''));
  v_digits := regexp_replace(p_phone, '\D', '', 'g');
  if char_length(p_name) not between 2 and 80 then raise exception 'الاسم غير صالح'; end if;
  if char_length(v_digits) < 7 or char_length(p_phone) > 30 then raise exception 'رقم الجوال غير صالح'; end if;
  if char_length(p_business) not between 2 and 80 then raise exception 'اكتب اسم نشاطك'; end if;
  if char_length(p_note) > 600 then raise exception 'الملاحظة أطول من المسموح'; end if;
  if jsonb_typeof(p_selection) is distinct from 'object' then raise exception 'الاختيار غير صالح'; end if;
  if (select count(*) from jsonb_object_keys(p_selection)) not between 1 and 40 then raise exception 'اختر إضافة واحدة على الأقل'; end if;

  select data -> 'primecash' into v_pc from public.pv_content where id = 1;
  if coalesce((v_pc #>> array['kinds', p_kind])::boolean, false) is not true then raise exception 'نوع النشاط غير متاح حالياً'; end if;
  select coalesce(jsonb_agg(m), '[]'::jsonb) into v_mods
    from jsonb_array_elements(coalesce(v_pc -> 'addons', '[]'::jsonb)) m where (m -> 'kinds') ? p_kind;
  if v_mods = '[]'::jsonb then raise exception 'لا توجد إضافات لهذا النوع حالياً'; end if;

  if p_plan is not null then
    select x into v_plan from jsonb_array_elements(coalesce(v_pc -> 'plans', '[]'::jsonb)) x where x ->> 'id' = p_plan and (x -> 'kinds') ? p_kind limit 1;
    if v_plan is null then raise exception 'هذه الباقة غير متاحة حالياً'; end if;
    v_in := coalesce(v_plan -> 'modules', '[]'::jsonb);
    for v_key in select jsonb_array_elements_text(v_in) loop
      if not (p_selection ? v_key) then raise exception 'اختيارك لا يطابق الباقة'; end if;
    end loop;
    v_setup := coalesce((v_plan ->> 'setup')::numeric, 0); v_monthly := coalesce((v_plan ->> 'monthly')::numeric, 0);
    v_items := jsonb_build_array(jsonb_build_object('name', 'باقة «' || (v_plan ->> 'name') || '»', 'qty', 1, 'setup', v_setup, 'monthly', v_monthly));
  end if;

  if (select count(*) from public.pv_orders where created_at > now() - interval '1 hour'
        and regexp_replace(phone, '\D', '', 'g') = v_digits) >= 3 then
    raise exception 'وصلنا طلبك سابقاً وسنتواصل معك قريباً';
  end if;
  if (select count(*) from public.pv_orders where created_at > now() - interval '1 hour') >= 100 then
    raise exception 'الخدمة مشغولة حالياً، حاول بعد قليل';
  end if;

  for v_key in select jsonb_object_keys(p_selection) loop
    v_m := null;
    select m into v_m from jsonb_array_elements(v_mods) m where m ->> 'id' = v_key limit 1;
    if v_m is null then raise exception 'إضافة غير معروفة لهذا النوع'; end if;
    if jsonb_typeof(p_selection -> v_key) <> 'number' then raise exception 'العدد غير صالح'; end if;
    v_qty := (p_selection -> v_key)::text::numeric;
    v_max := coalesce((v_m ->> 'max')::integer, 0);
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > greatest(v_max, 1) then raise exception 'العدد غير صالح'; end if;
    for v_req in select jsonb_array_elements_text(coalesce(v_m -> 'requires', '[]'::jsonb)) loop
      if not (p_selection ? v_req) then raise exception 'اختيارك ناقص: «%» يحتاج إضافة أخرى', v_m ->> 'name'; end if;
    end loop;
    -- ما في الباقة: واحد منه ضمن سعرها، وما زاد يُحسب
    if v_in ? v_key then v_qty := v_qty - 1; end if;
    v_s := coalesce((v_m ->> 'setup')::numeric, 0); v_mo := coalesce((v_m ->> 'monthly')::numeric, 0);
    v_setup := v_setup + v_s * v_qty; v_monthly := v_monthly + v_mo * v_qty;
    v_items := v_items || jsonb_build_array(jsonb_build_object('id', v_key, 'name', v_m ->> 'name', 'qty', (p_selection -> v_key),
      'setup', case when v_in ? v_key then 0 else v_s end, 'monthly', case when v_in ? v_key then 0 else v_mo end));
  end loop;
  -- الأساسية مطلوبة عند اختيار الأدوات منفردة. الباقة تحدّد أدواتها بنفسها
  if p_plan is null and exists (select 1 from jsonb_array_elements(v_mods) m where (m ->> 'locked') = 'true' and not (p_selection ? (m ->> 'id'))) then
    raise exception 'اختيارك ناقص: الإضافات الأساسية مطلوبة';
  end if;

  insert into public.pv_orders (name, phone, business, note, selection, items, setup, monthly, kind)
  values (p_name, p_phone, p_business, p_note, p_selection, v_items, round(v_setup)::integer, round(v_monthly)::integer, p_kind)
  returning ref into v_ref;
  return jsonb_build_object('ref', v_ref, 'setup', round(v_setup)::integer, 'monthly', round(v_monthly)::integer);
end;
$function$;
revoke all on function private.pc_order_core(text, text, text, text, text, jsonb, text) from public, anon, authenticated;

create or replace function public.pc_submit_request(p_name text, p_phone text, p_business text, p_kind text, p_selection jsonb, p_note text)
returns jsonb language sql security definer set search_path to '' as $function$
  select private.pc_order_core(p_name, p_phone, p_business, p_kind, null, p_selection, p_note);
$function$;

create or replace function public.pc_submit_plan(p_name text, p_phone text, p_business text, p_kind text, p_plan text, p_selection jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if coalesce(btrim(p_plan), '') = '' then raise exception 'اختر الباقة'; end if;
  return private.pc_order_core(p_name, p_phone, p_business, p_kind, p_plan, p_selection, p_note);
end;
$function$;
revoke all on function public.pc_submit_plan(text, text, text, text, text, jsonb, text) from public;
grant execute on function public.pc_submit_plan(text, text, text, text, text, jsonb, text) to anon, authenticated;
