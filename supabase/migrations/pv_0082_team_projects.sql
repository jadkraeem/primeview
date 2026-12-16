-- pv_0082: مشاريع برايم فيو الخاصة (مثل ديلي دوز) داخل تطبيق الفريق الموحّد.
-- كل مشروع خاص = نشاط في جدول cafes + سطر في team_projects (رابط تطبيقه ودالة الجسر في قاعدته).
-- الإدارة (دعوات، أدوار، دوام، حضور، إيقاف) كلها هنا؛ ودالة الجسر في قاعدة المشروع تتحقق من الموظف
-- بسؤال هذه القاعدة بجلسته نفسها (team_external_me)، فلا مفتاح سري مشترك بين القاعدتين.

create table if not exists public.team_projects (
  cafe_id uuid primary key references public.cafes(id) on delete cascade,
  project text not null unique check (project ~ '^[a-z0-9-]{2,30}$'),
  app_url text not null check (app_url ~ '^https://'),
  bridge_url text not null check (bridge_url ~ '^https://'),
  created_at timestamptz not null default now()
);
alter table public.team_projects enable row level security;
revoke all on public.team_projects from anon, authenticated;

-- دعوة المالك الأول لمشروع خاص (تُنشئها إدارة PrimeView فقط)
alter table public.team_invites add column if not exists as_owner boolean not null default false;

create or replace function private.team_external(p_cafe uuid)
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('project', p.project, 'app_url', p.app_url, 'bridge_url', p.bridge_url) from public.team_projects p where p.cafe_id = p_cafe;
$$;

create or replace function public.my_cafes()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color, 'parent_id', c.parent_id, 'branch_label', c.branch_label,
      'kind', c.kind,
      'role', m.role, 'member_name', m.name,
      'modules', case when private.sub_state(s.ends_at, s.trial) in ('active', 'grace') then s.modules else '{}'::jsonb end,
      'subscribed', coalesce(s.modules, '{}'::jsonb),
      'ends_at', case when s.paused_left is null then s.ends_at end, 'state', private.sub_state(s.ends_at, s.trial), 'grace_days', private.grace_days(),
      'trial', coalesce(s.trial, false), 'suspended', s.paused_left is not null,
      'tools', case when m.role <> 'owner' then to_jsonb(a.tools) end,
      'job', a.job,
      'duty', case when m.role <> 'owner' then private.team_duty(c.id, m.user_id) end,
      'external', private.team_external(c.id)
    ) order by c.created_at), '[]'::jsonb)
  from public.cafe_members m
  join public.cafes c on c.id = m.cafe_id
  left join public.subscriptions s on s.cafe_id = c.id
  left join public.team_access a on a.cafe_id = m.cafe_id and a.user_id = m.user_id
  where m.user_id = auth.uid();
$function$;

create or replace function public.hall_me()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color,
    'member_name', h.name, 'kind', h.kind, 'role', 'hall', 'duty', private.team_duty(c.id, h.user_id), 'external', private.team_external(c.id))
  from public.hall_staff h join public.cafes c on c.id = h.cafe_id left join public.employees e on e.id = h.employee_id
  where h.user_id = auth.uid() and h.active and (h.employee_id is null or (e.active and e.deleted_at is null));
$function$;

create or replace function private.team_join_core(p_code text, p_user uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v public.team_invites; v_emp bigint; v_name text; v_phone text;
begin
  select * into v from public.team_invites where code_hash = private.team_code_hash(p_code) for update;
  if v.id is null or v.used_at is not null or v.revoked_at is not null or v.expires_at <= now() then
    raise exception 'رمز الدعوة غير صالح أو مستخدم أو انتهت مدته. اطلب رمزاً جديداً';
  end if;
  select name, phone into v_name, v_phone from public.team_people where user_id = p_user;
  v_name := coalesce(v_name, v.name);
  if exists (select 1 from public.cafe_members where cafe_id = v.cafe_id and user_id = p_user)
     or exists (select 1 from public.hall_staff where cafe_id = v.cafe_id and user_id = p_user and active) then
    raise exception 'أنت مسجّل في هذا المشروع من قبل';
  end if;
  if v.role in ('waiter', 'charcoal', 'hall') and exists (select 1 from public.hall_staff where user_id = p_user) then
    raise exception 'حسابك مسجّل كعامل صالة في مشروع آخر. استعمل رقماً أو بريداً آخر لهذا المشروع';
  end if;
  if (select count(*) from public.cafe_members where cafe_id = v.cafe_id) + (select count(*) from public.hall_staff where cafe_id = v.cafe_id and active) >= 60 then
    raise exception 'بلغ المشروع الحد الأعلى للموظفين';
  end if;
  if v.as_owner then
    insert into public.cafe_members (cafe_id, user_id, role, name) values (v.cafe_id, p_user, 'owner', left(v_name, 40));
    update public.team_invites set used_at = now(), used_by = p_user where id = v.id;
    return jsonb_build_object('cafe_id', v.cafe_id, 'role', 'owner');
  end if;
  insert into public.employees (cafe_id, name, job, phone, member_user_id)
  values (v.cafe_id, left(v_name, 60), left(coalesce(v.job, case v.role when 'manager' then 'مدير' when 'cashier' then 'كاشير' when 'kitchen' then 'مطبخ' when 'waiter' then 'كرسون' when 'charcoal' then 'أراكيل' else 'عامل صالة' end), 40), v_phone, p_user)
  returning id into v_emp;
  if v.role in ('manager', 'cashier', 'kitchen') then
    insert into public.cafe_members (cafe_id, user_id, role, name) values (v.cafe_id, p_user, v.role::public.cafe_role, left(v_name, 40));
  else
    insert into public.hall_staff (user_id, cafe_id, employee_id, name, kind) values (p_user, v.cafe_id, v_emp, left(v_name, 60), v.role);
  end if;
  insert into public.team_access (cafe_id, user_id, job, tools, modules, schedule, enforce_hours)
  values (v.cafe_id, p_user, v.job, v.tools, case when v.tools is not null then private.team_modules(v.tools) end, v.schedule, v.enforce_hours)
  on conflict (cafe_id, user_id) do update set job = excluded.job, tools = excluded.tools, modules = excluded.modules,
    schedule = excluded.schedule, enforce_hours = excluded.enforce_hours, suspended_at = null, updated_at = now();
  update public.team_invites set used_at = now(), used_by = p_user where id = v.id;
  return jsonb_build_object('cafe_id', v.cafe_id, 'role', v.role);
end $function$;

-- ---------- للجسر في قاعدة المشروع (بجلسة الموظف نفسه) ----------
/** من أنا في هذا المشروع: الدور والاسم وهل يحق له الدخول الآن */
create or replace function public.team_external_me(p_project text)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_cafe uuid; v_role text; v_name text; v_on boolean; v_susp boolean;
begin
  if auth.uid() is null then raise exception 'سجّل الدخول أولاً'; end if;
  select cafe_id into v_cafe from public.team_projects where project = p_project;
  if v_cafe is null then raise exception 'المشروع غير موجود'; end if;
  select role::text, name into v_role, v_name from public.cafe_members where cafe_id = v_cafe and user_id = auth.uid();
  if v_role is null then select kind, name into v_role, v_name from public.hall_staff where cafe_id = v_cafe and user_id = auth.uid() and active; end if;
  if v_role is null then raise exception 'لست من فريق هذا المشروع'; end if;
  v_susp := exists (select 1 from public.team_access where cafe_id = v_cafe and user_id = auth.uid() and suspended_at is not null);
  v_on := v_role = 'owner' or private.team_on_duty(v_cafe, auth.uid());
  return jsonb_build_object('user_id', auth.uid(), 'cafe_id', v_cafe, 'role', v_role, 'name', private.team_name(v_cafe, auth.uid()),
    'phone', (select phone from public.team_people where user_id = auth.uid()), 'on_duty', v_on, 'suspended', v_susp);
end $$;

/** حالة موظف (لمزامنة الإيقاف والإزالة إلى قاعدة المشروع) — لمالك المشروع أو مديره */
create or replace function public.team_external_check(p_project text, p_user uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_cafe uuid; v_role text;
begin
  select cafe_id into v_cafe from public.team_projects where project = p_project;
  if v_cafe is null then raise exception 'المشروع غير موجود'; end if;
  perform private.team_admin(v_cafe);
  select role::text into v_role from public.cafe_members where cafe_id = v_cafe and user_id = p_user;
  if v_role is null then select kind into v_role from public.hall_staff where cafe_id = v_cafe and user_id = p_user and active; end if;
  return jsonb_build_object('user_id', p_user, 'role', v_role, 'name', private.team_name(v_cafe, p_user),
    'suspended', exists (select 1 from public.team_access where cafe_id = v_cafe and user_id = p_user and suspended_at is not null));
end $$;

-- ---------- إدارة PrimeView: تسجيل مشروع خاص ودعوة مالكه ----------
create or replace function public.pv_projects()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  perform public.pv_assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('cafe_id', c.id, 'name', c.name, 'project', p.project, 'app_url', p.app_url, 'bridge_url', p.bridge_url,
      'brand_color', c.brand_color, 'logo_url', c.logo_url,
      'owners', (select coalesce(jsonb_agg(private.team_name(c.id, m.user_id)), '[]'::jsonb) from public.cafe_members m where m.cafe_id = c.id and m.role = 'owner'),
      'staff', (select count(*) from public.cafe_members m where m.cafe_id = c.id) + (select count(*) from public.hall_staff h where h.cafe_id = c.id and h.active),
      'created_at', p.created_at) order by p.created_at)
    from public.team_projects p join public.cafes c on c.id = p.cafe_id), '[]'::jsonb);
end $$;

create or replace function public.pv_project_save(p_name text, p_project text, p_app_url text, p_bridge_url text, p_color text default '#0e9f6e', p_kind text default 'cafe')
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_cafe uuid;
begin
  perform public.pv_assert_admin();
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 60 then raise exception 'اكتب اسم المشروع'; end if;
  if coalesce(p_color, '') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'اللون غير صالح'; end if;
  select cafe_id into v_cafe from public.team_projects where project = p_project;
  if v_cafe is null then
    insert into public.cafes (slug, name, brand_color, kind) values ('team-' || p_project, btrim(p_name), p_color, coalesce(p_kind, 'cafe')) returning id into v_cafe;
    insert into public.team_projects (cafe_id, project, app_url, bridge_url) values (v_cafe, p_project, p_app_url, p_bridge_url);
  else
    update public.cafes set name = btrim(p_name), brand_color = p_color where id = v_cafe;
    update public.team_projects set app_url = p_app_url, bridge_url = p_bridge_url where cafe_id = v_cafe;
  end if;
  return jsonb_build_object('cafe_id', v_cafe);
end $$;

/** رمز دعوة لمالك المشروع (لمرة واحدة، 48 ساعة): يدخل به من تطبيق الفريق ثم يدعو موظفيه بنفسه */
create or replace function public.pv_project_owner_invite(p_cafe uuid, p_name text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_code text := private.team_new_code(); v_id bigint; v_exp timestamptz := now() + interval '48 hours';
begin
  perform public.pv_assert_admin();
  if not exists (select 1 from public.team_projects where cafe_id = p_cafe) then raise exception 'المشروع غير موجود'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 40 then raise exception 'اكتب اسم المالك'; end if;
  insert into public.team_invites (cafe_id, code_hash, name, role, job, as_owner, expires_at, created_by)
  values (p_cafe, private.team_code_hash(v_code), btrim(p_name), 'manager', 'المالك', true, v_exp, auth.uid()) returning id into v_id;
  return jsonb_build_object('id', v_id, 'code', v_code, 'expires_at', v_exp);
end $$;

-- قائمة عملاء برايم كاش في لوحة الإدارة: بلا المشاريع الخاصة
create or replace function public.pv_list_cafes()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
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
    from public.cafes c left join public.subscriptions s on s.cafe_id = c.id
   where not exists (select 1 from public.team_projects p where p.cafe_id = c.id));
end;
$function$;

revoke all on function public.team_external_me(text), public.team_external_check(text, uuid), public.pv_projects(),
  public.pv_project_save(text, text, text, text, text, text), public.pv_project_owner_invite(uuid, text) from public, anon;
grant execute on function public.team_external_me(text), public.team_external_check(text, uuid), public.pv_projects(),
  public.pv_project_save(text, text, text, text, text, text), public.pv_project_owner_invite(uuid, text) to authenticated;
revoke all on function private.team_external(uuid) from public, anon, authenticated;
