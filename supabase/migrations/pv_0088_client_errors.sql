-- pv_0088: تنبيهات الأخطاء في لوحة الإدارة
-- كل تطبيق (برايم كاش، تطبيق الموظفين، منيو الزبائن، برايم تيم) يرسل أي خطأ يقع عند المستخدم.
-- الأخطاء المتشابهة تُجمع في سجل واحد (sig) مع عدد المرات والمحلات المتأثرة.
-- خطأ جديد، أو خطأ عاد بعد «تم الحل» = إشعار فوري للمدير (نوع 'error'، بحد 20 إشعاراً في الساعة).
-- لا يُحفظ أي رابط بمعاملاته (قد يحمل رمز بطاقة ولاء)، ولا بيانات المستخدم غير معرّف المحل.

create table if not exists public.pv_errors (
  sig text primary key,
  app text not null check (app in ('cash', 'staff', 'menu', 'team', 'admin')),
  message text not null check (char_length(message) <= 500),
  source text check (char_length(source) <= 300),
  stack text check (char_length(stack) <= 2000),
  page text check (char_length(page) <= 200),
  ua text check (char_length(ua) <= 200),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  hits integer not null default 1,
  cafes uuid[] not null default '{}',
  resolved_at timestamptz,
  notified_at timestamptz
);
alter table public.pv_errors enable row level security;
revoke all on public.pv_errors from public, anon, authenticated;
create index if not exists pv_errors_open on public.pv_errors (last_at desc) where resolved_at is null;

-- تسجيل خطأ (مفتوح للجميع: منيو الزبائن بلا تسجيل دخول)
create or replace function public.pv_log_error(p_app text, p_message text, p_source text default null,
  p_stack text default null, p_page text default null, p_cafe uuid default null)
returns void
language plpgsql security definer set search_path to ''
as $$
declare v_msg text; v_src text; v_sig text; v_cafe uuid; v_new boolean; v_reopen boolean; v_ua text;
begin
  if p_app is null or p_app not in ('cash', 'staff', 'menu', 'team', 'admin') then return; end if;
  v_msg := left(btrim(coalesce(p_message, '')), 500);
  if v_msg = '' then return; end if;
  -- بلا معاملات الرابط (?…) في المصدر والصفحة
  v_src := nullif(left(regexp_replace(coalesce(p_source, ''), '\?[^:\s)]*', '', 'g'), 300), '');
  v_sig := md5(p_app || '|' || regexp_replace(lower(v_msg), '[0-9]+', '#', 'g') || '|' || coalesce(regexp_replace(v_src, ':[0-9]+', '', 'g'), ''));
  if p_cafe is not null and exists (select 1 from public.cafes where id = p_cafe) then v_cafe := p_cafe; end if;
  begin v_ua := left(current_setting('request.headers', true)::json ->> 'user-agent', 200); exception when others then v_ua := null; end;

  select resolved_at is not null into v_reopen from public.pv_errors where sig = v_sig for update;
  v_new := not found;
  if v_new then
    -- حماية من الإغراق: 60 خطأ جديداً في الساعة، و1000 سجل كحد أقصى
    if (select count(*) from public.pv_errors where first_at > now() - interval '1 hour') >= 60
       or (select count(*) from public.pv_errors) >= 1000 then return; end if;
    insert into public.pv_errors (sig, app, message, source, stack, page, ua, cafes)
    values (v_sig, p_app, v_msg, v_src, nullif(left(coalesce(p_stack, ''), 2000), ''),
            nullif(left(split_part(coalesce(p_page, ''), '?', 1), 200), ''),
            v_ua, case when v_cafe is null then '{}' else array[v_cafe] end)
    on conflict (sig) do nothing;
  else
    update public.pv_errors set last_at = now(), hits = least(hits + 1, 1000000000), resolved_at = null,
      cafes = case when v_cafe is null or v_cafe = any (cafes) or cardinality(cafes) >= 50 then cafes else cafes || v_cafe end,
      ua = coalesce(v_ua, ua)
     where sig = v_sig;
  end if;

  if (v_new or v_reopen) and (select count(*) from public.pv_errors where notified_at > now() - interval '1 hour') < 20 then
    update public.pv_errors set notified_at = now() where sig = v_sig;
    perform private.push_fire('error', v_sig);
  end if;
end $$;
revoke all on function public.pv_log_error(text, text, text, text, text, uuid) from public;
grant execute on function public.pv_log_error(text, text, text, text, text, uuid) to anon, authenticated;

-- نص الإشعار
create or replace function private.push_error(p_sig text)
returns jsonb
language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object(
    'title', case when e.hits > 1 then 'عاد خطأ في ' else 'خطأ جديد في ' end
      || case e.app when 'cash' then 'برايم كاش' when 'staff' then 'تطبيق الموظفين' when 'menu' then 'منيو الزبائن' when 'team' then 'برايم تيم' else 'لوحة الإدارة' end,
    'body', left(concat_ws(' · ',
      (select string_agg(c.name, '، ') from (select name from public.cafes where id = any (e.cafes) limit 3) c),
      e.message), 300),
    'path', 'primecash/errors', 'tag', 'error-' || left(e.sig, 12), 'ttl', 86400,
    'users', (select to_jsonb(array_agg(user_id)) from public.pv_admins))
  from public.pv_errors e where e.sig = p_sig and e.resolved_at is null;
$$;

create or replace function private.push_message(p_kind text, p_id text)
returns jsonb
language sql stable security definer set search_path to ''
as $$
  select case p_kind
    when 'report' then private.push_report(split_part(p_id, ':', 1)::uuid, split_part(p_id, ':', 2)::date)
    when 'support' then private.push_support(p_id::uuid)
    when 'team' then private.push_team(p_id)
    when 'error' then private.push_error(p_id)
    else private.push_build(p_kind, p_id) end;
$$;

-- الإشعار للمدير فقط (تطبيق اللوحة)، مثل الطلبات وخدمة العملاء
create or replace function private.push_targets(p_kind text, p_users jsonb)
returns setof public.push_devices
language sql stable security definer set search_path to ''
as $$
  select d.* from public.push_devices d
   where d.off_at is null and p_kind = any (d.kinds) and d.app = case when p_kind in ('lead', 'support', 'error') then 'admin' else 'cash' end
     and d.user_id in (select x::uuid from jsonb_array_elements_text(case when jsonb_typeof(p_users) = 'array' then p_users else '[]'::jsonb end) x where x is not null)
     and (p_kind not in ('order', 'call') or not exists (
       select 1 from public.team_access a where a.user_id = d.user_id and (a.suspended_at is not null or not private.team_on_duty(a.cafe_id, a.user_id))
         and (a.cafe_id in (select m.cafe_id from public.cafe_members m where m.user_id = d.user_id) or a.cafe_id in (select h.cafe_id from public.hall_staff h where h.user_id = d.user_id))));
$$;

-- قائمة الأنواع المسموحة في push_on: نضيف 'error' بالطريقة المعتمدة (تعديل النص الحي مع التحقق)
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.push_on(text, text, text, text, text[])'::regprocedure);
  if position('''team'', ''error''' in v_def) > 0 then return; end if;
  v_new := replace(v_def, '''support'', ''team'']', '''support'', ''team'', ''error'']');
  if v_new = v_def then raise exception 'push_on: لم يُعثر على قائمة الأنواع'; end if;
  execute v_new;
end $$;

-- للمدير: القائمة، والعدد المفتوح، و«تم الحل»، وحذف المحلولة
create or replace function public.pv_errors_list(p_open boolean default true)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform public.pv_assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'sig', e.sig, 'app', e.app, 'message', e.message, 'source', e.source, 'stack', e.stack, 'page', e.page, 'ua', e.ua,
      'first_at', e.first_at, 'last_at', e.last_at, 'hits', e.hits, 'resolved_at', e.resolved_at,
      'cafes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug)), '[]'::jsonb) from public.cafes c where c.id = any (e.cafes)))
    order by e.last_at desc)
    from (select * from public.pv_errors where (resolved_at is null) = coalesce(p_open, true) order by last_at desc limit 300) e), '[]'::jsonb);
end $$;

create or replace function public.pv_errors_open_count()
returns integer
language plpgsql stable security definer set search_path to ''
as $$
begin
  if not private.pv_is_admin() then return 0; end if;
  return (select count(*) from public.pv_errors where resolved_at is null);
end $$;

create or replace function public.pv_error_resolve(p_sig text, p_on boolean default true)
returns void
language plpgsql security definer set search_path to ''
as $$
begin
  perform public.pv_assert_admin();
  update public.pv_errors set resolved_at = case when coalesce(p_on, true) then now() end where sig = p_sig;
end $$;

create or replace function public.pv_errors_clear()
returns integer
language plpgsql security definer set search_path to ''
as $$
declare n integer;
begin
  perform public.pv_assert_admin();
  delete from public.pv_errors where resolved_at is not null;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.pv_errors_list(boolean), public.pv_errors_open_count(), public.pv_error_resolve(text, boolean), public.pv_errors_clear() from public, anon;
grant execute on function public.pv_errors_list(boolean), public.pv_errors_open_count(), public.pv_error_resolve(text, boolean), public.pv_errors_clear() to authenticated;
revoke all on function private.push_error(text) from public, anon, authenticated;

-- pv_0088b (مطبّق منفصلاً): سحب صلاحيات جداول لا يستعملها التطبيق ظهرت في فحص الأمان
revoke truncate, references, trigger on public.drawer_moves, public.loyalty_wheel, public.support_chats from anon, authenticated;
