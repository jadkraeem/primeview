-- pv_0085: توسيع أدوار العمال في «برايم تيم» وتحديد مهام كل عامل.
-- أدوار جديدة للعمال (hall_staff.kind): captain = كابتن الصالة (كل النداءات)، dish = مجلى، worker = عامل (الدوام والإشعارات فقط).
-- مع waiter (كرسون) و charcoal (مسؤول الأراكيل) و hall (كرسون وأراكيل).
-- «النداءات التي تصله» تُحدَّد لكل عامل (team_access.calls)، والفارغ (null) يعني الافتراضي حسب دوره.
-- الشروط تُوسَّع فقط (لا حذف لأي بيانات).

alter table public.hall_staff drop constraint if exists hall_staff_kind_check;
alter table public.hall_staff add constraint hall_staff_kind_check check (kind in ('waiter', 'charcoal', 'hall', 'captain', 'dish', 'worker'));
alter table public.team_invites drop constraint if exists team_invites_role_check;
alter table public.team_invites add constraint team_invites_role_check
  check (role in ('manager', 'cashier', 'kitchen', 'waiter', 'charcoal', 'hall', 'captain', 'dish', 'worker'));
alter table public.team_access add column if not exists calls text[];
alter table public.team_invites add column if not exists calls text[];

/** النداءات الافتراضية لكل دور */
create or replace function private.call_kinds(p_who text) returns text[]
language sql immutable set search_path to '' as $$
  select case p_who when 'waiter' then array['waiter', 'bill'] when 'charcoal' then array['charcoal']
                    when 'dish' then '{}'::text[] when 'worker' then '{}'::text[]
                    else array['waiter', 'charcoal', 'bill'] end
$$;

/** تنظيف قائمة النداءات: الأنواع المعروفة فقط، وnull = الافتراضي */
create or replace function private.team_clean_calls(p_calls text[]) returns text[]
language sql immutable set search_path to '' as $$
  select case when p_calls is null then null
    else coalesce((select array_agg(distinct c order by c) from unnest(p_calls) c where c in ('waiter', 'bill', 'charcoal')), '{}') end
$$;

/** النداءات التي تصل عاملاً بعينه: ما حددته الإدارة، وإلا الافتراضي حسب دوره */
create or replace function private.hall_calls(p_cafe uuid, p_user uuid, p_kind text) returns text[]
language sql stable security definer set search_path to '' as $$
  select coalesce((select a.calls from public.team_access a where a.cafe_id = p_cafe and a.user_id = p_user), private.call_kinds(p_kind));
$$;

create or replace function public.calls_list(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_who text := private.calls_assert(p_cafe);
  v_kinds text[] := case when v_who = 'staff' then private.call_kinds('staff') else private.hall_calls(p_cafe, auth.uid(), v_who) end;
begin
  return jsonb_build_object('who', v_who, 'settings', private.call_cfg(p_cafe), 'now', now(),
    'calls', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'table', c.table_no, 'table_label', private.table_name(c.cafe_id, c.table_no), 'kind', c.kind, 'at', c.created_at,
                 'done_at', c.done_at, 'by', c.done_by_name) order by c.done_at is not null, c.created_at)
      from public.table_calls c
     where c.cafe_id = p_cafe and c.kind = any (v_kinds)
       and ((c.done_at is null and c.created_at > now() - interval '3 hours') or c.done_at > now() - interval '10 minutes')), '[]'::jsonb));
end;
$function$;

create or replace function public.call_done(p_cafe uuid, p_id bigint)
returns void language plpgsql security definer set search_path to '' as $function$
declare v_who text := private.calls_assert(p_cafe); v_c public.table_calls;
begin
  select * into v_c from public.table_calls where id = p_id and cafe_id = p_cafe for update;
  if v_c.id is null then raise exception 'النداء غير موجود'; end if;
  if not v_c.kind = any (case when v_who = 'staff' then private.call_kinds('staff') else private.hall_calls(p_cafe, auth.uid(), v_who) end) then
    raise exception 'هذا النداء ليس من مهامك';
  end if;
  if v_c.done_at is not null then return; end if;
  update public.table_calls set done_at = now(), done_by = auth.uid(),
    done_by_name = coalesce(nullif(private.my_name(p_cafe), ''), (select name from public.hall_staff where user_id = auth.uid()), '')
   where id = v_c.id;
  begin
    perform realtime.send('{}'::jsonb, 'call', 'orders:' || p_cafe::text, false);
  exception when others then null;
  end;
end;
$function$;

create or replace function private.push_build(p_kind text, p_id text)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_o public.orders; v_c public.table_calls; v_r public.approval_requests; v_name text; v_n bigint; v_users uuid[];
begin
  if p_kind = 'order' then
    select * into v_o from public.orders where id = p_id::bigint;
    if v_o.id is null or v_o.status <> 'new' then return null; end if;
    select name into v_name from public.cafes where id = v_o.cafe_id;
    select coalesce(sum(qty), 0) into v_n from public.order_lines where order_id = v_o.id;
    select array_agg(user_id) into v_users from public.cafe_members where cafe_id = v_o.cafe_id;
    return jsonb_build_object('title', 'طلب جديد: ' || private.push_place(v_o.cafe_id, v_o.kind, v_o.table_no),
      'body', v_name || ' · #' || v_o.no || ' · ' || case v_n when 1 then 'صنف واحد' when 2 then 'صنفان' else v_n || case when v_n <= 10 then ' أصناف' else ' صنفاً' end end || ' · ' || private.fmt_money(v_o.total),
      'path', 'orders', 'cafe', v_o.cafe_id, 'tag', 'order-' || v_o.id, 'ttl', 1800, 'users', to_jsonb(v_users));
  elsif p_kind = 'call' then
    select * into v_c from public.table_calls where id = p_id::bigint;
    if v_c.id is null or v_c.done_at is not null then return null; end if;
    select name into v_name from public.cafes where id = v_c.cafe_id;
    select array_agg(u) into v_users from (
      select user_id u from public.cafe_members where cafe_id = v_c.cafe_id and role <> 'kitchen'
      union select h.user_id from public.hall_staff h left join public.employees e on e.id = h.employee_id
       where h.cafe_id = v_c.cafe_id and h.active and v_c.kind = any (private.hall_calls(h.cafe_id, h.user_id, h.kind))
         and (h.employee_id is null or (e.active and e.deleted_at is null))) x;
    return jsonb_build_object('title', private.push_place(v_c.cafe_id, 'table', v_c.table_no) || ': ' || case v_c.kind when 'bill' then 'طلب الحساب' when 'charcoal' then 'تغيير الفحم' else 'نداء الكرسون' end,
      'body', v_name, 'path', 'orders', 'cafe', v_c.cafe_id, 'tag', 'call-' || v_c.id, 'ttl', 300, 'users', to_jsonb(v_users));
  elsif p_kind = 'approval' then
    select * into v_r from public.approval_requests where id = p_id::bigint;
    if v_r.id is null or v_r.status not in ('pending', 'approved', 'rejected') then return null; end if;
    select name into v_name from public.cafes where id = v_r.cafe_id;
    if v_r.status = 'pending' then
      select array_agg(user_id) into v_users from public.cafe_members where cafe_id = v_r.cafe_id and role in ('owner', 'manager') and user_id <> v_r.requested_by;
      return jsonb_build_object('title', 'موافقة مطلوبة: ' || v_r.subject, 'body', left(v_name || ' · ' || v_r.requested_by_name || ': ' || v_r.summary || ' · السبب: ' || v_r.reason, 300),
        'path', 'approvals', 'cafe', v_r.cafe_id, 'tag', 'approval-' || v_r.id, 'ttl', 14400, 'users', to_jsonb(v_users));
    end if;
    return jsonb_build_object('title', case v_r.status when 'approved' then 'تمت الموافقة: ' else 'رُفض طلبك: ' end || v_r.subject, 'body', left(v_r.summary || coalesce(' · ' || nullif(v_r.decide_note, ''), ''), 300),
      'path', 'approvals', 'cafe', v_r.cafe_id, 'tag', 'approval-' || v_r.id, 'ttl', 3600, 'users', jsonb_build_array(v_r.requested_by));
  elsif p_kind = 'lead' then
    return private.push_lead(p_id::bigint);
  end if;
  return null;
end;
$function$;

create or replace function public.team_invite_create(p_cafe uuid, p_name text, p_role text, p_job text, p_tools text[], p_schedule jsonb, p_enforce boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.cafe_role := private.team_admin(p_cafe); v_code text; v_inv public.team_invites;
begin
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسم الموظف'; end if;
  if p_role not in ('manager', 'cashier', 'kitchen', 'waiter', 'charcoal', 'hall', 'captain', 'dish', 'worker') then raise exception 'اختر الدور'; end if;
  if p_role = 'manager' and v_me <> 'owner' then raise exception 'إضافة مدير للمالك فقط'; end if;
  if not private.team_schedule_ok(p_schedule) then raise exception 'جدول الدوام غير صالح'; end if;
  if coalesce(p_enforce, false) and coalesce(p_schedule, '{}'::jsonb) = '{}'::jsonb then raise exception 'حدد أيام الدوام وأوقاته قبل تفعيل القفل خارج الدوام'; end if;
  if (select count(*) from public.team_invites where cafe_id = p_cafe and used_at is null and revoked_at is null and expires_at > now()) >= 20 then
    raise exception 'لديك 20 دعوة لم تُستعمل بعد. ألغِ بعضها أولاً';
  end if;
  v_code := private.team_new_code();
  insert into public.team_invites (cafe_id, code_hash, name, role, job, tools, schedule, enforce_hours, created_by)
  values (p_cafe, private.team_code_hash(v_code), btrim(p_name), p_role, nullif(btrim(coalesce(p_job, '')), ''),
          private.team_clean_tools(p_role, p_tools), coalesce(p_schedule, '{}'::jsonb), coalesce(p_enforce, false), auth.uid())
  returning * into v_inv;
  return jsonb_build_object('id', v_inv.id, 'code', v_code, 'expires_at', v_inv.expires_at);
end $$;

/** نداءات العامل في دعوته (بعد إنشائها) */
create or replace function public.team_invite_calls(p_cafe uuid, p_id bigint, p_calls text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.team_admin(p_cafe);
  update public.team_invites set calls = private.team_clean_calls(p_calls)
   where id = p_id and cafe_id = p_cafe and used_at is null and role not in ('manager', 'cashier', 'kitchen');
end $$;

/** نداءات عامل حالي (null = الافتراضي حسب دوره) */
create or replace function public.team_calls_set(p_cafe uuid, p_user uuid, p_calls text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.team_admin(p_cafe);
  if not exists (select 1 from public.hall_staff where cafe_id = p_cafe and user_id = p_user and active) then raise exception 'النداءات للعمال فقط'; end if;
  insert into public.team_access (cafe_id, user_id, calls) values (p_cafe, p_user, private.team_clean_calls(p_calls))
  on conflict (cafe_id, user_id) do update set calls = excluded.calls, updated_at = now();
end $$;

create or replace function public.team_save(p_cafe uuid, p_user uuid, p_role text, p_job text, p_tools text[], p_schedule jsonb, p_enforce boolean)
returns void language plpgsql security definer set search_path to '' as $function$
declare v_me public.cafe_role := private.team_admin(p_cafe); v_cur text; v_tools text[];
begin
  select role::text into v_cur from public.cafe_members where cafe_id = p_cafe and user_id = p_user;
  if v_cur is null then select kind into v_cur from public.hall_staff where cafe_id = p_cafe and user_id = p_user and active; end if;
  if v_cur is null then raise exception 'الموظف غير موجود'; end if;
  if v_cur = 'owner' or p_user = auth.uid() then raise exception 'لا يمكن تعديل هذا الحساب من هنا'; end if;
  if v_me <> 'owner' and (v_cur = 'manager' or p_role = 'manager') then raise exception 'تعديل المديرين للمالك فقط'; end if;
  if not private.team_schedule_ok(p_schedule) then raise exception 'جدول الدوام غير صالح'; end if;
  if coalesce(p_enforce, false) and coalesce(p_schedule, '{}'::jsonb) = '{}'::jsonb then raise exception 'حدد أيام الدوام وأوقاته قبل تفعيل القفل خارج الدوام'; end if;
  if v_cur in ('manager', 'cashier', 'kitchen') then
    if p_role not in ('manager', 'cashier', 'kitchen') then raise exception 'لا يمكن تحويل هذا الحساب إلى عامل. أرسل له دعوة جديدة'; end if;
    update public.cafe_members set role = p_role::public.cafe_role where cafe_id = p_cafe and user_id = p_user;
  else
    if p_role not in ('waiter', 'charcoal', 'hall', 'captain', 'dish', 'worker') then raise exception 'لا يمكن تحويل العامل إلى هذا الدور. أرسل له دعوة جديدة'; end if;
    update public.hall_staff set kind = p_role where cafe_id = p_cafe and user_id = p_user;
  end if;
  v_tools := private.team_clean_tools(p_role, p_tools);
  insert into public.team_access (cafe_id, user_id, job, tools, modules, schedule, enforce_hours)
  values (p_cafe, p_user, nullif(btrim(coalesce(p_job, '')), ''), v_tools, case when v_tools is not null then private.team_modules(v_tools) end, coalesce(p_schedule, '{}'::jsonb), coalesce(p_enforce, false))
  on conflict (cafe_id, user_id) do update set job = excluded.job, tools = excluded.tools, modules = excluded.modules,
    schedule = excluded.schedule, enforce_hours = excluded.enforce_hours, updated_at = now();
  perform private.audit(p_cafe, 'team_save', private.team_name(p_cafe, p_user), jsonb_build_object('role', p_role, 'tools', v_tools, 'enforce', p_enforce)::text);
end $function$;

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
  if v.role not in ('manager', 'cashier', 'kitchen') and not v.as_owner and exists (select 1 from public.hall_staff where user_id = p_user) then
    raise exception 'حسابك مسجّل كعامل في مشروع آخر. استعمل رقماً أو بريداً آخر لهذا المشروع';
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
  values (v.cafe_id, left(v_name, 60), left(coalesce(v.job, case v.role when 'manager' then 'مدير' when 'cashier' then 'كاشير' when 'kitchen' then 'مطبخ'
    when 'waiter' then 'كرسون' when 'charcoal' then 'مسؤول الأراكيل' when 'captain' then 'كابتن الصالة' when 'dish' then 'مجلى' when 'worker' then 'عامل' else 'كرسون وأراكيل' end), 40), v_phone, p_user)
  returning id into v_emp;
  if v.role in ('manager', 'cashier', 'kitchen') then
    insert into public.cafe_members (cafe_id, user_id, role, name) values (v.cafe_id, p_user, v.role::public.cafe_role, left(v_name, 40));
  else
    insert into public.hall_staff (user_id, cafe_id, employee_id, name, kind) values (p_user, v.cafe_id, v_emp, left(v_name, 60), v.role);
  end if;
  insert into public.team_access (cafe_id, user_id, job, tools, modules, schedule, enforce_hours, calls)
  values (v.cafe_id, p_user, v.job, v.tools, case when v.tools is not null then private.team_modules(v.tools) end, v.schedule, v.enforce_hours, v.calls)
  on conflict (cafe_id, user_id) do update set job = excluded.job, tools = excluded.tools, modules = excluded.modules,
    schedule = excluded.schedule, enforce_hours = excluded.enforce_hours, calls = excluded.calls, suspended_at = null, updated_at = now();
  update public.team_invites set used_at = now(), used_by = p_user where id = v.id;
  return jsonb_build_object('cafe_id', v.cafe_id, 'role', v.role);
end $function$;

-- شاشة العامل: نداءاته الفعلية (الفارغة ← شاشة الدوام والإشعارات فقط)
create or replace function public.hall_me()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color,
    'member_name', h.name, 'kind', h.kind, 'role', 'hall', 'duty', private.team_duty(c.id, h.user_id), 'external', private.team_external(c.id),
    'calls', case when private.orders_on(c.id) then to_jsonb(private.hall_calls(c.id, h.user_id, h.kind)) else '[]'::jsonb end)
  from public.hall_staff h join public.cafes c on c.id = h.cafe_id left join public.employees e on e.id = h.employee_id
  where h.user_id = auth.uid() and h.active and (h.employee_id is null or (e.active and e.deleted_at is null));
$function$;

-- قائمة الفريق: نداءات كل عامل (null = الافتراضي)
create or replace function public.team_list(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_me public.cafe_role := private.team_admin(p_cafe);
begin
  return jsonb_build_object(
    'people', coalesce((select jsonb_agg(x order by x ->> 'name') from (
      select jsonb_build_object('user_id', u.user_id, 'name', coalesce(p.name, u.name), 'role', u.role,
        'phone', p.phone, 'email', coalesce(p.email, case when au.email not like '%@pin.primeview.app' then au.email end),
        'job', a.job, 'tools', a.tools, 'calls', a.calls, 'schedule', coalesce(a.schedule, '{}'::jsonb), 'enforce', coalesce(a.enforce_hours, false),
        'override_until', case when a.override_until > now() then a.override_until end, 'suspended', a.suspended_at is not null,
        'on_duty', private.team_on_duty(p_cafe, u.user_id),
        'clocked_in', (select t.in_at from public.team_attendance t where t.cafe_id = p_cafe and t.user_id = u.user_id and t.out_at is null),
        'last_seen', au.last_sign_in_at, 'since', u.since,
        'devices', (select count(*) from public.push_devices d where d.user_id = u.user_id and d.off_at is null),
        'push_seen', (select max(d.seen_at) from public.push_devices d where d.user_id = u.user_id and d.off_at is null),
        'team', p.user_id is not null,
        'mine', u.user_id = auth.uid(),
        'can_edit', u.user_id <> auth.uid() and u.role <> 'owner' and (v_me = 'owner' or u.role <> 'manager')) x
      from (select m.user_id, m.name, m.role::text role, m.created_at since from public.cafe_members m where m.cafe_id = p_cafe
            union all
            select h.user_id, h.name, h.kind, h.created_at from public.hall_staff h left join public.employees e on e.id = h.employee_id
             where h.cafe_id = p_cafe and h.active and (h.employee_id is null or (e.active and e.deleted_at is null))) u
      left join public.team_people p on p.user_id = u.user_id
      left join public.team_access a on a.cafe_id = p_cafe and a.user_id = u.user_id
      left join auth.users au on au.id = u.user_id) q), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'role', i.role, 'job', i.job, 'expires_at', i.expires_at) order by i.created_at desc)
      from public.team_invites i where i.cafe_id = p_cafe and i.used_at is null and i.revoked_at is null and i.expires_at > now()), '[]'::jsonb));
end $function$;

revoke all on function private.team_clean_calls(text[]), private.hall_calls(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.team_invite_calls(uuid, bigint, text[]), public.team_calls_set(uuid, uuid, text[]) from public, anon;
grant execute on function public.team_invite_calls(uuid, bigint, text[]), public.team_calls_set(uuid, uuid, text[]) to authenticated;
