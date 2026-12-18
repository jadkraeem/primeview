-- pv_0098: صلاحيات إضافية لكاشير بعينه فوق صلاحيات كل الكاشيرية + مفتاح سعر الدولار (fx)
-- (طُبِّقت عبر MCP)

create table if not exists private.member_perms (
  cafe_id uuid not null references public.cafes(id) on delete cascade,
  user_id uuid not null,
  perms text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (cafe_id, user_id)
);
alter table private.member_perms enable row level security;
revoke all on private.member_perms from anon, authenticated;

-- مفتاح جديد: سعر الصرف والدولار
create or replace function private.perm_keys()
returns text[] language sql immutable set search_path to '' as $$
  select array['menu','orders','expenses','reports','inventory','suppliers','credit','loyalty','tables','schedule','wifi','print','audit','fx']::text[];
$$;

-- صلاحيات كاشير بعينه (الإضافية فقط)
create or replace function private.member_perm_list(p_cafe uuid, p_user uuid)
returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce((select mp.perms from private.member_perms mp
    join public.cafe_members m on m.cafe_id = mp.cafe_id and m.user_id = mp.user_id and m.role = 'cashier'
    where mp.cafe_id = p_cafe and mp.user_id = p_user), '{}');
$$;

-- ما يملكه الكاشير الحالي: صلاحيات الكل + صلاحياته
create or replace function private.my_perm_list(p_cafe uuid)
returns text[] language sql stable security definer set search_path to '' as $$
  select array(select distinct k from unnest(private.cashier_perm_list(p_cafe) || private.member_perm_list(p_cafe, auth.uid())) k order by 1);
$$;

create or replace function private.perm_ok(p_cafe uuid, p_role cafe_role, p_perm text)
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(p_role in ('owner', 'manager'), false)
      or (p_role = 'cashier' and (
        exists (select 1 from private.cashier_perms c where c.cafe_id = p_cafe and p_perm = any(c.perms))
        or p_perm = any(private.member_perm_list(p_cafe, auth.uid()))));
$$;

create or replace function private.can_price(p_cafe uuid, p_role cafe_role)
returns boolean language sql stable security definer set search_path to '' as $$
  select p_role in ('owner', 'manager')
      or (p_role = 'cashier' and ((private.order_cfg(p_cafe)).cashier_price
                                   or 'price' = any(private.member_perm_list(p_cafe, auth.uid()))));
$$;

-- سعر الدولار: المالك، أو كاشير مُنح صلاحية fx
create or replace function private.fx_assert(p_cafe uuid)
returns void language plpgsql stable security definer set search_path to '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
begin
  if v_role is distinct from 'owner' and not (v_role = 'cashier' and private.perm_ok(p_cafe, v_role, 'fx')) then
    raise exception 'سعر الدولار لصاحب الحساب أو لمن منحه الصلاحية';
  end if;
  if not private.has_module(p_cafe, 'menu') then raise exception 'أداة الأصناف غير مفعّلة أو الاشتراك منتهٍ (بياناتك محفوظة)'; end if;
end;
$$;

-- قائمة الكاشيرية مع صلاحياتهم
create or replace function public.perms_get(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'الصلاحيات لصاحب الحساب فقط'; end if;
  return jsonb_build_object('perms', to_jsonb(private.cashier_perm_list(p_cafe)),
    'cashiers', (select count(*) from public.cafe_members where cafe_id = p_cafe and role = 'cashier'),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.user_id, 'name', coalesce(nullif(m.name, ''), 'كاشير'),
        'perms', to_jsonb(private.member_perm_list(p_cafe, m.user_id))) order by m.name)
      from public.cafe_members m where m.cafe_id = p_cafe and m.role = 'cashier'), '[]'::jsonb));
end $$;

create or replace function public.perms_member_save(p_cafe uuid, p_user uuid, p_perms text[])
returns void language plpgsql security definer set search_path to '' as $$
declare v_old text[]; v_new text[]; v_name text;
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'الصلاحيات لصاحب الحساب فقط'; end if;
  select coalesce(nullif(name, ''), 'كاشير') into v_name from public.cafe_members where cafe_id = p_cafe and user_id = p_user and role = 'cashier';
  if not found then raise exception 'هذا الحساب ليس كاشيراً في هذا المحل'; end if;
  if p_perms is null or cardinality(p_perms) > 20 then raise exception 'قائمة الصلاحيات غير صالحة'; end if;
  if exists (select 1 from unnest(p_perms) k where k <> 'price' and not (k = any(private.perm_keys()))) then raise exception 'صلاحية غير معروفة'; end if;
  v_old := private.member_perm_list(p_cafe, p_user);
  v_new := array(select distinct k from unnest(p_perms) k order by 1);
  if cardinality(v_new) = 0 then
    delete from private.member_perms where cafe_id = p_cafe and user_id = p_user;
  else
    insert into private.member_perms (cafe_id, user_id, perms, updated_at, updated_by) values (p_cafe, p_user, v_new, now(), auth.uid())
    on conflict (cafe_id, user_id) do update set perms = excluded.perms, updated_at = now(), updated_by = auth.uid();
  end if;
  if array(select unnest(v_old) order by 1) is distinct from v_new then
    perform private.audit(p_cafe, 'إعدادات', 'صلاحيات ' || v_name, coalesce(nullif(array_to_string(v_new, '، '), ''), 'لا شيء'));
  end if;
end $$;
revoke all on function public.perms_member_save(uuid, uuid, text[]) from public, anon;
grant execute on function public.perms_member_save(uuid, uuid, text[]) to authenticated;

-- الجلسة: صلاحيات الكاشير تشمل صلاحياته الخاصة
do $do$
declare v text := pg_get_functiondef('public.my_cafes()'::regprocedure);
begin
  if position('private.cashier_perm_list(c.id)' in v) = 0 then raise exception 'my_cafes تغيّرت'; end if;
  execute replace(v, 'private.cashier_perm_list(c.id)', 'private.my_perm_list(c.id)');
end $do$;
