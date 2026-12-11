-- =========================================================
-- pv_0031 — إضافة «قارئ الباركود» لبرايم كاش (المحلات والمستودعات ومحلات الورد)
-- 1) عمود barcode للأصناف، فريد داخل النشاط الواحد.
-- 2) menu_set_barcode: حفظ باركود صنف (المالك/المدير + وحدة barcode مفعّلة).
-- 3) menu_admin يعيد الباركود (تقرؤه نقطة البيع وإدارة الأصناف).
-- 4) حد الأصناف 3000 للمحل والمستودع (400 لغيرهما).
-- 5) الإضافة في دليل أسعار برايم كاش.
-- =========================================================

alter table public.menu_items add column if not exists barcode text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'menu_items_barcode_chk') then
    alter table public.menu_items add constraint menu_items_barcode_chk check (barcode is null or barcode ~ '^[0-9A-Za-z.-]{3,40}$');
  end if;
end $$;
create unique index if not exists menu_items_cafe_barcode_uq on public.menu_items (cafe_id, barcode) where barcode is not null;

-- حد الأصناف حسب نوع النشاط
create or replace function private.item_limit(p_cafe uuid)
returns integer language sql stable security definer set search_path to '' as $$
  select case when (select kind from public.cafes where id = p_cafe) in ('shop', 'warehouse') then 3000 else 400 end;
$$;

-- حفظ باركود صنف (فارغ = إزالة)
create or replace function public.menu_set_barcode(p_cafe uuid, p_id bigint, p_code text)
returns void language plpgsql security definer set search_path to '' as $$
declare v_code text; v_other text;
begin
  perform private.menu_assert_edit(p_cafe);
  if not private.has_module(p_cafe, 'barcode') then raise exception 'إضافة «قارئ الباركود» غير مفعّلة لهذا النشاط'; end if;
  v_code := translate(btrim(coalesce(p_code, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  if v_code = '' then v_code := null;
  elsif v_code !~ '^[0-9A-Za-z.-]{3,40}$' then raise exception 'الباركود غير صالح: أرقام وحروف إنجليزية فقط (3 إلى 40)';
  end if;
  if v_code is not null then
    select name into v_other from public.menu_items where cafe_id = p_cafe and barcode = v_code and id <> p_id;
    if v_other is not null then raise exception 'هذا الباركود مستخدم للصنف «%»', v_other; end if;
  end if;
  update public.menu_items set barcode = v_code, updated_at = now() where id = p_id and cafe_id = p_cafe;
  if not found then raise exception 'الصنف غير موجود'; end if;
  perform private.menu_ping(p_cafe);
end;
$$;
revoke all on function public.menu_set_barcode(uuid, bigint, text) from public, anon;
grant execute on function public.menu_set_barcode(uuid, bigint, text) to authenticated;

-- قائمة الأصناف للإدارة ونقطة البيع، مع الباركود
create or replace function public.menu_admin(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if not private.menu_can_view(p_cafe) then raise exception 'أداة المنيو غير مفعّلة لهذا المقهى'; end if;
  return jsonb_build_object(
    'can_edit', private.menu_can_edit(p_cafe),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort, id)
                            from public.menu_categories where cafe_id = p_cafe), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'category_id', category_id, 'name', name,
                              'description', description, 'price', price, 'image_path', image_path, 'available', available,
                              'hidden', hidden, 'off_label', off_label, 'barcode', barcode,
                              'offer_price', nullif(private.offer_price(p_cafe, id, category_id, price), price))
                              order by sort, id)
                       from public.menu_items where cafe_id = p_cafe), '[]'::jsonb));
end;
$function$;

-- حد الأصناف في menu_save_item: يُستبدل النص في مكانه
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.menu_save_item(uuid,jsonb)'::regprocedure);
  n := replace(d, '>= 400 then raise exception ''بلغت الحد الأعلى (400 صنف)''',
                  '>= private.item_limit(p_cafe) then raise exception ''بلغت الحد الأعلى (% صنف)'', private.item_limit(p_cafe)');
  if n = d then raise exception 'menu_save_item: نص الحد غير موجود'; end if;
  execute n;
end $$;

-- الإضافة في دليل الأسعار
update public.pv_content
   set data = jsonb_set(data, '{primecash,addons}', coalesce(data #> '{primecash,addons}', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
     'id', 'barcode', 'name', 'قارئ الباركود', 'group', 'البيع',
     'desc', 'بيع أسرع بمسح باركود الصنف، مع البحث بالباركود وحتى 3000 صنف للمحل',
     'kinds', jsonb_build_array('shop', 'flowers', 'warehouse'),
     'setup', 20, 'monthly', 2, 'requires', jsonb_build_array('orders'))))
 where id = 1
   and not exists (select 1 from jsonb_array_elements(coalesce(data #> '{primecash,addons}', '[]'::jsonb)) x where x ->> 'id' = 'barcode');
