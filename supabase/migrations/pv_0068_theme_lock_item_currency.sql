-- pv_0068: (1) قفل تغيير لون الهوية: أول تغييرين مفتوحان، ثم مرة كل 60 يوماً،
--          ومدير PrimeView يستطيع فتح تغيير إضافي (بعد دفع العميل) من لوحة الإدارة.
--          (2) تسعير الصنف بالدولار من نموذج الصنف، وعملة العرض في صفحة الزبائن (ليرة أو دولار).

-- ========== (1) قفل لون الهوية ==========
alter table public.cafes add column if not exists theme_changes integer not null default 0;
alter table public.cafes add column if not exists theme_changed_at timestamptz;
alter table public.cafes add column if not exists theme_extra integer not null default 0;

-- حالة القفل لصفحة الإعدادات
create or replace function public.theme_state(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.cafes; v_next timestamptz;
begin
  if private.member_role(p_cafe) is null or private.member_role(p_cafe) not in ('owner', 'manager') then
    raise exception 'هذه العملية للمالك أو المدير فقط';
  end if;
  select * into v from public.cafes where id = p_cafe;
  if v.theme_extra <= 0 and v.theme_changes >= 2 and v.theme_changed_at is not null
     and v.theme_changed_at > now() - interval '60 days' then
    v_next := v.theme_changed_at + interval '60 days';
  end if;
  return jsonb_build_object('free_left', greatest(0, 2 - v.theme_changes), 'extra', v.theme_extra, 'next_at', v_next);
end;
$$;

create or replace function public.update_my_cafe(p_cafe uuid, p_name text, p_color text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.cafes;
begin
  if private.member_role(p_cafe) is null or private.member_role(p_cafe) not in ('owner', 'manager') then
    raise exception 'هذه العملية للمالك أو المدير فقط';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'الاسم غير صالح'; end if;
  if coalesce(p_color, '') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'اللون غير صالح'; end if;
  select * into v from public.cafes where id = p_cafe for update;
  if lower(coalesce(v.brand_color, '')) <> lower(p_color) then
    if v.theme_extra > 0 then
      update public.cafes set theme_extra = theme_extra - 1 where id = p_cafe;
    elsif v.theme_changes >= 2 and v.theme_changed_at is not null and v.theme_changed_at > now() - interval '60 days' then
      raise exception 'لا يمكن تغيير لون الهوية قبل %. للتغيير قبل الموعد تواصل مع برايم فيو.',
        to_char((v.theme_changed_at + interval '60 days') at time zone 'Asia/Damascus', 'YYYY-MM-DD');
    end if;
    update public.cafes set theme_changes = theme_changes + 1, theme_changed_at = now() where id = p_cafe;
    perform private.audit(p_cafe, 'الهوية', 'لون الهوية', 'من ' || coalesce(v.brand_color, '—') || ' إلى ' || p_color);
  end if;
  update public.cafes set name = btrim(p_name), brand_color = p_color where id = p_cafe;
  perform private.menu_ping(p_cafe);
end;
$$;

-- مدير PrimeView: فتح تغيير إضافي واحد (مدفوع) للعميل
create or replace function public.pv_theme_unlock(p_cafe uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  update public.cafes set theme_extra = least(theme_extra + 1, 5) where id = p_cafe returning theme_extra into v_n;
  if v_n is null then raise exception 'النشاط غير موجود'; end if;
  perform private.audit(p_cafe, 'الهوية', 'فتح تغيير إضافي للون', 'من إدارة برايم فيو');
  return v_n;
end;
$$;

revoke all on function public.theme_state(uuid) from public, anon;
revoke all on function public.pv_theme_unlock(uuid) from public, anon;
grant execute on function public.theme_state(uuid) to authenticated;
grant execute on function public.pv_theme_unlock(uuid) to authenticated;

-- ========== (2) عملة الصنف وعملة العرض ==========
alter table public.fx_settings add column if not exists menu_currency text not null default 'SYP';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'fx_settings_menu_currency_chk') then
    alter table public.fx_settings add constraint fx_settings_menu_currency_chk check (menu_currency in ('SYP', 'USD'));
  end if;
end $$;

-- سعر الصنف بالدولار من نموذج الصنف (لمن يحق له تعديل الأصناف). null = بالليرة
create or replace function public.menu_item_usd(p_cafe uuid, p_id bigint, p_usd numeric)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_rate numeric; v_usd numeric; v_price integer;
begin
  perform private.menu_assert_edit(p_cafe);
  if not exists (select 1 from public.menu_items i where i.id = p_id and i.cafe_id = p_cafe) then raise exception 'الصنف غير موجود'; end if;
  v_usd := case when p_usd is null then null else round(p_usd, 2) end;
  if v_usd is null then
    update public.item_usd set usd = null, updated_at = now() where item_id = p_id and usd is not null;
    return (select price from public.menu_items where id = p_id);
  end if;
  if v_usd <= 0 or v_usd > 100000 then raise exception 'سعر الدولار غير صالح'; end if;
  select f.usd_rate into v_rate from public.fx_settings f where f.cafe_id = p_cafe;
  if v_rate is null then raise exception 'حدّد سعر صرف الدولار أولاً من صفحة «سعر الدولار»'; end if;
  insert into public.item_usd (item_id, cafe_id, usd, updated_at) values (p_id, p_cafe, v_usd, now())
  on conflict (item_id) do update set usd = excluded.usd, updated_at = now();
  v_price := private.syp_from_usd(v_usd, v_rate);
  update public.menu_items set price = v_price, updated_at = now() where id = p_id and price is distinct from v_price;
  perform private.menu_ping(p_cafe);
  return v_price;
end;
$$;

-- عملة العرض في صفحة الزبائن (للمالك)
create or replace function public.fx_currency_save(p_cafe uuid, p_cur text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  perform private.fx_assert(p_cafe);
  if p_cur not in ('SYP', 'USD') then raise exception 'العملة غير صالحة'; end if;
  if p_cur = 'USD' and (select f.usd_rate from public.fx_settings f where f.cafe_id = p_cafe) is null then
    raise exception 'حدّد سعر صرف الدولار أولاً';
  end if;
  select f.menu_currency into v_old from public.fx_settings f where f.cafe_id = p_cafe;
  insert into public.fx_settings (cafe_id, menu_currency, updated_at) values (p_cafe, p_cur, now())
  on conflict (cafe_id) do update set menu_currency = excluded.menu_currency;
  if v_old is distinct from p_cur then
    perform private.audit(p_cafe, 'سعر الدولار', 'عملة العرض', 'صفحة الزبائن تعرض الأسعار ' || case when p_cur = 'USD' then 'بالدولار' else 'بالليرة' end);
    perform private.menu_ping(p_cafe);
  end if;
end;
$$;
revoke all on function public.menu_item_usd(uuid, bigint, numeric) from public, anon;
revoke all on function public.fx_currency_save(uuid, text) from public, anon;
grant execute on function public.menu_item_usd(uuid, bigint, numeric) to authenticated;
grant execute on function public.fx_currency_save(uuid, text) to authenticated;

create or replace function public.fx_admin(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.fx_assert(p_cafe);
  return jsonb_build_object(
    'rate', (select f.usd_rate from public.fx_settings f where f.cafe_id = p_cafe),
    'updated_at', (select f.updated_at from public.fx_settings f where f.cafe_id = p_cafe),
    'currency', coalesce((select f.menu_currency from public.fx_settings f where f.cafe_id = p_cafe), 'SYP'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'category', c.name, 'price', i.price, 'usd', u.usd)
                                         order by c.sort, c.id, i.sort, i.id)
                         from public.menu_items i join public.menu_categories c on c.id = i.category_id
                         left join public.item_usd u on u.item_id = i.id
                        where i.cafe_id = p_cafe), '[]'::jsonb));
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
                              'description', m.description, 'price', m.price, 'image_path', m.image_path, 'available', m.available,
                              'hidden', m.hidden, 'off_label', m.off_label, 'barcode', m.barcode,
                              'usd', (select u.usd from public.item_usd u where u.item_id = m.id),
                              'offer_price', nullif(private.offer_price(p_cafe, m.id, m.category_id, m.price), m.price))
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
    -- عملة العرض: الدولار فقط إن اختاره المالك وحدّد سعر الصرف؛ الطلب والدفع يبقيان بالليرة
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
                    'image', i.image_path, 'available', i.available, 'label', i.off_label) order by i.sort, i.id), '[]'::jsonb)
                  from public.menu_items i where i.category_id = c.id and not i.hidden))
      order by c.sort, c.id) from public.menu_categories c where c.cafe_id = v_cafe.id), '[]'::jsonb));
end;
$$;
