-- =========================================================
-- pv_0045 — إيقاف الحسابات المفعّلة (طلب المالك 2026-12-12) + نوع النشاط في الطباعة والمنيو العام
-- الإيقاف: يُقفل الحساب فوراً (كل الأدوات والمنيو العام) وتبقى بياناته كلها. تُحفظ المدة المتبقية للمشترك،
-- والاستئناف يعيد له مدته كما كانت. التجريبي له «إيقاف» خاص في «الحسابات التجريبية».
-- الإيقاف يُنفَّذ على النشاط الرئيسي وتتبعه فروعه (المشغّل branch_sub_sync).
-- =========================================================
alter table public.subscriptions add column if not exists paused_left interval;
alter table public.subscriptions add column if not exists suspended_at timestamptz;

create or replace function private.branch_sub_sync() returns trigger
language plpgsql security definer set search_path to '' as $function$
begin
  if (select parent_id from public.cafes where id = new.cafe_id) is null then
    update public.subscriptions s
       set modules = new.modules, starts_at = new.starts_at, ends_at = new.ends_at, order_id = new.order_id, trial = new.trial,
           paused_left = new.paused_left, suspended_at = new.suspended_at, updated_at = now()
      from public.cafes c
     where c.parent_id = new.cafe_id and s.cafe_id = c.id
       and (s.modules, s.starts_at, s.ends_at, s.order_id, s.trial, s.paused_left, s.suspended_at)
           is distinct from (new.modules, new.starts_at, new.ends_at, new.order_id, new.trial, new.paused_left, new.suspended_at);
  else
    update public.subscriptions s set trial = p.trial, paused_left = p.paused_left, suspended_at = p.suspended_at
      from public.cafes c join public.subscriptions p on p.cafe_id = c.parent_id
     where c.id = new.cafe_id and s.cafe_id = new.cafe_id
       and (s.trial, s.paused_left, s.suspended_at) is distinct from (p.trial, p.paused_left, p.suspended_at);
  end if;
  return null;
end;
$function$;

/* المنطق دون فحص الصلاحية (الفحص في الدالة العامة). يعيد true إن تغيّر شيء */
create or replace function private.suspend_core(p_cafe uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path to '' as $function$
declare v_c public.cafes; v_s public.subscriptions;
begin
  select * into v_c from public.cafes where id = p_cafe;
  if v_c.id is null then raise exception 'النشاط غير موجود'; end if;
  if v_c.parent_id is not null then raise exception 'هذا فرع. أوقف النشاط الرئيسي وتتبعه فروعه'; end if;
  select * into v_s from public.subscriptions where cafe_id = p_cafe for update;
  if v_s.cafe_id is null then raise exception 'لا يوجد اشتراك لهذا النشاط'; end if;
  if v_s.trial then raise exception 'هذا حساب تجريبي. أوقفه من «الحسابات التجريبية»'; end if;
  if p_on then
    if v_s.paused_left is not null then return false; end if;
    update public.subscriptions set paused_left = greatest(ends_at - now(), interval '0'), suspended_at = now(),
           ends_at = now() - interval '1 year', updated_at = now() where cafe_id = p_cafe;
  else
    if v_s.paused_left is null then return false; end if;
    update public.subscriptions set ends_at = now() + paused_left, paused_left = null, suspended_at = null, updated_at = now() where cafe_id = p_cafe;
  end if;
  return true;
end;
$function$;
revoke all on function private.suspend_core(uuid, boolean) from public, anon, authenticated;

create or replace function public.pv_suspend_cafe(p_cafe uuid, p_on boolean) returns void
language plpgsql security definer set search_path to '' as $function$
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  perform private.suspend_core(p_cafe, coalesce(p_on, true));
end;
$function$;
revoke all on function public.pv_suspend_cafe(uuid, boolean) from public, anon;
grant execute on function public.pv_suspend_cafe(uuid, boolean) to authenticated;

/* التجديد لا يمسّ حساباً موقوفاً: تُستأنف مدته أولاً */
create or replace function public.pv_renew_cafe(p_cafe uuid, p_months integer) returns timestamptz
language plpgsql security definer set search_path to '' as $function$
declare v_end timestamptz;
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  if p_months is null or p_months not between 1 and 36 then raise exception 'المدة غير صالحة'; end if;
  if exists (select 1 from public.subscriptions where cafe_id = p_cafe and paused_left is not null) then
    raise exception 'الحساب موقوف. استأنفه أولاً ثم جدّده';
  end if;
  update public.subscriptions set ends_at = (case when trial then now() else greatest(ends_at, now()) end) + make_interval(months => p_months), trial = false, updated_at = now()
   where cafe_id = p_cafe returning ends_at into v_end;
  if v_end is null then raise exception 'المقهى غير موجود'; end if;
  return v_end;
end;
$function$;

create or replace function public.my_cafes() returns jsonb
language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color, 'parent_id', c.parent_id, 'branch_label', c.branch_label,
      'kind', c.kind,
      'role', m.role, 'member_name', m.name,
      'modules', case when private.sub_state(s.ends_at, s.trial) in ('active', 'grace') then s.modules else '{}'::jsonb end,
      'subscribed', coalesce(s.modules, '{}'::jsonb),
      'ends_at', case when s.paused_left is null then s.ends_at end, 'state', private.sub_state(s.ends_at, s.trial), 'grace_days', private.grace_days(),
      'trial', coalesce(s.trial, false), 'suspended', s.paused_left is not null
    ) order by c.created_at), '[]'::jsonb)
  from public.cafe_members m
  join public.cafes c on c.id = m.cafe_id
  left join public.subscriptions s on s.cafe_id = c.id
  where m.user_id = auth.uid();
$function$;

create or replace function public.pv_list_cafes() returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'created_at', c.created_at, 'kind', c.kind, 'parent_id', c.parent_id,
      'owner', (select u.email from public.cafe_members m join auth.users u on u.id = m.user_id
                where m.cafe_id = c.id and m.role = 'owner' limit 1),
      'modules', coalesce(s.modules, '{}'::jsonb), 'ends_at', case when s.paused_left is null then s.ends_at end,
      'state', case when s.paused_left is not null then 'suspended' else private.sub_state(s.ends_at, s.trial) end,
      'trial', coalesce(s.trial, false), 'suspended_at', s.suspended_at,
      'paused_days', case when s.paused_left is not null then ceil(extract(epoch from s.paused_left) / 86400)::int end,
      'order_ref', (select o.ref from public.pv_orders o where o.id = s.order_id)
    ) order by s.ends_at nulls first), '[]'::jsonb)
    from public.cafes c left join public.subscriptions s on s.cafe_id = c.id);
end;
$function$;

-- ---------- نوع النشاط في الطباعة والمنيو العام (لكل نوع هويته) ----------
create or replace function public.print_settings(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
begin
  return (select jsonb_build_object('role', v_role, 'cafe', c.name, 'receipt', c.receipt, 'kind', c.kind) from public.cafes c where c.id = p_cafe);
end;
$function$;

create or replace function public.public_menu(p_slug text) returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare v_cafe public.cafes; v_cfg public.order_settings; v_orders boolean;
begin
  select * into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe.id is null then return jsonb_build_object('found', false); end if;
  if not private.has_menu_public(v_cafe.id) then
    return jsonb_build_object('found', true, 'open', false, 'cafe', jsonb_build_object('name', v_cafe.name, 'kind', v_cafe.kind));
  end if;
  v_cfg := private.order_cfg(v_cafe.id);
  v_orders := private.orders_on(v_cafe.id) and v_cfg.accepting;
  return jsonb_build_object('found', true, 'open', true,
    'cafe', jsonb_build_object('id', v_cafe.id, 'name', v_cafe.name, 'logo', v_cafe.logo_url, 'color', v_cafe.brand_color, 'kind', v_cafe.kind),
    'ordering', jsonb_build_object('on', v_orders, 'tables', case when v_orders then v_cfg.tables else 0 end, 'table_list', case when v_orders then private.table_list(v_cafe.id) else '[]'::jsonb end,
                                   'takeaway', v_orders and v_cfg.takeaway),
    'wifi', case when v_orders then private.wifi_info(v_cafe.id) end,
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
$function$;
