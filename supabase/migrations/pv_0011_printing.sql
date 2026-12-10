-- =========================================================
-- PrimeView — 0011: الطباعة (ورقة المطبخ + فاتورة 80mm + سجل الطباعة)
-- - على الطلب: وقت طباعة ورقة المطبخ (ticket_at) ووقت طباعة الفاتورة (printed_at).
-- - شكل الفاتورة لكل مقهى (cafes.receipt): الاسم، العنوان، الرقم، العبارات… (المالك والمدير).
-- - سجل الطباعة: كل ورقة بتنبعت للطابعة بتنسجّل، وما حدا بيقدر يعدّلها أو يمسحها.
-- غير مدمّر: أعمدة وجدول ودوال جداد، واستبدال order_json بنفس التوقيع.
-- =========================================================

alter table public.orders add column if not exists ticket_at  timestamptz;
alter table public.orders add column if not exists printed_at timestamptz;
alter table public.cafes  add column if not exists receipt jsonb not null default '{}'::jsonb;

create table if not exists public.print_log (
  id              bigint generated always as identity primary key,
  cafe_id         uuid not null references public.cafes (id) on delete cascade,
  ref             uuid not null,                       -- رقم الورقة من الجهاز (حتى ما تنسجّل مرتين)
  kind            text not null check (kind in ('invoice', 'kitchen', 'shift')),
  order_id        bigint references public.orders (id) on delete set null,
  doc_no          text not null default '' check (char_length(doc_no) <= 40),
  total           bigint,
  copy            integer not null default 1,          -- ١ = أول طبعة، أكتر = إعادة طباعة
  snapshot        jsonb not null,
  printed_by      uuid references auth.users (id) on delete set null,
  printed_by_name text not null default '',
  at              timestamptz not null default now(),
  unique (cafe_id, ref)
);
create index if not exists print_log_cafe_at_idx on public.print_log (cafe_id, at desc);
create index if not exists print_log_order_idx on public.print_log (order_id);
create index if not exists print_log_by_idx on public.print_log (printed_by);
alter table public.print_log enable row level security;
revoke all on public.print_log from anon, authenticated;

-- الطلب مع أصنافه: نفس pv_0009 + أوقات الطباعة
create or replace function private.order_json(p_id bigint, p_private boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'no', o.no, 'kind', o.kind, 'table', o.table_no, 'name', o.customer_name,
      'phone', case when p_private then o.customer_phone else '' end, 'note', o.note, 'source', o.source,
      'status', o.status, 'total', o.total, 'created_at', o.created_at, 'ready_at', o.ready_at,
      'cancel_reason', o.cancel_reason,
      'paid', o.paid_at is not null, 'pay_method', case when p_private then o.pay_method end,
      'ticket_at', case when p_private then o.ticket_at end,
      'printed_at', case when p_private then o.printed_at end,
      'card', case when p_private and o.loyalty_card_id is not null then
                (select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'stamped', o.loyalty_stamped)
                   from public.loyalty_cards c where c.id = o.loyalty_card_id) end,
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'price', l.price, 'qty', l.qty, 'note', l.note) order by l.id), '[]'::jsonb)
                from public.order_lines l where l.order_id = o.id))
  from public.orders o where o.id = p_id;
$$;
revoke all on function private.order_json(bigint, boolean) from public;

-- ---------------------------------------------------------
-- شكل الفاتورة
-- ---------------------------------------------------------
-- لأي موظف بأداة الطلبات أو المطبخ (ليطبع)
create or replace function public.print_settings(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
begin
  return (select jsonb_build_object('role', v_role, 'cafe', c.name, 'receipt', c.receipt) from public.cafes c where c.id = p_cafe);
end;
$$;

-- للمالك والمدير: بيوصل لكل أجهزة المقهى
create or replace function public.print_settings_save(p_cafe uuid, p_receipt jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
begin
  if v_role not in ('owner', 'manager') then raise exception 'شكل الفاتورة للمالك أو المدير'; end if;
  if p_receipt is null or jsonb_typeof(p_receipt) <> 'object' or char_length(p_receipt::text) > 3000 then
    raise exception 'إعدادات الفاتورة غير صالحة';
  end if;
  update public.cafes set receipt = p_receipt where id = p_cafe;
  return p_receipt;
end;
$$;

-- ---------------------------------------------------------
-- تعليم الطلب: انطبعت ورقة المطبخ / انطبعت الفاتورة
-- ---------------------------------------------------------
create or replace function public.order_mark_ticket(p_cafe uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
begin
  update public.orders set ticket_at = coalesce(ticket_at, now()), updated_at = now()
   where id = p_id and cafe_id = p_cafe;
  if not found then raise exception 'الطلب مو موجود'; end if;
  perform private.orders_ping(p_cafe, null, null);
  return private.order_json(p_id, true);
end;
$$;

create or replace function public.order_mark_printed(p_cafe uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, true);
begin
  if v_role = 'kitchen' then raise exception 'الفاتورة من الكاشير'; end if;
  update public.orders set printed_at = coalesce(printed_at, now()), updated_at = now()
   where id = p_id and cafe_id = p_cafe and status <> 'cancelled';
  if not found then raise exception 'الطلب مو موجود أو ملغى'; end if;
  perform private.orders_ping(p_cafe, null, null);
  return private.order_json(p_id, true);
end;
$$;

-- ---------------------------------------------------------
-- سجل الطباعة
-- ---------------------------------------------------------
-- تسجيل ورقة (من الجهاز، حتى لو انطبعت بلا نت وارتفعت بعدين). نفس الـ ref مرتين = مرة وحدة.
create or replace function public.log_print(p_cafe uuid, p_ref uuid, p_kind text, p_order bigint, p_doc_no text,
                                            p_total bigint, p_snapshot jsonb, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
        v_order bigint; v_copy integer; v_at timestamptz := p_at;
begin
  if p_ref is null or p_kind not in ('invoice', 'kitchen', 'shift') then raise exception 'بيانات الطباعة غير صالحة'; end if;
  if v_role = 'kitchen' and p_kind <> 'kitchen' then raise exception 'المطبخ بيطبع ورقة المطبخ بس'; end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' or char_length(p_snapshot::text) > 20000 then
    raise exception 'الورقة كبيرة أو غير صالحة';
  end if;
  if exists (select 1 from public.print_log where cafe_id = p_cafe and ref = p_ref) then return; end if;
  -- الوقت من الجهاز (للطباعة بلا نت)، بس ضمن حدود معقولة
  if v_at is null or v_at > now() + interval '5 minutes' or v_at < now() - interval '7 days' then v_at := now(); end if;
  select id into v_order from public.orders where id = p_order and cafe_id = p_cafe;
  perform pg_advisory_xact_lock(hashtextextended('print:' || p_cafe::text, 0));
  select count(*) + 1 into v_copy from public.print_log
   where cafe_id = p_cafe and kind = p_kind
     and (case when v_order is not null then order_id = v_order else doc_no = left(coalesce(p_doc_no, ''), 40) end);
  insert into public.print_log (cafe_id, ref, kind, order_id, doc_no, total, copy, snapshot, printed_by, printed_by_name, at)
  values (p_cafe, p_ref, p_kind, v_order, left(coalesce(p_doc_no, ''), 40), p_total, v_copy, p_snapshot,
          auth.uid(), private.my_name(p_cafe), v_at)
  on conflict (cafe_id, ref) do nothing;
end;
$$;

-- قراءة السجل: المالك والمدير لأي فترة (لحد ٩٢ يوم)، الكاشير اليوم بس
create or replace function public.print_log_list(p_cafe uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
        v_today date := (now() at time zone 'Asia/Damascus')::date;
        v_from date := coalesce(p_from, v_today); v_to date := coalesce(p_to, v_today);
begin
  if v_role = 'kitchen' then raise exception 'سجل الطباعة للكاشير والإدارة'; end if;
  if v_role = 'cashier' then v_from := v_today; v_to := v_today; end if;
  if v_to < v_from or v_to - v_from > 92 then raise exception 'اختار فترة لحد ٣ شهور'; end if;
  return jsonb_build_object('role', v_role, 'from', v_from, 'to', v_to,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'order_id', x.order_id, 'doc_no', x.doc_no,
                'total', x.total, 'copy', x.copy, 'snapshot', x.snapshot, 'by', x.printed_by_name, 'at', x.at) order by x.at desc, x.id desc)
        from (select * from public.print_log
               where cafe_id = p_cafe
                 and at >= (v_from::timestamp at time zone 'Asia/Damascus')
                 and at <  ((v_to + 1)::timestamp at time zone 'Asia/Damascus')
               order by at desc, id desc limit 1000) x), '[]'::jsonb));
end;
$$;

revoke all on function public.print_settings(uuid), public.print_settings_save(uuid, jsonb),
  public.order_mark_ticket(uuid, bigint), public.order_mark_printed(uuid, bigint),
  public.log_print(uuid, uuid, text, bigint, text, bigint, jsonb, timestamptz),
  public.print_log_list(uuid, date, date) from public, anon;
grant execute on function public.print_settings(uuid), public.print_settings_save(uuid, jsonb),
  public.order_mark_ticket(uuid, bigint), public.order_mark_printed(uuid, bigint),
  public.log_print(uuid, uuid, text, bigint, text, bigint, jsonb, timestamptz),
  public.print_log_list(uuid, date, date) to authenticated;
