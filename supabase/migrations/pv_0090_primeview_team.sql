-- =========================================================
-- pv_0090: «برايم تيم» لفريق شركة برايم فيو نفسها + متابعة كل الفرق من لوحة الإدارة
-- 1) مكان عمل «برايم فيو» (نوع company) يظهر في تطبيق برايم تيم لموظفي الشركة
-- 2) مدير برايم فيو (pv_admins مع التحقق الثنائي aal2) يدير هذا الفريق كمالك، دون إضافة حسابه عضواً
-- 3) دالتا متابعة للقراءة فقط: ملخص كل الفرق، وأشخاص فريق معيّن
-- =========================================================

alter table public.cafes drop constraint cafes_kind_check;
alter table public.cafes add constraint cafes_kind_check
  check (kind = any (array['cafe', 'restaurant', 'shop', 'flowers', 'warehouse', 'school', 'company']));

insert into public.cafes (slug, name, kind, brand_color, logo_url)
values ('primeview-team', 'برايم فيو', 'company', '#2e1b63', 'https://jadkraeem.github.io/primeview/favicon.svg')
on conflict (slug) do nothing;

create or replace function private.pv_company_cafe()
returns uuid language sql stable security definer set search_path to '' as $$
  select id from public.cafes where slug = 'primeview-team'
$$;

-- إدارة الفريق: المالك والمدير كما كان، ومدير برايم فيو لفريق الشركة فقط
create or replace function private.team_admin(p_cafe uuid)
returns public.cafe_role language plpgsql stable security definer set search_path to '' as $function$
declare v public.cafe_role := private.member_role(p_cafe);
begin
  if v is null and p_cafe = private.pv_company_cafe() and private.pv_is_admin() then return 'owner'; end if;
  if v is null or v not in ('owner', 'manager') then raise exception 'إدارة الفريق للمالك والمدير فقط'; end if;
  return v;
end $function$;

-- ملخص كل الفرق (للمتابعة والدعم): عدد الفريق، في الدوام الآن، المتأخرون اليوم، الموقوفون، الدعوات القائمة
create or replace function public.pv_teams_overview()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus';
begin
  perform public.pv_assert_admin();
  return coalesce((select jsonb_agg(x order by (x->>'company')::boolean desc, (x->>'staff')::int desc, x->>'name') from (
    select jsonb_build_object(
      'id', c.id, 'name', c.name, 'kind', c.kind, 'brand_color', c.brand_color, 'logo_url', c.logo_url,
      'company', c.id = private.pv_company_cafe(),
      'project', (select p.project from public.team_projects p where p.cafe_id = c.id),
      'staff', s.n,
      'on_now', (select count(*) from public.team_attendance t where t.cafe_id = c.id and t.out_at is null),
      'late_today', (select count(*) from public.team_attendance t where t.cafe_id = c.id and t.in_at >= v_day and coalesce(t.late_min, 0) > 15),
      'suspended', (select count(*) from public.team_access a where a.cafe_id = c.id and a.suspended_at is not null),
      'invites', (select count(*) from public.team_invites i where i.cafe_id = c.id and i.used_at is null and i.revoked_at is null and i.expires_at > now())
    ) x
    from public.cafes c
    cross join lateral (
      select (select count(*) from public.cafe_members m where m.cafe_id = c.id and m.role <> 'owner')
           + (select count(*) from public.hall_staff h where h.cafe_id = c.id and h.active) as n) s
    where c.parent_id is null and (s.n > 0 or c.id = private.pv_company_cafe()
      or exists (select 1 from public.team_projects p where p.cafe_id = c.id))
  ) q), '[]'::jsonb);
end $function$;

-- أشخاص فريق معيّن (قراءة فقط، دون أرقام الهواتف): للمتابعة من لوحة الإدارة
create or replace function public.pv_team_people(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus';
begin
  perform public.pv_assert_admin();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('user_id', u.user_id, 'name', coalesce(tp.name, u.name), 'role', u.role, 'job', a.job,
      'suspended', a.suspended_at is not null,
      'clocked_in', (select t.in_at from public.team_attendance t where t.cafe_id = p_cafe and t.user_id = u.user_id and t.out_at is null),
      'late_today', (select max(t.late_min) from public.team_attendance t where t.cafe_id = p_cafe and t.user_id = u.user_id and t.in_at >= v_day),
      'has_schedule', coalesce(a.schedule, '{}'::jsonb) <> '{}'::jsonb,
      'devices', (select count(*) from public.push_devices d where d.user_id = u.user_id and d.off_at is null),
      'last_seen', au.last_sign_in_at) x
    from (select m.user_id, m.name, m.role::text role from public.cafe_members m where m.cafe_id = p_cafe
          union all
          select h.user_id, h.name, h.kind from public.hall_staff h where h.cafe_id = p_cafe and h.active) u
    left join public.team_people tp on tp.user_id = u.user_id
    left join public.team_access a on a.cafe_id = p_cafe and a.user_id = u.user_id
    left join auth.users au on au.id = u.user_id) q), '[]'::jsonb);
end $function$;

revoke all on function public.pv_teams_overview() from public, anon;
revoke all on function public.pv_team_people(uuid) from public, anon;
grant execute on function public.pv_teams_overview() to authenticated;
grant execute on function public.pv_team_people(uuid) to authenticated;
revoke all on function private.pv_company_cafe() from public, anon, authenticated;

-- قائمة العملاء لا تعرض مكان عمل الشركة نفسها
do $mig$
declare v_src text := pg_get_functiondef('public.pv_list_cafes()'::regprocedure);
        v_old text := 'where not exists (select 1 from public.team_projects p where p.cafe_id = c.id));';
begin
  if position(v_old in v_src) = 0 then raise exception 'pv_list_cafes تغيّرت: راجع الاستبدال'; end if;
  execute replace(v_src, v_old, 'where not exists (select 1 from public.team_projects p where p.cafe_id = c.id) and c.kind <> ''company'');');
end $mig$;
