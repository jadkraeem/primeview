-- =========================================================
-- pv_0039 — حسابات تجريبية لبرايم كاش (طلب المالك 2026-12-11)
-- ينشئها المدير من لوحة الإدارة بمدة يختارها. subscriptions.trial = true: بلا أيام سماح، تُقفل عند انتهاء المدة تماماً.
-- الحساب نفسه (البريد وكلمة المرور) تنشئه الدالة الطرفية trial-account بعد أن تتأكد أن الطالب مدير (aal2).
-- التجديد المدفوع (pv_renew_cafe) يحوّل التجريبي إلى اشتراك حقيقي وتبقى بياناته.
-- =========================================================
alter table public.subscriptions add column if not exists trial boolean not null default false;

create or replace function private.sub_state(p_ends timestamptz, p_trial boolean) returns text
language sql stable set search_path to '' as $function$
  select case when not coalesce(p_trial, false) then private.sub_state(p_ends)
              when p_ends > now() then 'active' else 'expired' end;
$function$;
revoke all on function private.sub_state(timestamptz, boolean) from public, anon, authenticated;

create or replace function private.has_module(p_cafe uuid, p_module text) returns boolean
language sql stable security definer set search_path to '' as $function$
  select exists (
    select 1 from public.cafe_members m join public.subscriptions s on s.cafe_id = m.cafe_id
    where m.cafe_id = p_cafe and m.user_id = auth.uid()
      and s.modules ? p_module and private.sub_state(s.ends_at, s.trial) in ('active', 'grace'));
$function$;
create or replace function private.orders_on(p_cafe uuid) returns boolean
language sql stable security definer set search_path to '' as $function$
  select coalesce((select (s.modules ? 'orders') and private.sub_state(s.ends_at, s.trial) in ('active', 'grace') from public.subscriptions s where s.cafe_id = p_cafe), false);
$function$;
create or replace function private.inv_on(p_cafe uuid) returns boolean
language sql stable security definer set search_path to '' as $function$
  select coalesce((select (s.modules ? 'inventory') and private.sub_state(s.ends_at, s.trial) in ('active', 'grace') from public.subscriptions s where s.cafe_id = p_cafe), false);
$function$;
create or replace function private.loy_on(p_cafe uuid) returns boolean
language sql stable security definer set search_path to '' as $function$
  select coalesce((select (s.modules ? 'loyalty') and private.sub_state(s.ends_at, s.trial) in ('active', 'grace') from public.subscriptions s where s.cafe_id = p_cafe), false);
$function$;
create or replace function private.has_menu_public(p_cafe uuid) returns boolean
language sql stable security definer set search_path to '' as $function$
  select coalesce((select (s.modules ? 'menu') and private.sub_state(s.ends_at, s.trial) in ('active', 'grace') from public.subscriptions s where s.cafe_id = p_cafe), false);
$function$;

create or replace function public.my_cafes() returns jsonb
language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color, 'parent_id', c.parent_id, 'branch_label', c.branch_label,
      'kind', c.kind,
      'role', m.role, 'member_name', m.name,
      'modules', case when private.sub_state(s.ends_at, s.trial) in ('active', 'grace') then s.modules else '{}'::jsonb end,
      'subscribed', coalesce(s.modules, '{}'::jsonb),
      'ends_at', s.ends_at, 'state', private.sub_state(s.ends_at, s.trial), 'grace_days', private.grace_days(), 'trial', coalesce(s.trial, false)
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
      'modules', coalesce(s.modules, '{}'::jsonb), 'ends_at', s.ends_at, 'state', private.sub_state(s.ends_at, s.trial), 'trial', coalesce(s.trial, false),
      'order_ref', (select o.ref from public.pv_orders o where o.id = s.order_id)
    ) order by s.ends_at nulls first), '[]'::jsonb)
    from public.cafes c left join public.subscriptions s on s.cafe_id = c.id);
end;
$function$;

create or replace function public.pv_renew_cafe(p_cafe uuid, p_months integer) returns timestamptz
language plpgsql security definer set search_path to '' as $function$
declare v_end timestamptz;
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  if p_months is null or p_months not between 1 and 36 then raise exception 'المدة غير صالحة'; end if;
  -- التجريبي يصير اشتراكاً مدفوعاً، ومدته من الآن
  update public.subscriptions set ends_at = (case when trial then now() else greatest(ends_at, now()) end) + make_interval(months => p_months), trial = false, updated_at = now()
   where cafe_id = p_cafe returning ends_at into v_end;
  if v_end is null then raise exception 'المقهى غير موجود'; end if;
  return v_end;
end;
$function$;

-- الفروع تتبع النشاط الرئيسي في العلامة أيضاً
create or replace function private.branch_sub_sync() returns trigger
language plpgsql security definer set search_path to '' as $function$
begin
  if (select parent_id from public.cafes where id = new.cafe_id) is null then
    update public.subscriptions s
       set modules = new.modules, starts_at = new.starts_at, ends_at = new.ends_at, order_id = new.order_id, trial = new.trial, updated_at = now()
      from public.cafes c
     where c.parent_id = new.cafe_id and s.cafe_id = c.id
       and (s.modules, s.starts_at, s.ends_at, s.order_id, s.trial) is distinct from (new.modules, new.starts_at, new.ends_at, new.order_id, new.trial);
  else
    update public.subscriptions s set trial = p.trial
      from public.cafes c join public.subscriptions p on p.cafe_id = c.parent_id
     where c.id = new.cafe_id and s.cafe_id = new.cafe_id and s.trial is distinct from p.trial;
  end if;
  return null;
end;
$function$;

-- ---------- المدير ----------
/* للدالة الطرفية: هل صاحب هذه الجلسة مدير بعد رمز التحقق؟ */
create or replace function public.pv_assert_admin() returns void
language plpgsql stable security definer set search_path to '' as $function$
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
end;
$function$;
revoke all on function public.pv_assert_admin() from public, anon;
grant execute on function public.pv_assert_admin() to authenticated;

/* تغيير نهاية حساب تجريبي: من الآن + المدة. صفر = إيقاف فوراً */
create or replace function public.pv_trial_set(p_cafe uuid, p_minutes integer) returns timestamptz
language plpgsql security definer set search_path to '' as $function$
declare v_end timestamptz;
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  if p_minutes is null or p_minutes not between 0 and 129600 then raise exception 'المدة غير صالحة: من 10 دقائق إلى 90 يوماً'; end if;
  update public.subscriptions set ends_at = now() + make_interval(mins => p_minutes), updated_at = now()
   where cafe_id = p_cafe and trial returning ends_at into v_end;
  if v_end is null then raise exception 'هذا ليس حساباً تجريبياً'; end if;
  return v_end;
end;
$function$;
revoke all on function public.pv_trial_set(uuid, integer) from public, anon;
grant execute on function public.pv_trial_set(uuid, integer) to authenticated;

-- ---------- للخادم فقط (service_role) ----------
create or replace function public.trial_provision(p_user uuid, p_name text, p_kind text, p_modules jsonb, p_minutes integer, p_sample boolean) returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare v_cafe uuid; v_slug text; v_end timestamptz; v_data jsonb; v_c jsonb; v_i jsonb; v_cat bigint; v_cs integer := 0; v_is integer;
begin
  p_name := btrim(coalesce(p_name, ''));
  if char_length(p_name) not between 2 and 80 then raise exception 'اكتب اسم الحساب (من 2 إلى 80 حرفاً)'; end if;
  if p_kind is null or p_kind not in ('cafe', 'restaurant', 'shop', 'flowers', 'warehouse', 'school') then raise exception 'نوع النشاط غير صالح'; end if;
  if p_minutes is null or p_minutes not between 10 and 129600 then raise exception 'المدة غير صالحة: من 10 دقائق إلى 90 يوماً'; end if;
  perform private.check_modules(p_modules);
  if (select count(*) from public.subscriptions where trial and ends_at > now()) >= 100 then raise exception 'يوجد 100 حساب تجريبي فعّال. أوقف بعضها أولاً'; end if;
  loop
    v_slug := 'cafe-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    exit when not exists (select 1 from public.cafes where slug = v_slug);
  end loop;
  insert into public.cafes (slug, name, kind) values (v_slug, p_name, p_kind) returning id into v_cafe;
  insert into public.cafe_members (cafe_id, user_id, role) values (v_cafe, p_user, 'owner');
  insert into public.subscriptions (cafe_id, modules, starts_at, ends_at, trial)
  values (v_cafe, p_modules, now(), now() + make_interval(mins => p_minutes), true) returning ends_at into v_end;

  if p_sample then
    v_data := (case p_kind
      when 'cafe' then '[["مشروبات ساخنة",[["قهوة عربية",12000],["إسبريسو",10000],["كابتشينو",18000],["لاتيه",20000],["شاي",6000]]],["مشروبات باردة",[["آيس لاتيه",22000],["موهيتو",20000],["عصير برتقال",18000]]],["حلويات",[["تشيز كيك",28000],["كرواسون",15000]]]]'
      when 'restaurant' then '[["المقبلات",[["حمص",15000],["متبل",15000],["فتوش",18000]]],["الأطباق الرئيسية",[["شيش طاووق",55000],["كباب",60000],["برغر لحم",45000],["بيتزا",50000]]],["المشروبات",[["كولا",8000],["لبن عيران",7000],["ماء",3000]]]]'
      when 'shop' then '[["مواد غذائية",[["أرز 1 كغ",18000],["سكر 1 كغ",12000],["زيت 1 لتر",30000]]],["منظفات",[["صابون سائل",16000],["مسحوق غسيل",35000]]],["مشروبات",[["ماء",3000],["عصير",7000]]]]'
      when 'flowers' then '[["باقات",[["باقة ورد أحمر",150000],["باقة زنبق",180000],["باقة تخرج",120000]]],["تنسيقات",[["سلة ورد",250000],["صندوق ورد",220000]]],["إضافات",[["بطاقة إهداء",5000],["علبة شوكولا",60000]]]]'
      when 'warehouse' then '[["مواد أولية",[["طحين 50 كغ",350000],["سكر 50 كغ",550000]]],["تغليف",[["كرتون كبير",12000],["لفة نايلون",45000]]]]'
      else '[["الرسوم",[["القسط الشهري",300000],["رسم التسجيل",100000]]],["خدمات",[["النقل",150000],["الكتب",200000],["اللباس المدرسي",120000]]]]' end)::jsonb;
    for v_c in select * from jsonb_array_elements(v_data) loop
      v_cs := v_cs + 1; v_is := 0;
      insert into public.menu_categories (cafe_id, name, sort) values (v_cafe, v_c ->> 0, v_cs) returning id into v_cat;
      for v_i in select * from jsonb_array_elements(v_c -> 1) loop
        v_is := v_is + 1;
        insert into public.menu_items (cafe_id, category_id, name, price, sort) values (v_cafe, v_cat, v_i ->> 0, (v_i ->> 1)::integer, v_is);
      end loop;
    end loop;
  end if;
  return jsonb_build_object('cafe_id', v_cafe, 'slug', v_slug, 'ends_at', v_end);
end;
$function$;
revoke all on function public.trial_provision(uuid, text, text, jsonb, integer, boolean) from public, anon, authenticated;
grant execute on function public.trial_provision(uuid, text, text, jsonb, integer, boolean) to service_role;

/* صاحب الحساب التجريبي (لإصدار كلمة مرور جديدة له). لا يعيد شيئاً لحساب مدفوع */
create or replace function public.trial_owner(p_cafe uuid) returns uuid
language sql stable security definer set search_path to '' as $function$
  select m.user_id from public.cafe_members m
    join public.subscriptions s on s.cafe_id = m.cafe_id and s.trial
    join auth.users u on u.id = m.user_id and u.email like 'demo-%@trial.primeview.app'
   where m.cafe_id = p_cafe and m.role = 'owner' limit 1;
$function$;
revoke all on function public.trial_owner(uuid) from public, anon, authenticated;
grant execute on function public.trial_owner(uuid) to service_role;
