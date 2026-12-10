-- =========================================================
-- pv_0019: حالة الصنف، والعروض (إعلان أو خصم)، والفعاليات، ومظهر الشريط المتحرك في المنيو
-- - حالة الصنف: متوفر، نفد، قريباً، حالة مكتوبة، مخفي (لا يظهر للزبون ولا يُطلب).
-- - الخصم يُحسب في الخادم دائماً (private.offer_price)، في طلب الزبون والكاشير وإضافة صنف لطلب.
-- - العروض والفعاليات تظهر في الشريط المائل في المنيو، ويتحدّث المنيو فوراً (private.menu_ping).
-- - الحذف ناعم (deleted_at) حتى يبقى سجل التتبع مفهوماً.
-- =========================================================

-- ---------------------------------------------------------
-- حالة الصنف
-- ---------------------------------------------------------
alter table public.menu_items add column if not exists hidden boolean not null default false;
alter table public.menu_items add column if not exists off_label text check (off_label is null or char_length(off_label) between 1 and 30);

-- الحالة متسقة دائماً: المتوفر لا يكون مخفياً ولا بحالة، والمخفي غير متوفر
create or replace function private.item_status_sync() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.available and (tg_op = 'INSERT' or not old.available) then new.hidden := false; new.off_label := null; end if;
  if new.hidden then new.available := false; end if;
  if new.available then new.off_label := null; end if;
  return new;
end;
$$;
create or replace trigger menu_items_status_sync before insert or update on public.menu_items
  for each row execute function private.item_status_sync();

-- ---------------------------------------------------------
-- العروض والفعاليات ومظهر الشريط
-- ---------------------------------------------------------
create table if not exists public.offers (
  id             bigint generated always as identity primary key,
  cafe_id        uuid not null references public.cafes (id) on delete cascade,
  kind           text not null check (kind in ('ad', 'discount')),          -- إعلان على الشريط فقط، أو خصم على الأسعار
  title          text not null default '' check (char_length(title) <= 200),
  description    text not null default '' check (char_length(description) <= 300),
  discount_type  text not null default 'percent' check (discount_type in ('percent', 'fixed')),
  discount_value integer not null default 0 check (discount_value >= 0 and discount_value <= 100000000),
  scope          text not null default 'all' check (scope in ('all', 'category', 'items')),
  category_id    bigint references public.menu_categories (id) on delete set null,
  item_ids       bigint[] not null default '{}' check (cardinality(item_ids) <= 300),
  except_ids     bigint[] not null default '{}' check (cardinality(except_ids) <= 300),
  show_ad        boolean not null default true,
  starts_at      timestamptz,
  ends_at        timestamptz,
  active         boolean not null default true,
  deleted_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint offers_percent_max check (discount_type <> 'percent' or discount_value <= 100),
  constraint offers_dates check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index if not exists offers_cafe_idx on public.offers (cafe_id) where deleted_at is null;
create index if not exists offers_category_idx on public.offers (category_id);

create table if not exists public.cafe_events (
  id          bigint generated always as identity primary key,
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  day         date,
  active      boolean not null default true,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists cafe_events_cafe_idx on public.cafe_events (cafe_id) where deleted_at is null;

-- اللون فارغ = لون المقهى نفسه
create table if not exists public.menu_style (
  cafe_id     uuid primary key references public.cafes (id) on delete cascade,
  tape_speed  smallint not null default 4 check (tape_speed between 1 and 10),
  tape_color  text check (tape_color is null or tape_color ~ '^#[0-9a-f]{6}$'),
  tape_bright smallint not null default 0 check (tape_bright between -30 and 30),
  tape_glow   smallint not null default 0 check (tape_glow between 0 and 100),
  updated_at  timestamptz not null default now()
);

alter table public.offers enable row level security;
alter table public.cafe_events enable row level security;
alter table public.menu_style enable row level security;
revoke all on public.offers, public.cafe_events, public.menu_style from anon, authenticated;

-- ---------------------------------------------------------
-- السعر بعد العرض: أفضل خصم فعّال الآن على هذا الصنف
-- ---------------------------------------------------------
create or replace function private.offer_price(p_cafe uuid, p_item bigint, p_cat bigint, p_price integer) returns integer
language sql stable security definer set search_path = '' as $$
  select greatest(0, least(p_price, coalesce(min(case o.discount_type
           when 'percent' then p_price - round(p_price * o.discount_value / 100.0)::integer
           else p_price - o.discount_value end), p_price)))
    from public.offers o
   where o.cafe_id = p_cafe and o.kind = 'discount' and o.active and o.deleted_at is null and o.discount_value > 0
     and (o.starts_at is null or o.starts_at <= now()) and (o.ends_at is null or o.ends_at > now())
     and case o.scope when 'all' then not p_item = any (o.except_ids)
                      when 'category' then o.category_id = p_cat and not p_item = any (o.except_ids)
                      else p_item = any (o.item_ids) end
$$;

/** ما يظهر في الشريط: العروض المعلنة الفعّالة، والفعاليات القادمة */
create or replace function private.tape_texts(p_cafe uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(t order by k, at), '[]'::jsonb) from (
    select 1 as k, o.created_at as at,
           jsonb_build_object('kind', o.kind, 'text', o.title, 'sub', o.description) as t
      from public.offers o
     where o.cafe_id = p_cafe and o.active and o.deleted_at is null and o.show_ad and o.title <> ''
       and (o.starts_at is null or o.starts_at <= now()) and (o.ends_at is null or o.ends_at > now())
    union all
    select 2, coalesce(e.day::timestamptz, e.created_at),
           jsonb_build_object('kind', 'event', 'text', e.title, 'sub', e.description, 'day', e.day)
      from public.cafe_events e
     where e.cafe_id = p_cafe and e.active and e.deleted_at is null
       and (e.day is null or e.day >= (now() at time zone 'Asia/Damascus')::date)
  ) x
$$;

create or replace function private.tape_style(p_cafe uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('tape_speed', s.tape_speed, 'tape_color', s.tape_color, 'tape_bright', s.tape_bright, 'tape_glow', s.tape_glow)
                     from public.menu_style s where s.cafe_id = p_cafe),
                  '{"tape_speed": 4, "tape_color": null, "tape_bright": 0, "tape_glow": 0}'::jsonb)
$$;

-- ---------------------------------------------------------
-- المنيو العام: بلا المخفي، مع الحالة والسعر بعد العرض والشريط
-- ---------------------------------------------------------
create or replace function public.public_menu(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_cafe public.cafes; v_cfg public.order_settings; v_orders boolean;
begin
  select * into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe.id is null then return jsonb_build_object('found', false); end if;
  if not private.has_menu_public(v_cafe.id) then
    return jsonb_build_object('found', true, 'open', false, 'cafe', jsonb_build_object('name', v_cafe.name));
  end if;
  v_cfg := private.order_cfg(v_cafe.id);
  v_orders := private.orders_on(v_cafe.id) and v_cfg.accepting;
  return jsonb_build_object('found', true, 'open', true,
    'cafe', jsonb_build_object('id', v_cafe.id, 'name', v_cafe.name, 'logo', v_cafe.logo_url, 'color', v_cafe.brand_color),
    'ordering', jsonb_build_object('on', v_orders, 'tables', case when v_orders then v_cfg.tables else 0 end,
                                   'takeaway', v_orders and v_cfg.takeaway),
    'tape', private.tape_texts(v_cafe.id),
    'tape_style', private.tape_style(v_cafe.id),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'description', i.description,
                    'price', private.offer_price(v_cafe.id, i.id, i.category_id, i.price),
                    'was', case when private.offer_price(v_cafe.id, i.id, i.category_id, i.price) < i.price then i.price end,
                    'image', i.image_path, 'available', i.available, 'label', i.off_label) order by i.sort, i.id), '[]'::jsonb)
                  from public.menu_items i where i.category_id = c.id and not i.hidden))
      order by c.sort, c.id) from public.menu_categories c where c.cafe_id = v_cafe.id), '[]'::jsonb));
end;
$$;

-- لوحة المنيو للموظفين: الحالة وسعر العرض (نقطة البيع تعرض سعر العرض)
create or replace function public.menu_admin(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.menu_can_view(p_cafe) then raise exception 'أداة المنيو غير مفعّلة لهذا المقهى'; end if;
  return jsonb_build_object(
    'can_edit', private.menu_can_edit(p_cafe),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort, id)
                            from public.menu_categories where cafe_id = p_cafe), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'category_id', category_id, 'name', name,
                              'description', description, 'price', price, 'image_path', image_path, 'available', available,
                              'hidden', hidden, 'off_label', off_label,
                              'offer_price', nullif(private.offer_price(p_cafe, id, category_id, price), price))
                              order by sort, id)
                       from public.menu_items where cafe_id = p_cafe), '[]'::jsonb));
end;
$$;

/** حالة صنف أو عدة أصناف (كل الفريق ما عدا… مثل «متوفر/نفد»): available, sold_out, soon, custom, hidden */
create or replace function public.menu_set_status(p_cafe uuid, p_ids bigint[], p_status text, p_label text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_label text := nullif(btrim(coalesce(p_label, '')), ''); v_n integer; v_names text;
begin
  if not private.menu_can_view(p_cafe) then raise exception 'أداة المنيو غير مفعّلة لهذا المقهى'; end if;
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 300 then raise exception 'اختر صنفاً واحداً على الأقل'; end if;
  if p_status not in ('available', 'sold_out', 'soon', 'custom', 'hidden') then raise exception 'حالة غير معروفة'; end if;
  if p_status = 'custom' and (v_label is null or char_length(v_label) > 30) then raise exception 'اكتب الحالة (حتى 30 حرفاً)'; end if;
  update public.menu_items set
      available = p_status = 'available',
      hidden = p_status = 'hidden',
      off_label = case p_status when 'soon' then 'قريباً' when 'custom' then v_label end,
      updated_at = now()
   where cafe_id = p_cafe and id = any (p_ids);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'الصنف غير موجود'; end if;
  select string_agg(name, '، ' order by sort, id) into v_names from (select name, sort, id from public.menu_items where cafe_id = p_cafe and id = any (p_ids) limit 6) x;
  perform private.audit(p_cafe, 'حالة صنف', left(v_names || case when v_n > 6 then ' و' || (v_n - 6) || ' غيرها' else '' end, 120),
    case p_status when 'available' then 'متوفر' when 'sold_out' then 'نفد' when 'soon' then 'قريباً' when 'hidden' then 'مخفي' else v_label end);
  perform private.menu_ping(p_cafe);
  return v_n;
end;
$$;

-- ---------------------------------------------------------
-- إدارة العروض والفعاليات (المالك والمدير والكاشير، وكل تغيير في سجل التتبع)
-- ---------------------------------------------------------
create or replace function private.promo_assert(p_cafe uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.menu_can_view(p_cafe) then raise exception 'أداة المنيو غير مفعّلة لهذا المقهى'; end if;
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager', 'cashier'), false) then
    raise exception 'العروض والفعاليات للمالك والمدير والكاشير';
  end if;
end;
$$;

create or replace function private.offer_json(o public.offers) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'kind', o.kind, 'title', o.title, 'description', o.description,
    'discount_type', o.discount_type, 'discount_value', o.discount_value, 'scope', o.scope, 'category_id', o.category_id,
    'item_ids', o.item_ids, 'except_ids', o.except_ids, 'show_ad', o.show_ad, 'starts_at', o.starts_at, 'ends_at', o.ends_at,
    'active', o.active, 'created_at', o.created_at)
$$;

create or replace function public.promo_admin(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.promo_assert(p_cafe);
  return jsonb_build_object('now', now(),
    'offers', coalesce((select jsonb_agg(private.offer_json(o) order by o.id desc) from public.offers o where o.cafe_id = p_cafe and o.deleted_at is null), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'description', e.description, 'day', e.day, 'active', e.active) order by e.id desc)
                          from public.cafe_events e where e.cafe_id = p_cafe and e.deleted_at is null), '[]'::jsonb),
    'style', private.tape_style(p_cafe),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort, id) from public.menu_categories where cafe_id = p_cafe), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'category_id', category_id, 'price', price) order by sort, id)
                         from public.menu_items where cafe_id = p_cafe), '[]'::jsonb));
end;
$$;

create or replace function public.offer_save(p_cafe uuid, p_id bigint, p_offer jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_kind text := coalesce(p_offer->>'kind', 'ad');
  v_title text := btrim(regexp_replace(coalesce(p_offer->>'title', ''), '\s+', ' ', 'g'));
  v_desc text := btrim(coalesce(p_offer->>'description', ''));
  v_type text := coalesce(p_offer->>'discount_type', 'percent');
  v_val integer; v_scope text := coalesce(p_offer->>'scope', 'all'); v_cat bigint;
  v_items bigint[]; v_except bigint[]; v_start timestamptz; v_end timestamptz; v_o public.offers; v_old public.offers;
begin
  perform private.promo_assert(p_cafe);
  if p_offer is null or jsonb_typeof(p_offer) <> 'object' then raise exception 'بيانات العرض غير صالحة'; end if;
  if v_kind not in ('ad', 'discount') or v_type not in ('percent', 'fixed') or v_scope not in ('all', 'category', 'items') then
    raise exception 'بيانات العرض غير صالحة';
  end if;
  begin
    v_val := coalesce((p_offer->>'discount_value')::integer, 0);
    v_cat := nullif(p_offer->>'category_id', '')::bigint;
    v_items := coalesce(array(select jsonb_array_elements_text(coalesce(p_offer->'item_ids', '[]'::jsonb))::bigint), '{}');
    v_except := coalesce(array(select jsonb_array_elements_text(coalesce(p_offer->'except_ids', '[]'::jsonb))::bigint), '{}');
    v_start := nullif(p_offer->>'starts_at', '')::timestamptz;
    v_end := nullif(p_offer->>'ends_at', '')::timestamptz;
  exception when others then raise exception 'بيانات العرض غير صالحة';
  end;
  if char_length(v_title) > 200 or char_length(v_desc) > 300 then raise exception 'النص طويل جداً'; end if;
  if v_kind = 'ad' then
    if v_title = '' then raise exception 'اكتب نص الإعلان'; end if;
    v_val := 0; v_scope := 'all'; v_cat := null; v_items := '{}'; v_except := '{}';
  else
    if v_val <= 0 then raise exception 'قيمة الخصم يجب أن تكون أكبر من صفر'; end if;
    if v_type = 'percent' and v_val > 100 then raise exception 'النسبة لا تتجاوز 100%%'; end if;
    if v_scope = 'category' and not exists (select 1 from public.menu_categories where id = v_cat and cafe_id = p_cafe) then raise exception 'اختر قسماً'; end if;
    if v_scope <> 'category' then v_cat := null; end if;
    if v_scope = 'items' then
      v_except := '{}';
      if cardinality(v_items) = 0 then raise exception 'اختر صنفاً واحداً على الأقل'; end if;
    else v_items := '{}';
    end if;
    if cardinality(v_items) > 300 or cardinality(v_except) > 300 then raise exception 'عدد الأصناف كبير. اختر «قسم» أو «كل المنيو» واستثنِ الباقي'; end if;
    -- أصناف من هذا المقهى فقط
    v_items := array(select id from public.menu_items where cafe_id = p_cafe and id = any (v_items));
    v_except := array(select id from public.menu_items where cafe_id = p_cafe and id = any (v_except));
    if v_scope = 'items' and cardinality(v_items) = 0 then raise exception 'اختر صنفاً واحداً على الأقل'; end if;
    if coalesce((p_offer->>'show_ad')::boolean, true) and v_title = '' then raise exception 'اكتب عنوان العرض (يظهر على الشريط)'; end if;
  end if;
  if v_start is not null and v_end is not null and v_end <= v_start then raise exception 'تاريخ النهاية يجب أن يكون بعد البداية'; end if;

  if p_id is null then
    insert into public.offers (cafe_id, kind, title, description, discount_type, discount_value, scope, category_id, item_ids, except_ids,
                               show_ad, starts_at, ends_at, active)
    values (p_cafe, v_kind, v_title, v_desc, v_type, v_val, v_scope, v_cat, v_items, v_except,
            v_kind = 'ad' or coalesce((p_offer->>'show_ad')::boolean, true), v_start, v_end, coalesce((p_offer->>'active')::boolean, true))
    returning * into v_o;
  else
    select * into v_old from public.offers where id = p_id and cafe_id = p_cafe and deleted_at is null for update;
    if v_old.id is null then raise exception 'العرض غير موجود'; end if;
    if v_old.kind <> v_kind then raise exception 'لا يمكن تحويل الإعلان إلى خصم أو العكس'; end if;
    update public.offers set title = v_title, description = v_desc, discount_type = v_type, discount_value = v_val, scope = v_scope,
           category_id = v_cat, item_ids = v_items, except_ids = v_except, show_ad = v_kind = 'ad' or coalesce((p_offer->>'show_ad')::boolean, true),
           starts_at = v_start, ends_at = v_end, active = coalesce((p_offer->>'active')::boolean, v_old.active), updated_at = now()
     where id = p_id returning * into v_o;
  end if;
  perform private.audit(p_cafe, case when p_id is null then (case v_kind when 'ad' then 'إعلان جديد' else 'عرض خصم جديد' end) else 'تعديل عرض' end,
    left(coalesce(nullif(v_o.title, ''), 'خصم'), 120),
    case when v_kind = 'discount' then 'خصم ' || v_val || case v_type when 'percent' then '%' else ' ل.س' end
         || case v_scope when 'all' then ' على كل المنيو' when 'category' then ' على قسم' else ' على ' || cardinality(v_items) || ' صنف' end
         || case when cardinality(v_except) > 0 then ' عدا ' || cardinality(v_except) || ' صنف' else '' end else '' end);
  perform private.menu_ping(p_cafe);
  return private.offer_json(v_o);
end;
$$;

/** p_action: on أو off أو remove */
create or replace function public.offer_set(p_cafe uuid, p_id bigint, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_o public.offers;
begin
  perform private.promo_assert(p_cafe);
  if p_action not in ('on', 'off', 'remove') then raise exception 'طلب غير معروف'; end if;
  update public.offers set active = case p_action when 'on' then true when 'off' then false else active end,
         deleted_at = case when p_action = 'remove' then now() end, updated_at = now()
   where id = p_id and cafe_id = p_cafe and deleted_at is null returning * into v_o;
  if v_o.id is null then raise exception 'العرض غير موجود'; end if;
  perform private.audit(p_cafe, case p_action when 'on' then 'تفعيل عرض' when 'off' then 'إيقاف عرض' else 'حذف عرض' end, left(coalesce(nullif(v_o.title, ''), 'خصم'), 120), '');
  perform private.menu_ping(p_cafe);
end;
$$;

create or replace function public.event_save(p_cafe uuid, p_id bigint, p_title text, p_description text, p_day date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_title text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')); v_id bigint;
begin
  perform private.promo_assert(p_cafe);
  if v_title = '' or char_length(v_title) > 80 then raise exception 'اكتب اسم الفعالية (حتى 80 حرفاً)'; end if;
  if char_length(coalesce(p_description, '')) > 300 then raise exception 'الوصف طويل جداً'; end if;
  if p_id is null then
    insert into public.cafe_events (cafe_id, title, description, day) values (p_cafe, v_title, btrim(coalesce(p_description, '')), p_day) returning id into v_id;
  else
    update public.cafe_events set title = v_title, description = btrim(coalesce(p_description, '')), day = p_day, updated_at = now()
     where id = p_id and cafe_id = p_cafe and deleted_at is null returning id into v_id;
    if v_id is null then raise exception 'الفعالية غير موجودة'; end if;
  end if;
  perform private.audit(p_cafe, case when p_id is null then 'فعالية جديدة' else 'تعديل فعالية' end, left(v_title, 120), coalesce(p_day::text, ''));
  perform private.menu_ping(p_cafe);
  return v_id;
end;
$$;

create or replace function public.event_set(p_cafe uuid, p_id bigint, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title text;
begin
  perform private.promo_assert(p_cafe);
  if p_action not in ('on', 'off', 'remove') then raise exception 'طلب غير معروف'; end if;
  update public.cafe_events set active = case p_action when 'on' then true when 'off' then false else active end,
         deleted_at = case when p_action = 'remove' then now() end, updated_at = now()
   where id = p_id and cafe_id = p_cafe and deleted_at is null returning title into v_title;
  if v_title is null then raise exception 'الفعالية غير موجودة'; end if;
  perform private.audit(p_cafe, case p_action when 'on' then 'إظهار فعالية' when 'off' then 'إيقاف فعالية' else 'حذف فعالية' end, left(v_title, 120), '');
  perform private.menu_ping(p_cafe);
end;
$$;

create or replace function public.tape_style_save(p_cafe uuid, p_style jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_color text := lower(nullif(p_style->>'tape_color', ''));
begin
  perform private.promo_assert(p_cafe);
  if v_color is not null and v_color !~ '^#[0-9a-f]{6}$' then raise exception 'لون غير صالح'; end if;
  begin
    insert into public.menu_style (cafe_id, tape_speed, tape_color, tape_bright, tape_glow, updated_at)
    values (p_cafe, coalesce((p_style->>'tape_speed')::smallint, 4), v_color, coalesce((p_style->>'tape_bright')::smallint, 0),
            coalesce((p_style->>'tape_glow')::smallint, 0), now())
    on conflict (cafe_id) do update set tape_speed = excluded.tape_speed, tape_color = excluded.tape_color,
       tape_bright = excluded.tape_bright, tape_glow = excluded.tape_glow, updated_at = now();
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'قيم الشريط غير صالحة';
  end;
  perform private.audit(p_cafe, 'مظهر الشريط', '', '');
  perform private.menu_ping(p_cafe);
  return private.tape_style(p_cafe);
end;
$$;

-- ---------------------------------------------------------
-- السعر بعد العرض في إنشاء الطلب وإضافة صنف لطلب قائم.
-- نعدّل النص الحيّ للدالتين (بعد pv_0014) بدل إعادة كتابتهما، ونتأكد أن كل تبديل حدث.
-- ---------------------------------------------------------
do $mig$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('private.create_order(uuid,text,integer,text,text,text,jsonb,text)'::regprocedure);
  if position('private.offer_price' in v_def) = 0 then
    v_new := replace(v_def, 'v_price := coalesce((r.e->>''price'')::bigint, v_it.price);',
                     'v_price := coalesce((r.e->>''price'')::bigint, private.offer_price(p_cafe, v_it.id, v_it.category_id, v_it.price));');
    v_new := replace(v_new, 'coalesce((e->>''price'')::integer, i.price), (e->>''qty'')::int',
                     'coalesce((e->>''price'')::integer, private.offer_price(p_cafe, i.id, i.category_id, i.price)), (e->>''qty'')::int');
    v_new := replace(v_new, 'case when coalesce((e->>''manual'')::boolean, false) then null else i.price end',
                     'case when coalesce((e->>''manual'')::boolean, false) then null else private.offer_price(p_cafe, i.id, i.category_id, i.price) end');
    if (length(v_new) - length(replace(v_new, 'private.offer_price', ''))) / length('private.offer_price') <> 3 then
      raise exception 'pv_0019: create_order لم يتطابق النص المتوقع';
    end if;
    execute v_new;
  end if;

  v_def := pg_get_functiondef(to_regprocedure('private.order_edit_core(uuid,bigint,jsonb,boolean)'));
  if position('private.offer_price' in v_def) = 0 then
    v_new := replace(v_def, 'v_total := v_total + i.price::bigint * (r.e->>''qty'')::int;',
                     'v_total := v_total + private.offer_price(p_cafe, i.id, i.category_id, i.price)::bigint * (r.e->>''qty'')::int;');
    v_new := replace(v_new, 'values (v_o.id, i.id, i.name, i.price, (r.e->>''qty'')::int,',
                     'values (v_o.id, i.id, i.name, private.offer_price(p_cafe, i.id, i.category_id, i.price), (r.e->>''qty'')::int,');
    if (length(v_new) - length(replace(v_new, 'private.offer_price', ''))) / length('private.offer_price') <> 2 then
      raise exception 'pv_0019: order_edit_core لم يتطابق النص المتوقع';
    end if;
    execute v_new;
  end if;
end;
$mig$;

revoke all on function private.item_status_sync(), private.offer_price(uuid, bigint, bigint, integer), private.tape_texts(uuid), private.tape_style(uuid),
  private.promo_assert(uuid), private.offer_json(public.offers) from public, anon, authenticated;
revoke all on function public.menu_set_status(uuid, bigint[], text, text), public.promo_admin(uuid), public.offer_save(uuid, bigint, jsonb),
  public.offer_set(uuid, bigint, text), public.event_save(uuid, bigint, text, text, date), public.event_set(uuid, bigint, text),
  public.tape_style_save(uuid, jsonb) from public, anon;
grant execute on function public.menu_set_status(uuid, bigint[], text, text), public.promo_admin(uuid), public.offer_save(uuid, bigint, jsonb),
  public.offer_set(uuid, bigint, text), public.event_save(uuid, bigint, text, text, date), public.event_set(uuid, bigint, text),
  public.tape_style_save(uuid, jsonb) to authenticated;
