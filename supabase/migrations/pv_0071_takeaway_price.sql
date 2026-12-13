-- pv_0071: سعر خاص للسفري والكاونتر لكل صنف، منفصل عن سعر الطاولات.
-- - menu_items.price_out (فارغ = نفس سعر الطاولة). item_usd.usd_out لسعر السفري بالدولار.
-- - الخادم يختار السعر حسب نوع الطلب: الطاولة ← price، السفري والكاونتر ← price_out إن وُجد. العروض تنطبق على السعرين.

alter table public.menu_items add column if not exists price_out integer;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'menu_items_price_out_chk') then
    alter table public.menu_items add constraint menu_items_price_out_chk check (price_out is null or price_out between 0 and 1000000000);
  end if;
end $$;
alter table public.item_usd add column if not exists usd_out numeric(12, 2);

-- السعر الأساسي للصنف حسب نوع الطلب (قبل العروض)
create or replace function private.item_base(p_price integer, p_out integer, p_kind text)
returns integer language sql immutable set search_path = '' as $$
  select case when p_kind is distinct from 'table' and p_out is not null then p_out else p_price end;
$$;

create or replace function private.create_order(p_cafe uuid, p_kind text, p_table integer, p_name text, p_phone text, p_note text, p_lines jsonb, p_source text)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Asia/Damascus')::date;
  v_no integer; v_total bigint := 0; v_o public.orders; r record; v_it public.menu_items; v_price bigint;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'الطلب فارغ. اختر ما تريد أولاً';
  end if;
  if jsonb_array_length(p_lines) > 30 then raise exception 'الطلب كبير جداً (أكثر من 30 صنفاً)'; end if;
  for r in select e from jsonb_array_elements(p_lines) e loop
    if jsonb_typeof(r.e) <> 'object' or coalesce(r.e->>'qty', '') !~ '^[0-9]{1,2}$' or (r.e->>'qty')::int not between 1 and 50
       or char_length(coalesce(r.e->>'note', '')) > 200
       or (r.e ? 'price' and coalesce(r.e->>'price', '') !~ '^[0-9]{1,9}$') then
      raise exception 'بيانات الطلب غير صالحة';
    end if;
    if (r.e ? 'price' or coalesce((r.e->>'manual')::boolean, false)) and p_source <> 'staff' then
      raise exception 'بيانات الطلب غير صالحة';
    end if;
    if coalesce((r.e->>'manual')::boolean, false) then
      if not r.e ? 'price' then raise exception 'اكتب سعر السطر اليدوي'; end if;
      if char_length(btrim(coalesce(r.e->>'name', ''))) not between 1 and 80 then raise exception 'اكتب اسم السطر اليدوي (حتى 80 حرفاً)'; end if;
      v_price := (r.e->>'price')::bigint;
    else
      if coalesce(r.e->>'id', '') !~ '^[0-9]{1,15}$' then raise exception 'بيانات الطلب غير صالحة'; end if;
      select * into v_it from public.menu_items where id = (r.e->>'id')::bigint and cafe_id = p_cafe;
      if v_it.id is null then raise exception 'يوجد صنف لم يعد موجوداً. حدّث الصفحة وحاول مرة أخرى'; end if;
      if not v_it.available then raise exception '«%» نفد حالياً. احذفه من الطلب وحاول مرة أخرى', v_it.name; end if;
      v_price := coalesce((r.e->>'price')::bigint, private.offer_price(p_cafe, v_it.id, v_it.category_id, private.item_base(v_it.price, v_it.price_out, p_kind)));
    end if;
    if v_price > 100000000 then raise exception 'السعر كبير جداً'; end if;
    v_total := v_total + v_price * (r.e->>'qty')::int;
  end loop;

  perform pg_advisory_xact_lock(hashtextextended('orders:' || p_cafe::text, 0));
  select coalesce(max(no), 0) + 1 into v_no from public.orders where cafe_id = p_cafe and day = v_day;

  insert into public.orders (cafe_id, day, no, kind, table_no, customer_name, customer_phone, note, source, total)
  values (p_cafe, v_day, v_no, p_kind, case when p_kind = 'table' then p_table end,
          left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40),
          coalesce(p_phone, ''), left(btrim(coalesce(p_note, '')), 200), p_source, v_total)
  returning * into v_o;

  insert into public.order_lines (order_id, item_id, name, price, qty, note, menu_price, manual)
  select v_o.id, i.id,
         case when coalesce((e->>'manual')::boolean, false) then left(regexp_replace(btrim(e->>'name'), '\s+', ' ', 'g'), 80) else i.name end,
         coalesce((e->>'price')::integer, private.offer_price(p_cafe, i.id, i.category_id, private.item_base(i.price, i.price_out, p_kind))), (e->>'qty')::int, left(btrim(coalesce(e->>'note', '')), 200),
         case when coalesce((e->>'manual')::boolean, false) then null else private.offer_price(p_cafe, i.id, i.category_id, private.item_base(i.price, i.price_out, p_kind)) end,
         coalesce((e->>'manual')::boolean, false)
    from jsonb_array_elements(p_lines) with ordinality t(e, n)
    left join public.menu_items i on not coalesce((e->>'manual')::boolean, false) and i.id = (e->>'id')::bigint and i.cafe_id = p_cafe
   order by t.n;

  perform private.orders_ping(p_cafe, v_o.token, v_o.status);
  return v_o;
end;
$$;

create or replace function private.order_edit_core(p_cafe uuid, p_id bigint, p_ops jsonb, p_apply boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_o public.orders; r record; l public.order_lines; i public.menu_items;
        v_parts text[] := '{}'; v_total bigint; v_count integer; v_qty integer; v_note text; v_seen bigint[] := '{}';
        v_lines jsonb := coalesce(p_ops->'lines', '[]'::jsonb); v_add jsonb := coalesce(p_ops->'add', '[]'::jsonb); v_p integer;
begin
  if p_ops is null or jsonb_typeof(p_ops) <> 'object' or jsonb_typeof(v_lines) <> 'array' or jsonb_typeof(v_add) <> 'array'
     or jsonb_array_length(v_lines) + jsonb_array_length(v_add) = 0 or jsonb_array_length(v_lines) + jsonb_array_length(v_add) > 40 then
    raise exception 'التعديل غير صالح';
  end if;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب غير موجود'; end if;
  if v_o.status = 'cancelled' then raise exception 'الطلب ملغى'; end if;
  if v_o.paid_at is not null then raise exception 'الطلب مدفوع: يجب أن يتراجع المالك أو المدير عن الدفع أولاً، ثم يمكن تعديله'; end if;
  v_total := v_o.total;

  for r in select e from jsonb_array_elements(v_lines) e loop
    if jsonb_typeof(r.e) <> 'object' or coalesce(r.e->>'id', '') !~ '^[0-9]{1,15}$'
       or (r.e ? 'qty' and coalesce(r.e->>'qty', '') !~ '^[0-9]{1,2}$')
       or (r.e ? 'note' and char_length(coalesce(r.e->>'note', '')) > 200) then
      raise exception 'التعديل غير صالح';
    end if;
    select * into l from public.order_lines where id = (r.e->>'id')::bigint and order_id = v_o.id;
    if l.id is null then raise exception 'يوجد صنف لم يعد موجوداً في الطلب. حدّث الصفحة'; end if;
    if l.id = any (v_seen) then raise exception 'التعديل غير صالح'; end if;
    v_seen := v_seen || l.id;
    v_qty := coalesce((r.e->>'qty')::int, l.qty);
    v_note := coalesce(btrim(r.e->>'note'), l.note);
    if v_qty > 50 then raise exception 'الكمية حتى 50'; end if;
    if v_qty = 0 then
      v_parts := v_parts || ('حذف ' || l.name);
    else
      if v_qty <> l.qty then v_parts := v_parts || (l.name || ': ' || l.qty || ' ← ' || v_qty); end if;
      if v_note <> l.note then v_parts := v_parts || ('ملاحظة ' || l.name || ': ' || case when v_note = '' then 'بلا' else v_note end); end if;
    end if;
    v_total := v_total + l.price::bigint * (v_qty - l.qty);
    if p_apply then
      perform private.inv_line_delta(p_cafe, v_o.id, l.item_id, v_qty - l.qty, v_o.no);
      if v_qty = 0 then delete from public.order_lines where id = l.id;
      else update public.order_lines set qty = v_qty, note = v_note where id = l.id; end if;
    end if;
  end loop;

  for r in select e from jsonb_array_elements(v_add) e loop
    if jsonb_typeof(r.e) <> 'object' or coalesce(r.e->>'item', '') !~ '^[0-9]{1,15}$'
       or coalesce(r.e->>'qty', '') !~ '^[0-9]{1,2}$' or (r.e->>'qty')::int not between 1 and 50
       or char_length(coalesce(r.e->>'note', '')) > 200 then
      raise exception 'التعديل غير صالح';
    end if;
    select * into i from public.menu_items where id = (r.e->>'item')::bigint and cafe_id = p_cafe;
    if i.id is null then raise exception 'يوجد صنف لم يعد موجوداً. حدّث الصفحة'; end if;
    if not i.available then raise exception '«%» نفد حالياً', i.name; end if;
    v_p := private.offer_price(p_cafe, i.id, i.category_id, private.item_base(i.price, i.price_out, v_o.kind));   -- سعر نوع الطلب نفسه
    v_parts := v_parts || ('+ ' || (r.e->>'qty') || '× ' || i.name);
    v_total := v_total + v_p::bigint * (r.e->>'qty')::int;
    if p_apply then
      insert into public.order_lines (order_id, item_id, name, price, qty, note)
      values (v_o.id, i.id, i.name, v_p, (r.e->>'qty')::int, left(btrim(coalesce(r.e->>'note', '')), 200));
    end if;
  end loop;

  if cardinality(v_parts) = 0 then raise exception 'لم تغيّر شيئاً'; end if;
  if p_apply then
    select count(*), coalesce(sum(price::bigint * qty), 0) into v_count, v_total from public.order_lines where order_id = v_o.id;
    if v_count = 0 then raise exception 'لا يمكن أن يبقى الطلب فارغاً. ألغِه بدلاً من ذلك'; end if;
    if v_count > 30 then raise exception 'الطلب كبير جداً (أكثر من 30 صنفاً)'; end if;
    update public.orders set total = v_total, ticket_at = null, updated_at = now() where id = v_o.id;
    perform private.orders_ping(p_cafe, v_o.token, v_o.status);
  end if;
  return jsonb_build_object('summary', left(array_to_string(v_parts, ' · '), 480), 'old_total', v_o.total, 'new_total', v_total, 'no', v_o.no);
end;
$$;

-- حفظ الصنف: price_out اختياري (null = نفس سعر الطاولة). إن لم يُرسل يبقى كما هو
create or replace function public.menu_save_item(p_cafe uuid, p_item jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_cat bigint; v_name text; v_desc text; v_price numeric; v_out numeric; v_img text; v_av boolean; v_has_out boolean := p_item ? 'price_out';
begin
  perform private.menu_assert_edit(p_cafe);
  if jsonb_typeof(p_item) is distinct from 'object' then raise exception 'بيانات الصنف غير صالحة'; end if;
  v_cat   := (p_item ->> 'category_id')::bigint;
  v_name  := btrim(coalesce(p_item ->> 'name', ''));
  v_desc  := btrim(coalesce(p_item ->> 'description', ''));
  v_img   := coalesce(p_item ->> 'image_path', '');
  v_av    := coalesce((p_item ->> 'available')::boolean, true);
  if jsonb_typeof(p_item -> 'price') <> 'number' then raise exception 'السعر غير صالح'; end if;
  v_price := (p_item ->> 'price')::numeric;
  if v_price <> trunc(v_price) or v_price < 0 or v_price > 1000000000 then raise exception 'السعر غير صالح'; end if;
  if v_has_out and jsonb_typeof(p_item -> 'price_out') not in ('number', 'null') then raise exception 'سعر السفري غير صالح'; end if;
  v_out := case when v_has_out and jsonb_typeof(p_item -> 'price_out') = 'number' then (p_item ->> 'price_out')::numeric end;
  if v_out is not null and (v_out <> trunc(v_out) or v_out < 0 or v_out > 1000000000) then raise exception 'سعر السفري غير صالح'; end if;
  if char_length(v_name) not between 1 and 80 then raise exception 'اسم الصنف غير صالح'; end if;
  if char_length(v_desc) > 300 then raise exception 'الوصف طويل (300 حرف كحد أعلى)'; end if;
  if not exists (select 1 from public.menu_categories where id = v_cat and cafe_id = p_cafe) then raise exception 'القسم غير موجود'; end if;
  if v_img <> '' and v_img !~ ('^' || p_cafe::text || '/[a-z0-9-]{8,64}\.(webp|jpg|jpeg|png)$') then raise exception 'الصورة غير صالحة'; end if;

  if p_item ->> 'id' is null then
    if (select count(*) from public.menu_items where cafe_id = p_cafe) >= private.item_limit(p_cafe) then raise exception 'بلغت الحد الأعلى (% صنف)', private.item_limit(p_cafe); end if;
    insert into public.menu_items (cafe_id, category_id, name, description, price, price_out, image_path, available, sort)
    values (p_cafe, v_cat, v_name, v_desc, v_price::integer, v_out::integer, v_img, v_av,
            coalesce((select max(sort) + 1 from public.menu_items where cafe_id = p_cafe and category_id = v_cat), 0))
    returning id into v_id;
  else
    update public.menu_items
       set sort = case when category_id = v_cat then sort
                       else coalesce((select max(sort) + 1 from public.menu_items where cafe_id = p_cafe and category_id = v_cat), 0) end,
           category_id = v_cat, name = v_name, description = v_desc, price = v_price::integer,
           price_out = case when v_has_out then v_out::integer else price_out end,
           image_path = v_img, available = v_av, updated_at = now()
     where id = (p_item ->> 'id')::bigint and cafe_id = p_cafe
     returning id into v_id;
    if v_id is null then raise exception 'الصنف غير موجود'; end if;
  end if;
  perform private.menu_ping(p_cafe);
  return v_id;
end;
$$;

-- سعر الدولار للطاولات وللسفري معاً (null = بالليرة / نفس سعر الطاولة)
create or replace function public.menu_item_usd(p_cafe uuid, p_id bigint, p_usd numeric, p_usd_out numeric)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_rate numeric; v_usd numeric; v_out numeric; v_price integer;
begin
  perform private.menu_assert_edit(p_cafe);
  if not exists (select 1 from public.menu_items i where i.id = p_id and i.cafe_id = p_cafe) then raise exception 'الصنف غير موجود'; end if;
  v_usd := case when p_usd is null then null else round(p_usd, 2) end;
  v_out := case when p_usd is null or p_usd_out is null then null else round(p_usd_out, 2) end;
  if v_usd is null then
    update public.item_usd set usd = null, usd_out = null, updated_at = now() where item_id = p_id and (usd is not null or usd_out is not null);
    return (select price from public.menu_items where id = p_id);
  end if;
  if v_usd <= 0 or v_usd > 100000 or (v_out is not null and (v_out <= 0 or v_out > 100000)) then raise exception 'سعر الدولار غير صالح'; end if;
  select f.usd_rate into v_rate from public.fx_settings f where f.cafe_id = p_cafe;
  if v_rate is null then raise exception 'حدّد سعر صرف الدولار أولاً من صفحة «سعر الدولار»'; end if;
  insert into public.item_usd (item_id, cafe_id, usd, usd_out, updated_at) values (p_id, p_cafe, v_usd, v_out, now())
  on conflict (item_id) do update set usd = excluded.usd, usd_out = excluded.usd_out, updated_at = now();
  v_price := private.syp_from_usd(v_usd, v_rate);
  update public.menu_items set price = v_price, price_out = case when v_out is null then price_out else private.syp_from_usd(v_out, v_rate) end, updated_at = now()
   where id = p_id;
  perform private.menu_ping(p_cafe);
  return v_price;
end;
$$;
revoke all on function public.menu_item_usd(uuid, bigint, numeric, numeric) from public, anon;
grant execute on function public.menu_item_usd(uuid, bigint, numeric, numeric) to authenticated;

-- تغيير سعر الصرف يحدّث سعر السفري المرتبط بالدولار أيضاً
create or replace function public.fx_save(p_cafe uuid, p_rate numeric, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_old numeric; v_r jsonb; v_id bigint; v_usd numeric; v_n integer := 0; v_m integer := 0; v_linked integer;
begin
  perform private.fx_assert(p_cafe);
  if p_rate is not null and (p_rate <= 0 or p_rate > 100000000) then raise exception 'سعر الصرف غير صالح'; end if;
  if p_items is not null and (jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 2000) then
    raise exception 'بيانات الأصناف غير صالحة';
  end if;
  select f.usd_rate into v_old from public.fx_settings f where f.cafe_id = p_cafe;
  insert into public.fx_settings (cafe_id, usd_rate, updated_at) values (p_cafe, p_rate, now())
  on conflict (cafe_id) do update set usd_rate = excluded.usd_rate,
    updated_at = case when public.fx_settings.usd_rate is distinct from excluded.usd_rate then now() else public.fx_settings.updated_at end;

  for v_r in select e from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e loop
    if jsonb_typeof(v_r -> 'id') <> 'number' then raise exception 'صنف غير صالح'; end if;
    v_id := (v_r ->> 'id')::bigint;
    if not exists (select 1 from public.menu_items i where i.id = v_id and i.cafe_id = p_cafe) then raise exception 'صنف غير موجود'; end if;
    if v_r -> 'usd' is null or jsonb_typeof(v_r -> 'usd') = 'null' then v_usd := null;
    elsif jsonb_typeof(v_r -> 'usd') = 'number' then v_usd := round((v_r ->> 'usd')::numeric, 2);
    else raise exception 'سعر الدولار غير صالح'; end if;
    if v_usd is not null and (v_usd <= 0 or v_usd > 100000) then raise exception 'سعر الدولار غير صالح'; end if;
    insert into public.item_usd (item_id, cafe_id, usd, updated_at) values (v_id, p_cafe, v_usd, now())
    on conflict (item_id) do update set usd = excluded.usd, usd_out = case when excluded.usd is null then null else public.item_usd.usd_out end, updated_at = now()
      where public.item_usd.usd is distinct from excluded.usd;
  end loop;

  if p_rate is not null then
    update public.menu_items i set price = private.syp_from_usd(u.usd, p_rate), updated_at = now()
      from public.item_usd u
     where u.item_id = i.id and u.cafe_id = p_cafe and u.usd is not null
       and i.price is distinct from private.syp_from_usd(u.usd, p_rate);
    get diagnostics v_n = row_count;
    update public.menu_items i set price_out = private.syp_from_usd(u.usd_out, p_rate), updated_at = now()
      from public.item_usd u
     where u.item_id = i.id and u.cafe_id = p_cafe and u.usd is not null and u.usd_out is not null
       and i.price_out is distinct from private.syp_from_usd(u.usd_out, p_rate);
    get diagnostics v_m = row_count;
  end if;
  select count(*) into v_linked from public.item_usd u where u.cafe_id = p_cafe and u.usd is not null;

  if v_old is distinct from p_rate or v_n > 0 or v_m > 0 then
    perform private.audit(p_cafe, 'سعر الدولار', 'سعر الصرف',
      'من ' || coalesce(v_old::numeric(14, 2)::text, '—') || ' إلى ' || coalesce(p_rate::numeric(14, 2)::text, '—')
      || ' ل.س · تغيّر سعر ' || v_n || ' صنف · المرتبطة بالدولار ' || v_linked);
  end if;
  if v_n > 0 or v_m > 0 then perform private.menu_ping(p_cafe); end if;
  return jsonb_build_object('changed', v_n, 'linked', v_linked);
end;
$$;

create or replace function public.menu_admin(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.menu_can_view(p_cafe) then raise exception 'أداة الأصناف غير مفعّلة في اشتراكك'; end if;
  return jsonb_build_object(
    'can_edit', private.menu_can_edit(p_cafe),
    'rate', (select f.usd_rate from public.fx_settings f where f.cafe_id = p_cafe),
    'currency', coalesce((select f.menu_currency from public.fx_settings f where f.cafe_id = p_cafe), 'SYP'),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort, id)
                            from public.menu_categories where cafe_id = p_cafe), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'category_id', m.category_id, 'name', m.name,
                              'description', m.description, 'price', m.price, 'price_out', m.price_out, 'image_path', m.image_path, 'available', m.available,
                              'hidden', m.hidden, 'off_label', m.off_label, 'barcode', m.barcode,
                              'usd', (select u.usd from public.item_usd u where u.item_id = m.id),
                              'usd_out', (select u.usd_out from public.item_usd u where u.item_id = m.id),
                              'offer_price', nullif(private.offer_price(p_cafe, m.id, m.category_id, m.price), m.price),
                              'offer_out', case when m.price_out is not null then nullif(private.offer_price(p_cafe, m.id, m.category_id, m.price_out), m.price_out) end)
                              order by m.sort, m.id)
                       from public.menu_items m where m.cafe_id = p_cafe), '[]'::jsonb));
end;
$$;

create or replace function public.public_menu(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cafe public.cafes; v_cfg public.order_settings; v_orders boolean; v_fx public.fx_settings;
begin
  select * into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe.id is null then return jsonb_build_object('found', false); end if;
  if not private.has_menu_public(v_cafe.id) then
    return jsonb_build_object('found', true, 'open', false, 'cafe', jsonb_build_object('name', v_cafe.name, 'kind', v_cafe.kind));
  end if;
  v_cfg := private.order_cfg(v_cafe.id);
  v_orders := private.orders_on(v_cafe.id) and v_cfg.accepting;
  select * into v_fx from public.fx_settings f where f.cafe_id = v_cafe.id;
  return jsonb_build_object('found', true, 'open', true,
    'cafe', jsonb_build_object('id', v_cafe.id, 'name', v_cafe.name, 'logo', v_cafe.logo_url, 'color', v_cafe.brand_color, 'kind', v_cafe.kind),
    'money', case when v_fx.menu_currency = 'USD' and v_fx.usd_rate is not null
                  then jsonb_build_object('currency', 'USD', 'rate', v_fx.usd_rate) end,
    'ordering', jsonb_build_object('on', v_orders, 'tables', case when v_orders then v_cfg.tables else 0 end, 'table_list', case when v_orders then private.table_list(v_cafe.id) else '[]'::jsonb end,
                                   'takeaway', v_orders and v_cfg.takeaway),
    'wifi', case when v_orders then private.wifi_info(v_cafe.id) end,
    'loyalty', case when private.loy_on(v_cafe.id) then jsonb_build_object('needed', coalesce((select l.needed from public.loyalty_settings l where l.cafe_id = v_cafe.id), 8)) end,
    'tape', private.tape_texts(v_cafe.id),
    'tape_style', private.tape_style(v_cafe.id),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'description', i.description,
                    'price', private.offer_price(v_cafe.id, i.id, i.category_id, i.price),
                    'was', case when private.offer_price(v_cafe.id, i.id, i.category_id, i.price) < i.price then i.price end,
                    -- سعر السفري والكاونتر (إن اختلف عن سعر الطاولة)
                    'out', case when i.price_out is not null then private.offer_price(v_cafe.id, i.id, i.category_id, i.price_out) end,
                    'was_out', case when i.price_out is not null and private.offer_price(v_cafe.id, i.id, i.category_id, i.price_out) < i.price_out then i.price_out end,
                    'image', i.image_path, 'available', i.available, 'label', i.off_label) order by i.sort, i.id), '[]'::jsonb)
                  from public.menu_items i where i.category_id = c.id and not i.hidden))
      order by c.sort, c.id) from public.menu_categories c where c.cafe_id = v_cafe.id), '[]'::jsonb));
end;
$$;
