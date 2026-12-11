-- =========================================================
-- pv_0033 — مقبوضات نقدية غير المبيعات تدخل درج الوردية المفتوحة
-- - سداد دَين من عميل نقداً (credit_move مع p_cash)، ويُعكس عند إلغاء الحركة.
-- - عربون الطلب المسبق نقداً (preorder_save مع deposit_cash): يدخل الفرق عند كل تعديل.
-- - shift_totals: «مقبوضات أخرى» تُضاف إلى المتوقع في الدرج.
-- =========================================================

create table if not exists public.drawer_moves (
  id bigserial primary key,
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  shift_id bigint not null references public.shifts (id) on delete cascade,
  source text not null check (source in ('credit', 'deposit')),
  ref_id bigint,
  amount bigint not null,
  note text not null default '',
  at timestamptz not null default now(),
  by_name text not null default ''
);
create index if not exists drawer_moves_shift_idx on public.drawer_moves (shift_id);
create index if not exists drawer_moves_cafe_idx on public.drawer_moves (cafe_id);
create index if not exists drawer_moves_ref_idx on public.drawer_moves (source, ref_id);
alter table public.drawer_moves enable row level security;   -- الوصول عبر الدوال فقط

-- يضيف حركة إلى درج الوردية المفتوحة؛ يعيد false إذا لا توجد وردية مفتوحة
create or replace function private.drawer_add(p_cafe uuid, p_source text, p_ref bigint, p_amount bigint, p_note text)
returns boolean language plpgsql security definer set search_path to '' as $$
declare v_shift bigint;
begin
  if p_amount is null or p_amount = 0 then return false; end if;
  select id into v_shift from public.shifts where cafe_id = p_cafe and closed_at is null;
  if v_shift is null then return false; end if;
  insert into public.drawer_moves (cafe_id, shift_id, source, ref_id, amount, note, by_name)
  values (p_cafe, v_shift, p_source, p_ref, p_amount, coalesce(p_note, ''), coalesce(private.my_name(p_cafe), ''));
  return true;
end;
$$;

-- حركة دَين أو سداد، مع خيار «نقداً في الدرج» للسداد
create or replace function public.credit_move(p_ref uuid, p_cafe uuid, p_customer bigint, p_kind text, p_amount bigint, p_note text, p_cash boolean)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_c public.pc_customers; v_bal bigint; v_id bigint; v_drawer boolean := false;
begin
  perform private.pc_assert(p_cafe, 'credit');
  select id into v_id from public.pc_ledger where cafe_id = p_cafe and client_ref = p_ref;
  if v_id is not null then return jsonb_build_object('id', v_id); end if;
  select * into v_c from public.pc_customers where id = p_customer and cafe_id = p_cafe;
  if v_c.id is null then raise exception 'العميل غير موجود'; end if;
  if p_kind not in ('debt', 'payment') then raise exception 'نوع الحركة غير صالح'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'اكتب المبلغ'; end if;
  select coalesce(sum(case when kind = 'debt' then amount else -amount end), 0) into v_bal
    from public.pc_ledger where customer_id = p_customer and voided_at is null;
  if p_kind = 'debt' and not v_c.active then raise exception 'هذا العميل موقوف عن الدَّين'; end if;
  if p_kind = 'debt' and v_c.credit_limit is not null and v_bal + p_amount > v_c.credit_limit then
    raise exception 'يتجاوز سقف الدَّين لهذا العميل (الرصيد الحالي %)', v_bal;
  end if;
  if p_kind = 'payment' and p_amount > v_bal then raise exception 'المبلغ أكبر من الدَّين المتبقي (%)', v_bal; end if;
  insert into public.pc_ledger (cafe_id, customer_id, kind, amount, note, by_name, client_ref)
  values (p_cafe, p_customer, p_kind, p_amount, btrim(coalesce(p_note, '')), coalesce(private.my_name(p_cafe), ''), p_ref)
  returning id into v_id;
  if p_kind = 'payment' and coalesce(p_cash, false) then
    v_drawer := private.drawer_add(p_cafe, 'credit', v_id, p_amount, 'تسديد من ' || v_c.name);
  end if;
  perform private.audit(p_cafe, case when p_kind = 'debt' then 'دَين على عميل' else 'تسديد من عميل' end, v_c.name,
    p_amount::text || case when v_drawer then ' (نقداً في الدرج)' else '' end);
  return jsonb_build_object('id', v_id, 'drawer', v_drawer);
end;
$function$;
revoke all on function public.credit_move(uuid, uuid, bigint, text, bigint, text, boolean) from public, anon;
grant execute on function public.credit_move(uuid, uuid, bigint, text, bigint, text, boolean) to authenticated;

-- إلغاء حركة دَين: إذا دخل السداد إلى الدرج، يخرج من درج الوردية المفتوحة
create or replace function public.credit_void(p_cafe uuid, p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path to '' as $function$
declare v_n text; v_in bigint;
begin
  perform private.pc_assert(p_cafe, 'credit', true);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'اكتب سبب الإلغاء'; end if;
  update public.pc_ledger set voided_at = now(), void_reason = btrim(p_reason)
  where id = p_id and cafe_id = p_cafe and voided_at is null returning (select name from public.pc_customers where id = customer_id) into v_n;
  if v_n is null then raise exception 'الحركة غير موجودة أو ملغاة'; end if;
  select coalesce(sum(amount), 0) into v_in from public.drawer_moves where cafe_id = p_cafe and source = 'credit' and ref_id = p_id;
  if v_in > 0 then perform private.drawer_add(p_cafe, 'credit', p_id, -v_in, 'إلغاء تسديد ' || v_n); end if;
  perform private.audit(p_cafe, 'إلغاء حركة دَين', v_n, btrim(p_reason));
end;
$function$;

-- الطلب المسبق: العربون النقدي يدخل الدرج (الفرق فقط عند التعديل)
create or replace function public.preorder_save(p_cafe uuid, p_id bigint, p jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_id bigint; v_due timestamptz := (p ->> 'due_at')::timestamptz; v_old bigint := 0; v_new bigint := coalesce((p ->> 'deposit')::bigint, 0);
begin
  perform private.pc_assert(p_cafe, 'preorders');
  if v_due is null then raise exception 'حدّد موعد التسليم'; end if;
  if coalesce((p ->> 'delivery')::boolean, false) and char_length(btrim(coalesce(p ->> 'address', ''))) < 3 then raise exception 'اكتب عنوان التوصيل'; end if;
  if p_id is null then
    if v_due < now() - interval '1 hour' then raise exception 'موعد التسليم مضى'; end if;
    insert into public.pc_preorders (cafe_id, customer_name, phone, due_at, delivery, address, recipient, card_message, details, total, deposit, note, created_by_name)
    values (p_cafe, btrim(p ->> 'customer_name'), btrim(coalesce(p ->> 'phone', '')), v_due, coalesce((p ->> 'delivery')::boolean, false),
      btrim(coalesce(p ->> 'address', '')), btrim(coalesce(p ->> 'recipient', '')), btrim(coalesce(p ->> 'card_message', '')),
      btrim(p ->> 'details'), coalesce((p ->> 'total')::bigint, 0), v_new, btrim(coalesce(p ->> 'note', '')),
      coalesce(private.my_name(p_cafe), ''))
    returning id into v_id;
  else
    select deposit into v_old from public.pc_preorders where id = p_id and cafe_id = p_cafe and status in ('new', 'ready') for update;
    update public.pc_preorders set customer_name = btrim(p ->> 'customer_name'), phone = btrim(coalesce(p ->> 'phone', '')), due_at = v_due,
      delivery = coalesce((p ->> 'delivery')::boolean, false), address = btrim(coalesce(p ->> 'address', '')), recipient = btrim(coalesce(p ->> 'recipient', '')),
      card_message = btrim(coalesce(p ->> 'card_message', '')), details = btrim(p ->> 'details'), total = coalesce((p ->> 'total')::bigint, 0),
      deposit = v_new, note = btrim(coalesce(p ->> 'note', ''))
    where id = p_id and cafe_id = p_cafe and status in ('new', 'ready') returning id into v_id;
    if v_id is null then raise exception 'الطلب غير موجود أو أُغلق'; end if;
  end if;
  if coalesce((p ->> 'deposit_cash')::boolean, false) and v_new <> coalesce(v_old, 0) then
    perform private.drawer_add(p_cafe, 'deposit', v_id, v_new - coalesce(v_old, 0), 'عربون ' || btrim(p ->> 'customer_name'));
  end if;
  perform private.audit(p_cafe, case when p_id is null then 'طلب مسبق جديد' else 'تعديل طلب مسبق' end, btrim(p ->> 'customer_name'), '');
  return jsonb_build_object('id', v_id);
end;
$function$;

-- ملخّص الوردية مع «مقبوضات أخرى»
create or replace function private.shift_totals(p_shift bigint)
returns jsonb language sql stable security definer set search_path to '' as $function$
  with s as (select * from public.shifts where id = p_shift),
  o as (select coalesce(sum(total) filter (where pay_method = 'cash'), 0) cash,
               coalesce(sum(total) filter (where pay_method = 'card'), 0) card,
               coalesce(sum(total) filter (where pay_method = 'transfer'), 0) transfer,
               count(*) n
          from public.orders where shift_id = p_shift and status <> 'cancelled' and paid_at is not null),
  e as (select coalesce(sum(amount) filter (where from_drawer), 0) drawer, coalesce(sum(amount), 0) total
          from public.expenses where shift_id = p_shift),
  d as (select coalesce(sum(amount), 0) other_in,
               coalesce(sum(amount) filter (where source = 'credit'), 0) credit_in,
               coalesce(sum(amount) filter (where source = 'deposit'), 0) deposit_in
          from public.drawer_moves where shift_id = p_shift)
  select jsonb_build_object('id', s.id, 'opened_at', s.opened_at, 'opened_by', s.opened_by_name,
      'opening_cash', s.opening_cash, 'closed_at', s.closed_at, 'closed_by', s.closed_by_name,
      'counted_cash', s.counted_cash, 'note', s.note,
      'cash', o.cash, 'card', o.card, 'transfer', o.transfer, 'sales', o.cash + o.card + o.transfer, 'orders', o.n,
      'expenses', e.total, 'drawer_expenses', e.drawer,
      'other_in', d.other_in, 'credit_in', d.credit_in, 'deposit_in', d.deposit_in,
      'expected_cash', coalesce(s.expected_cash, s.opening_cash + o.cash - e.drawer + d.other_in),
      'diff', case when s.closed_at is not null then s.counted_cash - s.expected_cash end)
  from s, o, e, d;
$function$;

-- لا تُستدعى إلا من دوال أخرى
revoke all on function private.drawer_add(uuid, text, bigint, bigint, text) from public, anon, authenticated;
