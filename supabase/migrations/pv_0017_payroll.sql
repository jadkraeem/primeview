-- =========================================================
-- pv_0017: الموظفون والرواتب (أداة «الرواتب»)
-- - بطاقة لكل موظف (حتى من ليس له حساب دخول): الأجر، وفترة القبض (يومي/أسبوعي/شهري) ويومه.
-- - الدفعات: راتب، سلفة، مكافأة، خصم. الراتب والسلفة والمكافأة تُسجَّل مصروفاً «رواتب» تلقائياً (من الدرج أو من خارجه).
-- - الصلاحيات: المالك يضيف ويعدّل ويحذف، ويسجّل كل الأنواع وبأي تاريخ، ويلغي الدفعات.
--   المدير والكاشير يسجّلان «راتب» و«سلفة» للفترة الحالية فقط، وبحدود الباقي.
-- - الجداول دون صلاحيات مباشرة: كل شيء عبر الدوال.
-- =========================================================

create table if not exists public.employees (
  id             bigint generated always as identity primary key,
  cafe_id        uuid not null references public.cafes (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 60),
  job            text not null default '' check (char_length(job) <= 40),
  phone          text not null default '' check (char_length(phone) <= 20),
  shift_hours    text not null default '' check (char_length(shift_hours) <= 60),
  salary         bigint not null default 0 check (salary between 0 and 1000000000000),
  pay_period     text not null default 'monthly' check (pay_period in ('daily', 'weekly', 'monthly')),
  pay_day        integer not null default 1 check (pay_day between 1 and 31),
  hired_at       date,
  note           text not null default '' check (char_length(note) <= 200),
  member_user_id uuid references auth.users (id) on delete set null,
  active         boolean not null default true,
  deleted_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists employees_cafe_idx on public.employees (cafe_id, active);
create unique index if not exists employees_member_uq on public.employees (cafe_id, member_user_id)
  where member_user_id is not null and deleted_at is null;
create index if not exists employees_member_idx on public.employees (member_user_id);

create table if not exists public.salary_payments (
  id           bigint generated always as identity primary key,
  cafe_id      uuid not null references public.cafes (id) on delete cascade,
  employee_id  bigint not null references public.employees (id) on delete restrict,
  period_start date not null,
  kind         text not null check (kind in ('salary', 'advance', 'bonus', 'deduction')),
  amount       bigint not null check (amount between 1 and 1000000000000),
  from_drawer  boolean not null default false,
  expense_id   bigint references public.expenses (id) on delete set null,
  note         text not null default '' check (char_length(note) <= 200),
  client_ref   text,
  paid_at      timestamptz not null default now(),
  paid_by      uuid references auth.users (id) on delete set null,
  paid_by_name text not null default '',
  voided_at    timestamptz,
  void_reason  text not null default '' check (char_length(void_reason) <= 200)
);
create index if not exists salary_payments_emp_idx on public.salary_payments (employee_id, period_start);
create index if not exists salary_payments_cafe_idx on public.salary_payments (cafe_id, paid_at desc);
create index if not exists salary_payments_expense_idx on public.salary_payments (expense_id);
create index if not exists salary_payments_paid_by_idx on public.salary_payments (paid_by);
create unique index if not exists salary_payments_ref_uq on public.salary_payments (cafe_id, client_ref) where client_ref is not null;

alter table public.employees enable row level security;
alter table public.salary_payments enable row level security;
revoke all on public.employees, public.salary_payments from anon, authenticated;

-- ---------------------------------------------------------
-- حساب الفترة
-- ---------------------------------------------------------
create or replace function private.pay_period_start(p_period text, p_date date) returns date
language sql immutable set search_path = '' as $$
  select case p_period
    when 'daily' then p_date
    when 'weekly' then p_date - ((extract(dow from p_date)::int + 1) % 7)   -- الأسبوع يبدأ السبت
    else date_trunc('month', p_date)::date end
$$;

/** حساب موظف لفترة التاريخ: المستحق = الأجر + المكافآت − الخصومات، والباقي = المستحق − (الرواتب + السلف) */
create or replace function private.emp_state(e public.employees, p_date date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select private.pay_period_start(e.pay_period, p_date) st),
  x as (
    select coalesce(sum(amount) filter (where kind = 'salary'), 0) sal,
           coalesce(sum(amount) filter (where kind = 'advance'), 0) adv,
           coalesce(sum(amount) filter (where kind = 'bonus'), 0) bon,
           coalesce(sum(amount) filter (where kind = 'deduction'), 0) ded
      from public.salary_payments p, s
     where p.employee_id = e.id and p.voided_at is null and p.period_start = s.st)
  select jsonb_build_object('id', e.id, 'name', e.name, 'job', e.job, 'pay_period', e.pay_period, 'pay_day', e.pay_day,
    'salary', e.salary, 'active', e.active, 'period_start', s.st,
    'paid_salary', x.sal, 'advance', x.adv, 'bonus', x.bon, 'deduction', x.ded,
    'due', e.salary + x.bon - x.ded, 'left', greatest(e.salary + x.bon - x.ded - x.sal - x.adv, 0))
  from s, x
$$;

create or replace function private.payroll_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Damascus')::date $$;

-- ---------------------------------------------------------
-- القائمة: p_month = 'YYYY-MM' (فارغ = الشهر الحالي)
-- المالك يرى كل التفاصيل والدفعات وحسابات الدخول للربط. المدير والكاشير: الاسم والأجر والباقي، ودفعاتهم فقط.
-- ---------------------------------------------------------
create or replace function public.payroll(p_cafe uuid, p_month text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_role  public.cafe_role := private.acc_assert(p_cafe);
  v_today date := private.payroll_today();
  v_m     date;
  v_ref   date;
  v_owner boolean;
begin
  v_owner := v_role = 'owner';
  if coalesce(p_month, '') = '' then v_m := date_trunc('month', v_today)::date;
  elsif p_month ~ '^\d{4}-(0[1-9]|1[0-2])$' then v_m := (p_month || '-01')::date;
  else raise exception 'الشهر غير صالح'; end if;
  if not v_owner and v_m <> date_trunc('month', v_today)::date then raise exception 'الأشهر السابقة للمالك فقط'; end if;
  -- تاريخ الحساب: اليوم للشهر الحالي، وآخر يوم للشهر السابق
  v_ref := case when v_m = date_trunc('month', v_today)::date then v_today else (v_m + interval '1 month' - interval '1 day')::date end;
  return jsonb_build_object(
    'role', v_role, 'today', v_today, 'month', to_char(v_m, 'YYYY-MM'), 'ref', v_ref,
    'shift_open', (private.open_shift(p_cafe)).id is not null,
    'employees', coalesce((select jsonb_agg(private.emp_state(e, v_ref) || case when v_owner then jsonb_build_object(
          'phone', e.phone, 'shift_hours', e.shift_hours, 'hired_at', e.hired_at, 'note', e.note,
          'member_user_id', e.member_user_id,
          'member_name', (select coalesce(nullif(m.name, ''), split_part(u.email, '@', 1)) from public.cafe_members m
                            join auth.users u on u.id = m.user_id where m.cafe_id = p_cafe and m.user_id = e.member_user_id),
          'created_at', e.created_at) else '{}'::jsonb end
        order by e.active desc, e.name)
      from public.employees e where e.cafe_id = p_cafe and e.deleted_at is null and (v_owner or e.active)), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'employee_id', p.employee_id, 'name', e.name,
          'kind', p.kind, 'amount', p.amount, 'from_drawer', p.from_drawer, 'note', p.note, 'period_start', p.period_start,
          'paid_at', p.paid_at, 'by', p.paid_by_name, 'voided_at', p.voided_at, 'void_reason', p.void_reason) order by p.paid_at desc)
      from public.salary_payments p join public.employees e on e.id = p.employee_id
     where p.cafe_id = p_cafe and (p.paid_at at time zone 'Asia/Damascus')::date between v_m and (v_m + interval '1 month' - interval '1 day')::date
       and (v_owner or p.paid_by = auth.uid())), '[]'::jsonb),
    'members', case when v_owner then coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role,
          'name', coalesce(nullif(m.name, ''), split_part(u.email, '@', 1))) order by m.role, m.name)
      from public.cafe_members m join auth.users u on u.id = m.user_id where m.cafe_id = p_cafe), '[]'::jsonb) else '[]'::jsonb end);
end;
$$;

-- ---------------------------------------------------------
-- إضافة موظف أو تعديله (المالك فقط)
-- ---------------------------------------------------------
create or replace function public.emp_save(p_cafe uuid, p_id bigint, p_emp jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_role   public.cafe_role := private.acc_assert(p_cafe);
  v_e      public.employees;
  v_name   text := btrim(coalesce(p_emp->>'name', ''));
  v_period text := coalesce(p_emp->>'pay_period', 'monthly');
  v_day    integer;
  v_salary bigint;
  v_member uuid := nullif(p_emp->>'member_user_id', '')::uuid;
  v_hired  date := nullif(p_emp->>'hired_at', '')::date;
begin
  if v_role <> 'owner' then raise exception 'إدارة الموظفين والرواتب للمالك فقط'; end if;
  if jsonb_typeof(p_emp) is distinct from 'object' then raise exception 'بيانات الموظف غير صالحة'; end if;
  if char_length(v_name) not between 1 and 60 then raise exception 'اكتب اسم الموظف'; end if;
  if v_period not in ('daily', 'weekly', 'monthly') then raise exception 'فترة القبض غير صالحة'; end if;
  begin
    v_salary := (p_emp->>'salary')::bigint;
    v_day := coalesce((p_emp->>'pay_day')::integer, 1);
  exception when others then raise exception 'الأجر أو يوم القبض غير صالح';
  end;
  if v_salary is null or v_salary not between 0 and 1000000000000 then raise exception 'اكتب الأجر'; end if;
  if v_period = 'daily' then v_day := 1; end if;
  if (v_period = 'weekly' and v_day not between 1 and 7) or v_day not between 1 and 31 then raise exception 'يوم القبض غير صالح'; end if;
  if char_length(btrim(coalesce(p_emp->>'job', ''))) > 40 or char_length(btrim(coalesce(p_emp->>'phone', ''))) > 20
     or char_length(btrim(coalesce(p_emp->>'shift_hours', ''))) > 60 or char_length(btrim(coalesce(p_emp->>'note', ''))) > 200 then
    raise exception 'أحد الحقول أطول من اللازم';
  end if;
  if v_hired is not null and (v_hired > private.payroll_today() + 31 or v_hired < date '1990-01-01') then raise exception 'تاريخ بدء العمل غير صالح'; end if;
  if v_member is not null then
    if not exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = v_member) then raise exception 'حساب الدخول ليس من فريق هذا المقهى'; end if;
    if exists (select 1 from public.employees where cafe_id = p_cafe and member_user_id = v_member and deleted_at is null and id is distinct from p_id) then
      raise exception 'حساب الدخول هذا مربوط بموظف آخر';
    end if;
  end if;

  if p_id is null then
    insert into public.employees (cafe_id, name, job, phone, shift_hours, salary, pay_period, pay_day, hired_at, note, member_user_id)
    values (p_cafe, v_name, btrim(coalesce(p_emp->>'job', '')), btrim(coalesce(p_emp->>'phone', '')), btrim(coalesce(p_emp->>'shift_hours', '')),
            v_salary, v_period, v_day, v_hired, btrim(coalesce(p_emp->>'note', '')), v_member)
    returning * into v_e;
    perform private.audit(p_cafe, 'إضافة موظف للرواتب', v_name, format('%s · %s %s', nullif(v_e.job, ''), private.fmt_money(v_salary),
      case v_period when 'daily' then 'يومياً' when 'weekly' then 'أسبوعياً' else 'شهرياً' end));
  else
    select * into v_e from public.employees where id = p_id and cafe_id = p_cafe and deleted_at is null for update;
    if v_e.id is null then raise exception 'الموظف غير موجود'; end if;
    if v_e.salary <> v_salary or v_e.pay_period <> v_period then
      perform private.audit(p_cafe, 'تعديل أجر', v_name, format('%s ← %s', private.fmt_money(v_e.salary), private.fmt_money(v_salary)));
    end if;
    update public.employees set name = v_name, job = btrim(coalesce(p_emp->>'job', '')), phone = btrim(coalesce(p_emp->>'phone', '')),
      shift_hours = btrim(coalesce(p_emp->>'shift_hours', '')), salary = v_salary, pay_period = v_period, pay_day = v_day,
      hired_at = v_hired, note = btrim(coalesce(p_emp->>'note', '')), member_user_id = v_member,
      active = coalesce((p_emp->>'active')::boolean, active), updated_at = now()
     where id = v_e.id returning * into v_e;
  end if;
  return private.emp_state(v_e, private.payroll_today());
end;
$$;

-- حذف موظف (المالك): يختفي من القائمة وتبقى دفعاته محفوظة في السجل والمصاريف
create or replace function public.emp_remove(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_e public.employees;
begin
  if private.acc_assert(p_cafe) <> 'owner' then raise exception 'إدارة الموظفين والرواتب للمالك فقط'; end if;
  update public.employees set deleted_at = now(), active = false, member_user_id = null, updated_at = now()
   where id = p_id and cafe_id = p_cafe and deleted_at is null returning * into v_e;
  if v_e.id is null then raise exception 'الموظف غير موجود'; end if;
  perform private.audit(p_cafe, 'حذف موظف', v_e.name, 'دفعاته السابقة محفوظة');
end;
$$;

-- ---------------------------------------------------------
-- تسجيل دفعة. p_ref يمنع تكرار الدفعة إذا أُرسلت مرتين (ضعف الاتصال).
-- ---------------------------------------------------------
create or replace function public.pay_employee(p_ref text, p_cafe uuid, p_emp bigint, p_kind text, p_amount bigint,
  p_from_drawer boolean, p_note text, p_date date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_role  public.cafe_role := private.acc_assert(p_cafe);
  v_e     public.employees;
  v_today date := private.payroll_today();
  v_date  date;
  v_state jsonb;
  v_kind  text;
  v_label text;
  v_exp   bigint;
  v_id    bigint;
  v_note  text := btrim(coalesce(p_note, ''));
begin
  if p_ref is null or p_ref !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'مرجع الدفعة غير صالح'; end if;
  select employee_id into v_id from public.salary_payments where cafe_id = p_cafe and client_ref = p_ref;
  if v_id is not null then   -- أُرسلت من قبل: نعيد الحال كما هو دون تسجيل جديد
    select * into v_e from public.employees where id = v_id;
    return private.emp_state(v_e, v_today) || jsonb_build_object('repeated', true);
  end if;

  select * into v_e from public.employees where id = p_emp and cafe_id = p_cafe and deleted_at is null for update;
  if v_e.id is null then raise exception 'الموظف غير موجود'; end if;
  if not v_e.active then raise exception 'الموظف متوقف عن العمل'; end if;
  v_kind := case p_kind when 'salary' then 'راتب' when 'advance' then 'سلفة' when 'bonus' then 'مكافأة' when 'deduction' then 'خصم' end;
  if v_kind is null then raise exception 'نوع الدفعة غير صالح'; end if;
  if v_role <> 'owner' and p_kind not in ('salary', 'advance') then raise exception 'المكافأة والخصم للمالك فقط'; end if;
  if p_amount is null or p_amount not between 1 and 1000000000000 then raise exception 'اكتب المبلغ'; end if;
  if char_length(v_note) > 200 then raise exception 'الملاحظة طويلة'; end if;
  v_date := case when v_role = 'owner' then coalesce(p_date, v_today) else v_today end;   -- غير المالك: الفترة الحالية فقط
  if v_date > v_today + 31 or v_date < v_today - 400 then raise exception 'التاريخ غير صالح'; end if;
  v_state := private.emp_state(v_e, v_date);
  if p_kind in ('salary', 'advance') and p_amount > (v_state->>'left')::bigint then
    raise exception 'المبلغ أكبر من الباقي لهذه الفترة (%). سجّل الزيادة «مكافأة».', private.fmt_money((v_state->>'left')::bigint);
  end if;
  v_label := format('%s %s — %s', v_kind, v_e.name, case v_e.pay_period
    when 'daily' then 'يوم ' || to_char(v_date, 'YYYY-MM-DD')
    when 'weekly' then 'أسبوع ' || to_char((v_state->>'period_start')::date, 'YYYY-MM-DD')
    else 'شهر ' || to_char(v_date, 'YYYY-MM') end);
  if p_kind <> 'deduction' then
    -- مصروف «رواتب» (من الدرج يحتاج وردية مفتوحة: تتحقق منه expense_add)
    v_exp := (public.expense_add(p_cafe, p_amount, 'رواتب', left(concat_ws(' · ', v_label, nullif(v_note, '')), 200), coalesce(p_from_drawer, false))->>'id')::bigint;
  end if;
  begin
    insert into public.salary_payments (cafe_id, employee_id, period_start, kind, amount, from_drawer, expense_id, note, client_ref, paid_by, paid_by_name)
    values (p_cafe, v_e.id, (v_state->>'period_start')::date, p_kind, p_amount, coalesce(p_from_drawer, false) and v_exp is not null,
            v_exp, v_note, p_ref, auth.uid(), coalesce(private.my_name(p_cafe), ''));
  exception when unique_violation then
    raise exception 'سُجّلت هذه الدفعة من قبل';   -- إرسال متزامن بالمرجع نفسه: يُلغى المصروف مع هذه العملية
  end;
  perform private.audit(p_cafe, 'دفعة ' || v_kind, v_e.name, format('%s · %s', private.fmt_money(p_amount), v_label));
  return private.emp_state(v_e, v_date);
end;
$$;

-- إلغاء دفعة (المالك): يُحذف مصروفها، وتبقى الدفعة في السجل «ملغاة» مع السبب
create or replace function public.pay_void(p_cafe uuid, p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_p public.salary_payments; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if private.acc_assert(p_cafe) <> 'owner' then raise exception 'إلغاء الدفعات للمالك فقط'; end if;
  if char_length(v_reason) not between 3 and 200 then raise exception 'اكتب سبب الإلغاء'; end if;
  select * into v_p from public.salary_payments where id = p_id and cafe_id = p_cafe for update;
  if v_p.id is null then raise exception 'الدفعة غير موجودة'; end if;
  if v_p.voided_at is not null then raise exception 'الدفعة ملغاة من قبل'; end if;
  update public.salary_payments set voided_at = now(), void_reason = v_reason where id = v_p.id;
  if v_p.expense_id is not null then
    perform set_config('pv.salary', '1', true);
    perform private.expense_delete_core(p_cafe, v_p.expense_id);   -- يرفض إذا كانت من درج وردية مغلقة
    perform set_config('pv.salary', '', true);
  end if;
  perform private.audit(p_cafe, 'إلغاء دفعة راتب', (select name from public.employees where id = v_p.employee_id),
    format('%s · السبب: %s', private.fmt_money(v_p.amount), v_reason));
end;
$$;

-- مصروف دفعة راتب لا يُعدَّل ولا يُحذف من «الصندوق»: يُلغى من «الرواتب» حتى يبقى حساب الموظف صحيحاً
create or replace function private.expenses_salary_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('pv.salary', true), '') <> '1'
     and exists (select 1 from public.salary_payments where expense_id = old.id and voided_at is null) then
    raise exception 'هذا المصروف دفعة راتب: ألغِه من أداة «الرواتب».';
  end if;
  return coalesce(new, old);
end;
$$;
create or replace trigger expenses_salary_guard before update or delete on public.expenses
  for each row execute function private.expenses_salary_guard();

revoke all on function private.pay_period_start(text, date), private.emp_state(public.employees, date), private.payroll_today(),
  private.expenses_salary_guard() from public, anon, authenticated;
revoke all on function public.payroll(uuid, text), public.emp_save(uuid, bigint, jsonb), public.emp_remove(uuid, bigint),
  public.pay_employee(text, uuid, bigint, text, bigint, boolean, text, date), public.pay_void(uuid, bigint, text) from public, anon;
grant execute on function public.payroll(uuid, text), public.emp_save(uuid, bigint, jsonb), public.emp_remove(uuid, bigint),
  public.pay_employee(text, uuid, bigint, text, bigint, boolean, text, date), public.pay_void(uuid, bigint, text) to authenticated;
