-- pv_0089 (+ pv_0089b: لا يُنشأ قسم عند المطابقة بالباركود): استيراد الأصناف من ملف Excel دفعة واحدة (برايم كاش ← الأصناف ← «استيراد من Excel»)
-- p_rows: [{row, category, name, price, price_out?, description?, barcode?}] حتى 500 صف في المرة (الواجهة تقسّم الملف).
--   - القسم يُطابَق بالاسم، وإن لم يوجد يُنشأ (بحد 40 قسماً كالمعتاد).
--   - الصنف يُطابَق بالباركود، وإلا بالاسم داخل القسم نفسه.
--   - موجود + p_update = تحديث السعر والوصف (الصورة والحالة لا تتغير). موجود دون p_update = يُتخطّى.
--   - الصنف المربوط بسعر الدولار لا يتغير سعره هنا (يُحسب من سعر الصرف).
--   - كل صف مستقل: الصف الخاطئ يُتخطّى مع السبب ولا يوقف البقية. نفس فحوص menu_save_item وحد الأصناف.
--   - إشارة تحديث واحدة للمنيو في النهاية بدل إشارة لكل صف.

create or replace function public.menu_import(p_cafe uuid, p_rows jsonb, p_update boolean default false)
returns jsonb
language plpgsql security definer set search_path to ''
as $$
declare
  r jsonb; v_row int; v_cat_name text; v_name text; v_desc text; v_code text; v_price numeric; v_out numeric; v_has_out boolean;
  v_cat bigint; v_item public.menu_items; v_limit int; v_count int; v_other text; v_newcat boolean;
  v_added int := 0; v_updated int := 0; v_cats int := 0; v_skipped jsonb := '[]'::jsonb;
begin
  perform private.menu_assert_edit(p_cafe);
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'الملف غير صالح أو أكبر من المسموح في المرة الواحدة';
  end if;
  v_limit := private.item_limit(p_cafe);
  select count(*) into v_count from public.menu_items where cafe_id = p_cafe;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_row := coalesce((r ->> 'row')::int, 0);
    v_newcat := false;
    begin
      v_cat_name := btrim(coalesce(r ->> 'category', ''));
      v_name := btrim(coalesce(r ->> 'name', ''));
      v_desc := btrim(coalesce(r ->> 'description', ''));
      v_code := translate(btrim(coalesce(r ->> 'barcode', '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
      if v_code = '' then v_code := null; end if;
      if char_length(v_cat_name) not between 1 and 60 then raise exception 'اسم القسم فارغ أو طويل'; end if;
      if char_length(v_name) not between 1 and 80 then raise exception 'اسم الصنف فارغ أو طويل (80 حرفاً كحد أعلى)'; end if;
      if char_length(v_desc) > 300 then raise exception 'الوصف طويل (300 حرف كحد أعلى)'; end if;
      if jsonb_typeof(r -> 'price') <> 'number' then raise exception 'السعر غير صالح'; end if;
      v_price := (r ->> 'price')::numeric;
      if v_price <> trunc(v_price) or v_price < 0 or v_price > 1000000000 then raise exception 'السعر غير صالح'; end if;
      v_has_out := jsonb_typeof(r -> 'price_out') = 'number';
      v_out := case when v_has_out then (r ->> 'price_out')::numeric end;
      if v_out is not null and (v_out <> trunc(v_out) or v_out < 0 or v_out > 1000000000) then raise exception 'سعر السفري غير صالح'; end if;
      if v_code is not null and v_code !~ '^[0-9A-Za-z.-]{3,40}$' then raise exception 'الباركود غير صالح: أرقام وحروف إنجليزية فقط (3 إلى 40)'; end if;

      -- الصنف الموجود: بالباركود أولاً (في أي قسم)
      v_item := null;
      if v_code is not null then select * into v_item from public.menu_items where cafe_id = p_cafe and barcode = v_code; end if;
      if v_item.id is null then
        -- القسم: يُطابَق بالاسم، ويُنشأ فقط إن احتاجه صنف جديد أو مطابقة بالاسم
        select id into v_cat from public.menu_categories where cafe_id = p_cafe and lower(btrim(name)) = lower(v_cat_name) order by sort, id limit 1;
        if v_cat is null then
          if (select count(*) from public.menu_categories where cafe_id = p_cafe) >= 40 then raise exception 'بلغت الحد الأعلى (40 قسماً)'; end if;
          insert into public.menu_categories (cafe_id, name, sort)
          values (p_cafe, v_cat_name, coalesce((select max(sort) + 1 from public.menu_categories where cafe_id = p_cafe), 0))
          returning id into v_cat;
          v_newcat := true;
        else
          select * into v_item from public.menu_items where cafe_id = p_cafe and category_id = v_cat and lower(btrim(name)) = lower(v_name) order by id limit 1;
        end if;
      end if;

      if v_item.id is not null then
        if not coalesce(p_update, false) then raise exception 'موجود من قبل (لم يتغير)'; end if;
        if v_code is not null and v_item.barcode is distinct from v_code then
          select name into v_other from public.menu_items where cafe_id = p_cafe and barcode = v_code and id <> v_item.id;
          if v_other is not null then raise exception 'الباركود مستخدم للصنف «%»', v_other; end if;
        end if;
        update public.menu_items
           set price = case when exists (select 1 from public.item_usd u where u.item_id = v_item.id and u.usd is not null) then price else v_price::integer end,
               price_out = case when v_has_out and not exists (select 1 from public.item_usd u where u.item_id = v_item.id and u.usd is not null) then v_out::integer else price_out end,
               description = case when v_desc <> '' then v_desc else description end,
               barcode = coalesce(v_code, barcode), updated_at = now()
         where id = v_item.id;
        v_updated := v_updated + 1;
      else
        if v_count >= v_limit then raise exception 'بلغت الحد الأعلى (% صنف)', v_limit; end if;
        if v_code is not null and exists (select 1 from public.menu_items where cafe_id = p_cafe and barcode = v_code) then
          raise exception 'الباركود مستخدم لصنف آخر';
        end if;
        insert into public.menu_items (cafe_id, category_id, name, description, price, price_out, image_path, available, sort, barcode)
        values (p_cafe, v_cat, v_name, v_desc, v_price::integer, v_out::integer, '', true,
                coalesce((select max(sort) + 1 from public.menu_items where cafe_id = p_cafe and category_id = v_cat), 0), v_code);
        v_count := v_count + 1;
        v_added := v_added + 1;
      end if;
      -- يُحسب القسم الجديد فقط إن نجح الصف (فشل الصف يتراجع عن إنشائه)
      if v_newcat then v_cats := v_cats + 1; end if;
    exception when others then
      v_skipped := v_skipped || jsonb_build_object('row', v_row, 'name', left(coalesce(r ->> 'name', ''), 80), 'reason', sqlerrm);
    end;
  end loop;

  if v_added + v_updated + v_cats > 0 then
    perform private.audit(p_cafe, 'استيراد أصناف', 'ملف Excel', format('أُضيف %s، وحُدّث %s، وأقسام جديدة %s', v_added, v_updated, v_cats));
    perform private.menu_ping(p_cafe);
  end if;
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'categories', v_cats, 'skipped', v_skipped);
end $$;

revoke all on function public.menu_import(uuid, jsonb, boolean) from public, anon;
grant execute on function public.menu_import(uuid, jsonb, boolean) to authenticated;
