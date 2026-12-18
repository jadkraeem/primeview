-- pv_0099: الصلاحيات لكل حسابات الفريق (المدير والكاشير والمطبخ)، مع إطفاء الأقسام المفتوحة لهم تلقائياً
-- الأقسام المفعّلة = team_access.tools (null = كل أقسام الدور)، ومنها تُحسب الوحدات المسموحة (team_module_ok في الخادم).
-- (طُبِّقت عبر MCP)

-- صلاحيات إضافية لأي حساب في الفريق عدا المالك
create or replace function private.member_perm_list(p_cafe uuid, p_user uuid)
returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce((select mp.perms from private.member_perms mp
    join public.cafe_members m on m.cafe_id = mp.cafe_id and m.user_id = mp.user_id and m.role <> 'owner'
    where mp.cafe_id = p_cafe and mp.user_id = p_user), '{}');
$$;

-- المطبخ أيضاً يأخذ ما مُنح له بعينه
create or replace function private.perm_ok(p_cafe uuid, p_role cafe_role, p_perm text)
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(p_role in ('owner', 'manager'), false)
      or (p_role = 'cashier' and exists (select 1 from private.cashier_perms c where c.cafe_id = p_cafe and p_perm = any(c.perms)))
      or (p_role in ('cashier', 'kitchen') and p_perm = any(private.member_perm_list(p_cafe, auth.uid())));
$$;

create or replace function public.perms_get(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'الصلاحيات لصاحب الحساب فقط'; end if;
  return jsonb_build_object('perms', to_jsonb(private.cashier_perm_list(p_cafe)),
    'cashiers', (select count(*) from public.cafe_members where cafe_id = p_cafe and role = 'cashier'),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.user_id, 'role', m.role,
        'name', coalesce(nullif(m.name, ''), case m.role when 'manager' then 'مدير' when 'kitchen' then 'مطبخ' else 'كاشير' end),
        'perms', to_jsonb(private.member_perm_list(p_cafe, m.user_id)),
        'tools', to_jsonb(a.tools)) order by m.role, m.name)
      from public.cafe_members m
      left join public.team_access a on a.cafe_id = m.cafe_id and a.user_id = m.user_id
      where m.cafe_id = p_cafe and m.role <> 'owner'), '[]'::jsonb));
end $$;

-- حفظ صلاحيات حساب واحد: الإضافية (p_perms) والأقسام المفعّلة (p_tools، null = كل أقسام دوره)
create or replace function public.perms_member_set(p_cafe uuid, p_user uuid, p_perms text[], p_tools text[])
returns void language plpgsql security definer set search_path to '' as $$
declare v_name text; v_role public.cafe_role; v_old text[]; v_new text[]; v_old_tools text[];
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'الصلاحيات لصاحب الحساب فقط'; end if;
  select coalesce(nullif(name, ''), 'موظف'), role into v_name, v_role from public.cafe_members where cafe_id = p_cafe and user_id = p_user;
  if not found or v_role = 'owner' then raise exception 'هذا الحساب ليس من فريق هذا المحل'; end if;
  if p_perms is null or cardinality(p_perms) > 20 then raise exception 'قائمة الصلاحيات غير صالحة'; end if;
  if exists (select 1 from unnest(p_perms) k where k <> 'price' and not (k = any(private.perm_keys()))) then raise exception 'صلاحية غير معروفة'; end if;
  if p_tools is not null and (cardinality(p_tools) > 60 or exists (select 1 from unnest(p_tools) t where t !~ '^[a-z-]{2,30}$')) then raise exception 'قائمة الأقسام غير صالحة'; end if;

  v_old := private.member_perm_list(p_cafe, p_user);
  v_new := array(select distinct k from unnest(p_perms) k order by 1);
  if cardinality(v_new) = 0 then
    delete from private.member_perms where cafe_id = p_cafe and user_id = p_user;
  else
    insert into private.member_perms (cafe_id, user_id, perms, updated_at, updated_by) values (p_cafe, p_user, v_new, now(), auth.uid())
    on conflict (cafe_id, user_id) do update set perms = excluded.perms, updated_at = now(), updated_by = auth.uid();
  end if;

  select tools into v_old_tools from public.team_access where cafe_id = p_cafe and user_id = p_user;
  insert into public.team_access (cafe_id, user_id, tools, modules, updated_at)
  values (p_cafe, p_user, p_tools, case when p_tools is not null then private.team_modules(p_tools) end, now())
  on conflict (cafe_id, user_id) do update set tools = excluded.tools, modules = excluded.modules, updated_at = now();

  if array(select unnest(v_old) order by 1) is distinct from v_new
     or array(select unnest(v_old_tools) order by 1) is distinct from array(select unnest(p_tools) order by 1) then
    perform private.audit(p_cafe, 'إعدادات', 'صلاحيات ' || v_name,
      'إضافية: ' || coalesce(nullif(array_to_string(v_new, '، '), ''), 'لا شيء')
      || ' · الأقسام: ' || case when p_tools is null then 'كل أقسام الدور' else coalesce(nullif(array_to_string(p_tools, '، '), ''), 'لا شيء') end);
  end if;
end $$;
revoke all on function public.perms_member_set(uuid, uuid, text[], text[]) from public, anon;
grant execute on function public.perms_member_set(uuid, uuid, text[], text[]) to authenticated;

-- الجلسة: صلاحيات المطبخ الإضافية أيضاً
do $do$
declare v text := pg_get_functiondef('public.my_cafes()'::regprocedure);
  o text := $o$'perms', case when m.role = 'cashier' then to_jsonb(private.my_perm_list(c.id)) end$o$;
  n text := $n$'perms', case when m.role = 'cashier' then to_jsonb(private.my_perm_list(c.id)) when m.role = 'kitchen' then to_jsonb(private.member_perm_list(c.id, m.user_id)) end$n$;
begin
  if position(o in v) = 0 then raise exception 'my_cafes changed'; end if;
  execute replace(v, o, n);
end $do$;

-- pv_0099b / pv_0099c (طُبِّقتا بعد الفحص):
-- • المطبخ ممنوع في الخادم من التقارير والصندوق (acc_assert)، فلا يأخذ صلاحيات إضافية؛ يُطفأ له القسم فقط.
--   perm_ok عاد للكاشير وحده (صلاحيات الكل + صلاحياته).
-- • المدير يملك كل الصلاحيات عدا سعر الدولار: يمكن منحه fx بعينه (fx_assert)، و my_cafes يعيد صلاحياته الإضافية.
-- • perms_member_set: يرفض أي صلاحية للمطبخ، ويقبل للمدير fx فقط.
