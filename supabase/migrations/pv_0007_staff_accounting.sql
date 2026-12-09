-- =========================================================
-- PrimeView — 0007: الموظفين والصندوق والتقارير (المرحلة ٤)
-- ١) الموظفين: المالك بيعمل «كود دعوة» لكل موظف (مدير/كاشير/مطبخ)، والموظف بيفعّله وبيعمل حسابه.
--    الكود بيتخزّن مشفّر، صالح ٧ أيام، ومرة وحدة بس. كل حساب مربوط بمقهى واحد.
-- ٢) المحاسبة (الوحدة 'accounting'): وردية مفتوحة وحدة لكل مقهى (رصيد البداية)، الدفع على كل طلب
--    (كاش/بطاقة/تحويل)، المصاريف (من الدرج أو من برّا)، وإغلاق الوردية بعدّ الدرج وحساب الفرق.
-- ٣) التقارير: المبيعات والمصاريف والصافي وأكتر الأصناف مبيعاً لفترة (للمالك والمدير).
-- غير مدمّر: جداول ودوال جديدة، أعمدة جديدة بقيم افتراضية، والدوال المستبدلة بنفس التوقيع.
-- =========================================================

-- ---------------------------------------------------------
-- الجداول
-- ---------------------------------------------------------
alter table public.cafe_members add column if not exists name text not null default ''
  check (char_length(name) <= 40);

create table if not exists public.staff_invites (
  id          bigint generated always as identity primary key,
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 40),
  role        public.cafe_role not null check (role <> 'owner'),
  code_hash   text not null unique,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  used_at     timestamptz,
  used_by     uuid references auth.users (id) on delete set null
);
create index if not exists staff_invites_cafe_idx on public.staff_invites (cafe_id);

create table if not exists public.shifts (
  id              bigint generated always as identity primary key,
  cafe_id         uuid not null references public.cafes (id) on delete cascade,
  opened_by       uuid references auth.users (id) on delete set null,
  opened_by_name  text not null default '',
  opened_at       timestamptz not null default now(),
  opening_cash    bigint not null check (opening_cash between 0 and 1000000000000),
  closed_at       timestamptz,
  closed_by       uuid references auth.users (id) on delete set null,
  closed_by_name  text not null default '',
  counted_cash    bigint check (counted_cash between 0 and 1000000000000),
  expected_cash   bigint,
  note            text not null default '' check (char_length(note) <= 200)
);
-- وردية مفتوحة وحدة بس لكل مقهى
create unique index if not exists shifts_one_open_idx on public.shifts (cafe_id) where closed_at is null;
create index if not exists shifts_cafe_idx on public.shifts (cafe_id, opened_at desc);

alter table public.orders add column if not exists paid_at    timestamptz;
alter table public.orders add column if not exists pay_method text check (pay_method in ('cash', 'card', 'transfer'));
alter table public.orders add column if not exists paid_by    uuid references auth.users (id) on delete set null;
alter table public.orders add column if not exists shift_id   bigint references public.shifts (id) on delete set null;
create index if not exists orders_shift_idx on public.orders (shift_id);

create table if not exists public.expenses (
  id               bigint generated always as identity primary key,
  cafe_id          uuid not null references public.cafes (id) on delete cascade,
  shift_id         bigint references public.shifts (id) on delete set null,
  day              date not null,
  amount           bigint not null check (amount between 1 and 1000000000000),
  category         text not null check (char_length(category) between 1 and 40),
  note             text not null default '' check (char_length(note) <= 200),
  from_drawer      boolean not null default true,     -- انصرفت من درج الكاش؟
  created_by       uuid references auth.users (id) on delete set null,
  created_by_name  text not null default '',
  created_at       timestamptz not null default now()
);
create index if not exists expenses_cafe_day_idx on public.expenses (cafe_id, day);
create index if not exists expenses_shift_idx on public.expenses (shift_id);

alter table public.staff_invites enable row level security;
alter table public.shifts        enable row level security;
alter table public.expenses      enable row level security;
revoke all on public.staff_invites, public.shifts, public.expenses from anon, authenticated;

-- ---------------------------------------------------------
-- مساعدات
-- ---------------------------------------------------------
-- اسم المستخدم الحالي بالمقهى (أو أول الإيميل إذا ما في اسم)
create or replace function private.my_name(p_cafe uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(m.name, ''), split_part(u.email, '@', 1), '')
    from public.cafe_members m join auth.users u on u.id = m.user_id
   where m.cafe_id = p_cafe and m.user_id = auth.uid();
$$;

create or replace function private.staff_assert_owner(p_cafe uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'إدارة الموظفين للمالك بس'; end if;
end;
$$;

-- قلب تفعيل كود الموظف: بيربط الحساب بالمقهى بالدور والاسم اللي حطّهم المالك
create or replace function private.staff_claim_core(p_code text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_inv public.staff_invites;
begin
  if p_user is null then raise exception 'يجب تسجيل الدخول'; end if;
  select * into v_inv from public.staff_invites where code_hash = private.code_hash(p_code) for update;
  if v_inv.id is null or v_inv.used_at is not null or v_inv.expires_at <= now() then
    raise exception 'كود الموظف غير صالح أو مستعمل. اطلب كود جديد من صاحب المقهى';
  end if;
  if exists (select 1 from public.cafe_members where user_id = p_user) then
    raise exception 'هذا الحساب مربوط بمقهى. استعمل إيميل تاني للموظف';
  end if;
  if (select count(*) from public.cafe_members where cafe_id = v_inv.cafe_id) >= 25 then
    raise exception 'المقهى وصل للحد الأعلى للموظفين (25)';
  end if;
  insert into public.cafe_members (cafe_id, user_id, role, name) values (v_inv.cafe_id, p_user, v_inv.role, v_inv.name);
  update public.staff_invites set used_at = now(), used_by = p_user where id = v_inv.id;
  return jsonb_build_object('cafe_id', v_inv.cafe_id, 'role', v_inv.role);
end;
$$;

-- المحاسبة: عضو (مو مطبخ) والوحدة مفعّلة. بترجع الدور
create or replace function private.acc_assert(p_cafe uuid) returns public.cafe_role
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
begin
  if v_role is null then raise exception 'ما عندك صلاحية على هالمقهى'; end if;
  if not private.has_module(p_cafe, 'accounting') then
    raise exception 'المحاسبة مو مفعّلة أو الاشتراك منتهي (بياناتك محفوظة)';
  end if;
  if v_role = 'kitchen' then raise exception 'الصندوق للكاشير والإدارة بس'; end if;
  return v_role;
end;
$$;

create or replace function private.open_shift(p_cafe uuid) returns public.shifts
language sql stable security definer set search_path = '' as $$
  select * from public.shifts where cafe_id = p_cafe and closed_at is null;
$$;

-- أرقام الوردية: المبيعات حسب طريقة الدفع، مصاريف الدرج، والمتوقّع بالدرج
create or replace function private.shift_totals(p_shift bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.shifts where id = p_shift),
  o as (select coalesce(sum(total) filter (where pay_method = 'cash'), 0) cash,
               coalesce(sum(total) filter (where pay_method = 'card'), 0) card,
               coalesce(sum(total) filter (where pay_method = 'transfer'), 0) transfer,
               count(*) n
          from public.orders where shift_id = p_shift and status <> 'cancelled' and paid_at is not null),
  e as (select coalesce(sum(amount) filter (where from_drawer), 0) drawer, coalesce(sum(amount), 0) total
          from public.expenses where shift_id = p_shift)
  select jsonb_build_object('id', s.id, 'opened_at', s.opened_at, 'opened_by', s.opened_by_name,
      'opening_cash', s.opening_cash, 'closed_at', s.closed_at, 'closed_by', s.closed_by_name,
      'counted_cash', s.counted_cash, 'note', s.note,
      'cash', o.cash, 'card', o.card, 'transfer', o.transfer, 'sales', o.cash + o.card + o.transfer, 'orders', o.n,
      'expenses', e.total, 'drawer_expenses', e.drawer,
      'expected_cash', coalesce(s.expected_cash, s.opening_cash + o.cash - e.drawer),
      'diff', case when s.closed_at is not null then s.counted_cash - s.expected_cash end)
  from s, o, e;
$$;

revoke all on function private.my_name(uuid), private.staff_assert_owner(uuid), private.staff_claim_core(text, uuid),
  private.acc_assert(uuid), private.open_shift(uuid), private.shift_totals(bigint) from public;

-- ---------------------------------------------------------
-- استبدالات بنفس التوقيع
-- ---------------------------------------------------------
-- مقاهيّ: + اسمي بالمقهى
create or replace function public.my_cafes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color,
      'role', m.role, 'member_name', m.name,
      'modules', case when private.sub_state(s.ends_at) in ('active', 'grace') then s.modules else '{}'::jsonb end,
      'subscribed', coalesce(s.modules, '{}'::jsonb),
      'ends_at', s.ends_at, 'state', private.sub_state(s.ends_at), 'grace_days', private.grace_days()
    ) order by c.created_at), '[]'::jsonb)
  from public.cafe_members m
  join public.cafes c on c.id = m.cafe_id
  left join public.subscriptions s on s.cafe_id = c.id
  where m.user_id = auth.uid();
$$;

-- الطلب: + حالة الدفع
create or replace function private.order_json(p_id bigint, p_private boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'no', o.no, 'kind', o.kind, 'table', o.table_no, 'name', o.customer_name,
      'phone', case when p_private then o.customer_phone else '' end, 'note', o.note, 'source', o.source,
      'status', o.status, 'total', o.total, 'created_at', o.created_at, 'ready_at', o.ready_at,
      'cancel_reason', o.cancel_reason,
      'paid', o.paid_at is not null, 'pay_method', case when p_private then o.pay_method end,
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'price', l.price, 'qty', l.qty, 'note', l.note) order by l.id), '[]'::jsonb)
                from public.order_lines l where l.order_id = o.id))
  from public.orders o where o.id = p_id;
$$;

-- تغيير الحالة: نفسه، بس إلغاء طلب مدفوع (يعني إرجاع المبلغ) للمالك أو المدير
create or replace function public.order_set_status(p_cafe uuid, p_id bigint, p_status text, p_reason text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
        v_o public.orders; v_to public.order_status;
begin
  if p_status not in ('new', 'preparing', 'ready', 'done', 'cancelled') then raise exception 'حالة غير صالحة'; end if;
  v_to := p_status::public.order_status;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب مو موجود'; end if;
  if v_o.status = v_to then return private.order_json(v_o.id, true); end if;
  if v_role = 'kitchen' and v_to not in ('preparing', 'ready') then raise exception 'المطبخ بيحضّر بس. التسليم والإلغاء من الكاشير'; end if;
  if v_to in ('done', 'cancelled') and not private.has_module(p_cafe, 'orders') then raise exception 'التسليم والإلغاء من شاشة الطلبات'; end if;
  if v_to = 'cancelled' and v_o.paid_at is not null and v_role not in ('owner', 'manager') then
    raise exception 'الطلب مدفوع: إلغاؤه (وإرجاع المبلغ) للمالك أو المدير';
  end if;
  if not (
       (v_o.status = 'new'       and v_to in ('preparing', 'ready', 'done', 'cancelled'))
    or (v_o.status = 'preparing' and v_to in ('ready', 'done', 'cancelled', 'new'))
    or (v_o.status = 'ready'     and v_to in ('done', 'preparing', 'cancelled'))
    or (v_o.status = 'done'      and v_to = 'ready')) then
    raise exception 'ما بيصير ينتقل الطلب لهالحالة';
  end if;
  if v_to = 'cancelled' and char_length(btrim(coalesce(p_reason, ''))) > 120 then raise exception 'سبب الإلغاء طويل'; end if;
  update public.orders set status = v_to, updated_at = now(),
    ready_at = case when v_to = 'ready' then now() when v_to in ('new', 'preparing') then null else ready_at end,
    cancel_reason = case when v_to = 'cancelled' then btrim(coalesce(p_reason, '')) else '' end
  where id = v_o.id;
  perform private.orders_ping(p_cafe, v_o.token, v_to);
  return private.order_json(v_o.id, true);
end;
$$;

-- ---------------------------------------------------------
-- الموظفين
-- ---------------------------------------------------------
create or replace function public.staff_list(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.staff_assert_owner(p_cafe);
  return jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', m.name, 'role', m.role,
        'email', u.email, 'since', m.created_at, 'me', m.user_id = auth.uid())
        order by (m.role = 'owner') desc, m.created_at)
      from public.cafe_members m join auth.users u on u.id = m.user_id where m.cafe_id = p_cafe), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'role', i.role,
        'expires_at', i.expires_at) order by i.created_at desc)
      from public.staff_invites i where i.cafe_id = p_cafe and i.used_at is null and i.expires_at > now()), '[]'::jsonb));
end;
$$;

-- كود دعوة جديد (بينعرض مرة وحدة، والقاعدة بتحفظ نسخته المشفّرة بس)
create or replace function public.staff_invite_create(p_cafe uuid, p_name text, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  perform private.staff_assert_owner(p_cafe);
  if char_length(v_name) not between 2 and 40 then raise exception 'اكتب اسم الموظف (من 2 لـ 40 حرف)'; end if;
  if coalesce(p_role, '') not in ('manager', 'cashier', 'kitchen') then raise exception 'اختار دور الموظف'; end if;
  if (select count(*) from public.staff_invites where cafe_id = p_cafe and used_at is null and expires_at > now()) >= 10 then
    raise exception 'في 10 أكواد لسا ما تفعّلت. الغِ شي منهم أول';
  end if;
  if (select count(*) from public.cafe_members where cafe_id = p_cafe) >= 25 then
    raise exception 'المقهى وصل للحد الأعلى للموظفين (25)';
  end if;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.staff_invites (cafe_id, name, role, code_hash, created_by)
  values (p_cafe, v_name, p_role::public.cafe_role, private.code_hash(v_code), auth.uid());
  return jsonb_build_object('code', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4),
                            'name', v_name, 'role', p_role, 'expires_at', now() + interval '7 days');
end;
$$;

create or replace function public.staff_invite_revoke(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.staff_assert_owner(p_cafe);
  update public.staff_invites set expires_at = now() where id = p_id and cafe_id = p_cafe and used_at is null;
end;
$$;

-- تعديل اسم الموظف ودوره (مو المالك)
create or replace function public.staff_update(p_cafe uuid, p_user uuid, p_name text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'); v_cur public.cafe_role;
begin
  perform private.staff_assert_owner(p_cafe);
  select role into v_cur from public.cafe_members where cafe_id = p_cafe and user_id = p_user;
  if v_cur is null then raise exception 'الموظف مو موجود'; end if;
  if char_length(v_name) > 40 then raise exception 'الاسم طويل'; end if;
  if v_cur = 'owner' then
    update public.cafe_members set name = v_name where cafe_id = p_cafe and user_id = p_user;
    return;
  end if;
  if char_length(v_name) < 2 then raise exception 'اكتب اسم الموظف'; end if;
  if coalesce(p_role, '') not in ('manager', 'cashier', 'kitchen') then raise exception 'اختار دور الموظف'; end if;
  update public.cafe_members set name = v_name, role = p_role::public.cafe_role where cafe_id = p_cafe and user_id = p_user;
end;
$$;

-- شيل موظف من المقهى (بيوقف دخوله للأدوات فوراً). المالك ما بينشال
create or replace function public.staff_remove(p_cafe uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.staff_assert_owner(p_cafe);
  if exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = p_user and role = 'owner') then
    raise exception 'ما بيصير تشيل المالك';
  end if;
  delete from public.cafe_members where cafe_id = p_cafe and user_id = p_user;
end;
$$;

-- تفعيل كود موظف لحساب موجود (مسجّل دخول)
create or replace function public.staff_claim(p_code text) returns jsonb
language sql security definer set search_path = '' as $$
  select private.staff_claim_core(p_code, auth.uid());
$$;

-- لدالة السيرفر claim-activation فقط (service_role)
create or replace function public.staff_invite_ok(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_invites
                 where code_hash = private.code_hash(p_code) and used_at is null and expires_at > now());
$$;
create or replace function public.staff_claim_service(p_code text, p_user uuid) returns jsonb
language sql security definer set search_path = '' as $$
  select private.staff_claim_core(p_code, p_user);
$$;

-- ---------------------------------------------------------
-- الصندوق والورديات والمصاريف
-- ---------------------------------------------------------
-- الوردية الحالية بأرقامها + مصاريفها + عدد طلبات اليوم اللي لسا ما انقبضت
create or replace function public.shift_current(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.acc_assert(p_cafe); v_s public.shifts := private.open_shift(p_cafe);
        v_day date := (now() at time zone 'Asia/Damascus')::date;
begin
  return jsonb_build_object('role', v_role,
    'shift', case when v_s.id is not null then private.shift_totals(v_s.id) end,
    'expenses', case when v_s.id is not null then coalesce((select jsonb_agg(jsonb_build_object('id', e.id,
        'amount', e.amount, 'category', e.category, 'note', e.note, 'from_drawer', e.from_drawer,
        'by', e.created_by_name, 'at', e.created_at, 'mine', e.created_by = auth.uid()) order by e.created_at desc)
      from public.expenses e where e.shift_id = v_s.id), '[]'::jsonb) else '[]'::jsonb end,
    'unpaid', (select count(*) from public.orders where cafe_id = p_cafe and paid_at is null
                 and status <> 'cancelled' and day = v_day));
end;
$$;

create or replace function public.shift_open(p_cafe uuid, p_opening bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.acc_assert(p_cafe);
  if p_opening is null or p_opening not between 0 and 1000000000000 then raise exception 'رصيد البداية غير صالح'; end if;
  if (private.open_shift(p_cafe)).id is not null then
    raise exception 'في وردية مفتوحة. سكّرها أول';
  end if;
  insert into public.shifts (cafe_id, opened_by, opened_by_name, opening_cash)
  values (p_cafe, auth.uid(), private.my_name(p_cafe), p_opening) returning id into v_id;
  perform private.orders_ping(p_cafe, null, null);
  return private.shift_totals(v_id);
end;
$$;

create or replace function public.shift_close(p_cafe uuid, p_counted bigint, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_s public.shifts; v_t jsonb;
begin
  perform private.acc_assert(p_cafe);
  if p_counted is null or p_counted not between 0 and 1000000000000 then raise exception 'المبلغ المعدود غير صالح'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'الملاحظة طويلة'; end if;
  select * into v_s from public.shifts where cafe_id = p_cafe and closed_at is null for update;
  if v_s.id is null then raise exception 'ما في وردية مفتوحة'; end if;
  v_t := private.shift_totals(v_s.id);
  update public.shifts set closed_at = now(), closed_by = auth.uid(), closed_by_name = private.my_name(p_cafe),
    counted_cash = p_counted, expected_cash = (v_t->>'expected_cash')::bigint, note = btrim(coalesce(p_note, ''))
  where id = v_s.id;
  perform private.orders_ping(p_cafe, null, null);
  return private.shift_totals(v_s.id);
end;
$$;

-- الورديات السابقة (للمالك والمدير)
create or replace function public.shifts_list(p_cafe uuid, p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.acc_assert(p_cafe) not in ('owner', 'manager') then raise exception 'سجل الورديات للمالك أو المدير'; end if;
  return coalesce((select jsonb_agg(private.shift_totals(x.id) order by x.opened_at desc)
    from (select id, opened_at from public.shifts where cafe_id = p_cafe and closed_at is not null
           order by opened_at desc limit least(greatest(coalesce(p_limit, 30), 1), 100)) x), '[]'::jsonb);
end;
$$;

-- الدفع على طلب (لازم وردية مفتوحة: المصاري بتنحسب عليها)
create or replace function public.order_pay(p_cafe uuid, p_id bigint, p_method text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_s public.shifts; v_o public.orders;
begin
  perform private.acc_assert(p_cafe);
  if coalesce(p_method, '') not in ('cash', 'card', 'transfer') then raise exception 'اختار طريقة الدفع'; end if;
  v_s := private.open_shift(p_cafe);
  if v_s.id is null then raise exception 'افتح وردية من «الصندوق» قبل ما تقبض'; end if;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب مو موجود'; end if;
  if v_o.status = 'cancelled' then raise exception 'الطلب ملغي'; end if;
  if v_o.paid_at is not null then raise exception 'الطلب مدفوع من قبل'; end if;
  update public.orders set paid_at = now(), pay_method = p_method, paid_by = auth.uid(), shift_id = v_s.id, updated_at = now()
   where id = v_o.id;
  perform private.orders_ping(p_cafe, null, null);
  return private.order_json(v_o.id, true);
end;
$$;

-- تراجع عن دفع بالغلط (المالك أو المدير، وبس إذا ورديته لسا مفتوحة)
create or replace function public.order_unpay(p_cafe uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_o public.orders;
begin
  if private.acc_assert(p_cafe) not in ('owner', 'manager') then raise exception 'التراجع عن الدفع للمالك أو المدير'; end if;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null or v_o.paid_at is null then raise exception 'الطلب مو مدفوع'; end if;
  if not exists (select 1 from public.shifts where id = v_o.shift_id and closed_at is null) then
    raise exception 'وردية هالدفعة تسكّرت، ما بيصير تتراجع عنها';
  end if;
  update public.orders set paid_at = null, pay_method = null, paid_by = null, shift_id = null, updated_at = now() where id = v_o.id;
  perform private.orders_ping(p_cafe, null, null);
  return private.order_json(v_o.id, true);
end;
$$;

create or replace function public.expense_add(p_cafe uuid, p_amount bigint, p_category text, p_note text, p_from_drawer boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_s public.shifts := private.open_shift(p_cafe); v_id bigint;
begin
  perform private.acc_assert(p_cafe);
  if p_amount is null or p_amount not between 1 and 1000000000000 then raise exception 'اكتب المبلغ'; end if;
  if char_length(btrim(coalesce(p_category, ''))) not between 1 and 40 then raise exception 'اختار نوع المصروف'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'الملاحظة طويلة'; end if;
  if coalesce(p_from_drawer, true) and v_s.id is null then raise exception 'مصروف من الدرج بدو وردية مفتوحة'; end if;
  insert into public.expenses (cafe_id, shift_id, day, amount, category, note, from_drawer, created_by, created_by_name)
  values (p_cafe, v_s.id, (now() at time zone 'Asia/Damascus')::date, p_amount, btrim(p_category), btrim(coalesce(p_note, '')),
          coalesce(p_from_drawer, true), auth.uid(), private.my_name(p_cafe))
  returning id into v_id;
  perform private.orders_ping(p_cafe, null, null);
  return jsonb_build_object('id', v_id);
end;
$$;

-- حذف مصروف: المالك والمدير أي مصروف، والكاشير مصروفه هو بس
create or replace function public.expense_delete(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.acc_assert(p_cafe); v_e public.expenses;
begin
  select * into v_e from public.expenses where id = p_id and cafe_id = p_cafe;
  if v_e.id is null then raise exception 'المصروف مو موجود'; end if;
  -- مصروف الدرج بوردية مسكّرة ما بينحذف (بيغيّر حساب الدرج)، أما المصروف من برّا الدرج فعادي
  if v_e.from_drawer and v_e.shift_id is not null and exists (select 1 from public.shifts where id = v_e.shift_id and closed_at is not null) then
    raise exception 'وردية هالمصروف تسكّرت، ما بيصير ينحذف';
  end if;
  if v_role not in ('owner', 'manager') and v_e.created_by is distinct from auth.uid() then
    raise exception 'بتقدر تحذف مصاريفك إنت بس';
  end if;
  delete from public.expenses where id = v_e.id;
  perform private.orders_ping(p_cafe, null, null);
end;
$$;

-- ---------------------------------------------------------
-- التقارير (المالك والمدير): المبيعات = الطلبات المدفوعة وغير الملغية، حسب يوم الطلب
-- ---------------------------------------------------------
create or replace function public.report(p_cafe uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.acc_assert(p_cafe) not in ('owner', 'manager') then raise exception 'التقارير للمالك أو المدير'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'الفترة غير صالحة (لحد سنة)'; end if;
  return (
    with o as (select * from public.orders where cafe_id = p_cafe and day between p_from and p_to),
    paid as (select * from o where paid_at is not null and status <> 'cancelled'),
    ex as (select * from public.expenses where cafe_id = p_cafe and day between p_from and p_to),
    days as (select d::date d from generate_series(p_from, p_to, interval '1 day') d)
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'sales', (select coalesce(sum(total), 0) from paid),
      'orders', (select count(*) from paid),
      'unpaid', (select count(*) from o where paid_at is null and status <> 'cancelled'),
      'unpaid_total', (select coalesce(sum(total), 0) from o where paid_at is null and status <> 'cancelled'),
      'cancelled', (select count(*) from o where status = 'cancelled'),
      'by_method', jsonb_build_object(
        'cash', (select coalesce(sum(total), 0) from paid where pay_method = 'cash'),
        'card', (select coalesce(sum(total), 0) from paid where pay_method = 'card'),
        'transfer', (select coalesce(sum(total), 0) from paid where pay_method = 'transfer')),
      'by_kind', jsonb_build_object(
        'table', (select coalesce(sum(total), 0) from paid where kind = 'table'),
        'takeaway', (select coalesce(sum(total), 0) from paid where kind = 'takeaway'),
        'counter', (select coalesce(sum(total), 0) from paid where kind = 'counter')),
      'expenses', (select coalesce(sum(amount), 0) from ex),
      'by_day', (select jsonb_agg(jsonb_build_object('day', days.d,
          'sales', (select coalesce(sum(total), 0) from paid where paid.day = days.d),
          'orders', (select count(*) from paid where paid.day = days.d),
          'expenses', (select coalesce(sum(amount), 0) from ex where ex.day = days.d)) order by days.d) from days),
      'top_items', coalesce((select jsonb_agg(t order by t.qty desc, t.revenue desc) from (
          select l.name, sum(l.qty) qty, sum(l.qty::bigint * l.price) revenue
            from paid join public.order_lines l on l.order_id = paid.id
           group by l.name order by sum(l.qty) desc, sum(l.qty::bigint * l.price) desc limit 10) t), '[]'::jsonb),
      'expense_cats', coalesce((select jsonb_agg(c order by c.amount desc) from (
          select category, sum(amount) amount, count(*) n from ex group by category) c), '[]'::jsonb),
      'shifts', jsonb_build_object(
        'count', (select count(*) from public.shifts s where s.cafe_id = p_cafe and s.closed_at is not null
                    and (s.opened_at at time zone 'Asia/Damascus')::date between p_from and p_to),
        'diff', (select coalesce(sum(s.counted_cash - s.expected_cash), 0) from public.shifts s where s.cafe_id = p_cafe
                    and s.closed_at is not null and (s.opened_at at time zone 'Asia/Damascus')::date between p_from and p_to))));
end;
$$;

-- ---------------------------------------------------------
-- الصلاحيات
-- ---------------------------------------------------------
revoke all on function public.staff_list(uuid), public.staff_invite_create(uuid, text, text), public.staff_invite_revoke(uuid, bigint),
  public.staff_update(uuid, uuid, text, text), public.staff_remove(uuid, uuid), public.staff_claim(text),
  public.staff_invite_ok(text), public.staff_claim_service(text, uuid),
  public.shift_current(uuid), public.shift_open(uuid, bigint), public.shift_close(uuid, bigint, text), public.shifts_list(uuid, integer),
  public.order_pay(uuid, bigint, text), public.order_unpay(uuid, bigint),
  public.expense_add(uuid, bigint, text, text, boolean), public.expense_delete(uuid, bigint), public.report(uuid, date, date)
  from public, anon, authenticated;
grant execute on function public.staff_list(uuid), public.staff_invite_create(uuid, text, text), public.staff_invite_revoke(uuid, bigint),
  public.staff_update(uuid, uuid, text, text), public.staff_remove(uuid, uuid), public.staff_claim(text),
  public.shift_current(uuid), public.shift_open(uuid, bigint), public.shift_close(uuid, bigint, text), public.shifts_list(uuid, integer),
  public.order_pay(uuid, bigint, text), public.order_unpay(uuid, bigint),
  public.expense_add(uuid, bigint, text, text, boolean), public.expense_delete(uuid, bigint), public.report(uuid, date, date)
  to authenticated;
grant execute on function public.staff_invite_ok(text), public.staff_claim_service(text, uuid) to service_role;
