-- =========================================================
-- PrimeView — 0012: سجل التتبع + تعديل الطلب + موافقات المالك
-- - سجل التتبع (audit_log): مين عمل شو وإيمتى. بينكتب لحاله من القاعدة، وما حدا بيقدر يعدّله أو يمسحه.
-- - تعديل الطلب (غير المدفوع): الكمية، شيل صنف، الملاحظة، وإضافة صنف من المنيو. المخزون بيتعدّل لحاله.
-- - الكاشير: إلغاء/تعديل الطلب لحاله خلال أول ربع ساعة (إذا ما انقبض وما انطبعت فاتورته وما صار جاهز)،
--   وتعديل/حذف مصروفه لحاله خلال أول ربع ساعة. غير هيك بيبعت «طلب موافقة» للمالك أو المدير.
-- - المالك والمدير: بيعملوها مباشرة، وبيوافقوا أو بيرفضوا طلبات الكاشير.
-- غير مدمّر: جداول ودوال جداد، واستبدال order_set_status و expense_delete بنفس التوقيع.
-- =========================================================

-- ---------------------------------------------------------
-- سجل التتبع
-- ---------------------------------------------------------
create table if not exists public.audit_log (
  id        bigint generated always as identity primary key,
  cafe_id   uuid not null references public.cafes (id) on delete cascade,
  at        timestamptz not null default now(),
  by_user   uuid references auth.users (id) on delete set null,
  by_name   text not null default '',
  by_role   text not null default '',
  action    text not null check (char_length(action) <= 60),
  subject   text not null default '' check (char_length(subject) <= 120),
  details   text not null default '' check (char_length(details) <= 1000)
);
create index if not exists audit_log_cafe_at_idx on public.audit_log (cafe_id, at desc);
create index if not exists audit_log_by_idx on public.audit_log (by_user);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;

create or replace function private.audit(p_cafe uuid, p_action text, p_subject text, p_details text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_via text := coalesce(current_setting('pv.via', true), '');
        v_details text := btrim(coalesce(p_details, ''));
begin
  if v_via <> '' then v_details := btrim(v_details || case when v_details = '' then '' else ' · ' end || v_via); end if;
  insert into public.audit_log (cafe_id, by_user, by_name, by_role, action, subject, details)
  values (p_cafe, auth.uid(), coalesce(private.my_name(p_cafe), ''), coalesce(private.member_role(p_cafe)::text, ''),
          left(p_action, 60), left(coalesce(p_subject, ''), 120), left(v_details, 1000));
end;
$$;

-- أرقام بالفواصل (للنصوص بالسجل)
create or replace function private.fmt_money(p bigint) returns text
language sql immutable set search_path = '' as $$
  select coalesce(to_char(p, 'FM999,999,999,999,990'), '0') || ' ل.س';
$$;

-- الطلبات: إلغاء + تراجع عن دفع
create or replace function private.audit_orders() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform private.audit(new.cafe_id, 'إلغاء طلب', 'طلب #' || new.no,
      private.fmt_money(new.total) || case when old.paid_at is not null then ' · كان مدفوع' else '' end
      || case when new.cancel_reason <> '' then ' · السبب: ' || new.cancel_reason else '' end);
  end if;
  if old.paid_at is not null and new.paid_at is null and new.status <> 'cancelled' then
    perform private.audit(new.cafe_id, 'تراجع عن دفع', 'طلب #' || new.no, private.fmt_money(new.total));
  end if;
  return new;
end;
$$;
create or replace trigger audit_orders after update of status, paid_at on public.orders
  for each row execute function private.audit_orders();

-- المصاريف
create or replace function private.audit_expenses() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(new.cafe_id, 'مصروف', new.category, private.fmt_money(new.amount)
      || case when new.from_drawer then ' · من الدرج' else '' end || case when new.note <> '' then ' · ' || new.note else '' end);
  elsif tg_op = 'UPDATE' then
    if new.amount = old.amount and new.category = old.category and new.note = old.note then return new; end if;
    perform private.audit(new.cafe_id, 'تعديل مصروف', old.category,
      concat_ws(' · ',
        case when new.amount <> old.amount then 'المبلغ: ' || private.fmt_money(old.amount) || ' ← ' || private.fmt_money(new.amount) end,
        case when new.category <> old.category then 'النوع: ' || old.category || ' ← ' || new.category end,
        case when new.note <> old.note then 'الملاحظة: ' || new.note end));
  else
    perform private.audit(old.cafe_id, 'حذف مصروف', old.category, private.fmt_money(old.amount)
      || case when old.note <> '' then ' · ' || old.note else '' end);
    return old;
  end if;
  return new;
end;
$$;
create or replace trigger audit_expenses after insert or update or delete on public.expenses
  for each row execute function private.audit_expenses();

-- الورديات
create or replace function private.audit_shifts() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(new.cafe_id, 'فتح وردية', 'وردية ' || new.id, 'رصيد البداية ' || private.fmt_money(new.opening_cash));
  elsif new.closed_at is not null and old.closed_at is null then
    perform private.audit(new.cafe_id, 'إغلاق وردية', 'وردية ' || new.id,
      'المفروض ' || private.fmt_money(new.expected_cash) || ' · المعدود ' || private.fmt_money(new.counted_cash)
      || case when new.counted_cash - new.expected_cash > 0 then ' · زيادة ' || private.fmt_money(new.counted_cash - new.expected_cash)
              when new.counted_cash - new.expected_cash < 0 then ' · نقص ' || private.fmt_money(new.expected_cash - new.counted_cash)
              else ' · مضبوط' end);
  end if;
  return new;
end;
$$;
create or replace trigger audit_shifts after insert or update of closed_at on public.shifts
  for each row execute function private.audit_shifts();

-- الموظفين
create or replace function private.audit_members() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_role jsonb := '{"owner":"المالك","manager":"مدير","cashier":"كاشير","kitchen":"مطبخ"}';
begin
  if tg_op = 'INSERT' then
    perform private.audit(new.cafe_id, 'موظف جديد', coalesce(nullif(new.name, ''), 'موظف'), v_role->>new.role::text);
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role or new.name is distinct from old.name then
      perform private.audit(new.cafe_id, 'تعديل موظف', coalesce(nullif(old.name, ''), 'موظف'),
        concat_ws(' · ', case when new.name is distinct from old.name then 'الاسم: ' || new.name end,
                         case when new.role is distinct from old.role then 'الدور: ' || (v_role->>old.role::text) || ' ← ' || (v_role->>new.role::text) end));
    end if;
  else
    -- المقهى نفسه انمسح: ما في شي نسجّله
    if exists (select 1 from public.cafes where id = old.cafe_id) then
      perform private.audit(old.cafe_id, 'شيل موظف', coalesce(nullif(old.name, ''), 'موظف'), v_role->>old.role::text);
    end if;
    return old;
  end if;
  return new;
end;
$$;
create or replace trigger audit_members after insert or update or delete on public.cafe_members
  for each row execute function private.audit_members();

-- بطاقة الولاء: الأختام اليدوية والمكافآت
create or replace function private.audit_loyalty() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_card text;
begin
  select coalesce(nullif(name, ''), phone) into v_card from public.loyalty_cards where id = new.card_id;
  perform private.audit(new.cafe_id, case when new.kind = 'redeem' then 'مكافأة ولاء' else 'أختام يدوية' end, coalesce(v_card, ''),
    case when new.kind = 'adjust' then (case when new.delta > 0 then '+' else '' end) || new.delta || ' ختم' else '' end
    || case when new.note <> '' then ' · ' || new.note else '' end);
  return new;
end;
$$;
create or replace trigger audit_loyalty after insert on public.loyalty_moves
  for each row when (new.kind in ('adjust', 'redeem')) execute function private.audit_loyalty();

revoke all on function private.audit(uuid, text, text, text), private.fmt_money(bigint), private.audit_orders(),
  private.audit_expenses(), private.audit_shifts(), private.audit_members(), private.audit_loyalty() from public;

-- الطلب مع أصنافه: نفس pv_0011 + رقم السطر (لتعديل الطلب)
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
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'price', l.price, 'qty', l.qty, 'note', l.note) order by l.id), '[]'::jsonb)
                from public.order_lines l where l.order_id = o.id))
  from public.orders o where o.id = p_id;
$$;
revoke all on function private.order_json(bigint, boolean) from public;

-- ---------------------------------------------------------
-- قواعد «لحاله أو بموافقة»
-- ---------------------------------------------------------
-- الكاشير بيلغي/بيعدّل الطلب لحاله: خلال ربع ساعة، ما انقبض، ما انطبعت فاتورته، ولسا ما صار جاهز
create or replace function private.order_direct(o public.orders) returns boolean
language sql stable set search_path = '' as $$
  select o.paid_at is null and o.printed_at is null and o.status in ('new', 'preparing')
     and o.created_at > now() - interval '15 minutes';
$$;
-- الكاشير بيعدّل/بيحذف مصروفه هو لحاله خلال ربع ساعة
create or replace function private.expense_direct(e public.expenses) returns boolean
language sql stable set search_path = '' as $$
  select e.created_by = auth.uid() and e.created_at > now() - interval '15 minutes';
$$;
revoke all on function private.order_direct(public.orders), private.expense_direct(public.expenses) from public;

-- ---------------------------------------------------------
-- حالة الطلب (نفس pv_0007 + قاعدة الكاشير + المالك بيلغي طلب مسلّم)
-- ---------------------------------------------------------
create or replace function private.order_status_core(p_cafe uuid, p_id bigint, p_status text, p_reason text, p_role public.cafe_role)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_o public.orders; v_to public.order_status; v_boss boolean := p_role in ('owner', 'manager');
begin
  if p_status not in ('new', 'preparing', 'ready', 'done', 'cancelled') then raise exception 'حالة غير صالحة'; end if;
  v_to := p_status::public.order_status;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب مو موجود'; end if;
  if v_o.status = v_to then return private.order_json(v_o.id, true); end if;
  if p_role = 'kitchen' and v_to not in ('preparing', 'ready') then raise exception 'المطبخ بيحضّر بس. التسليم والإلغاء من الكاشير'; end if;
  if v_to in ('done', 'cancelled') and not private.has_module(p_cafe, 'orders') then raise exception 'التسليم والإلغاء من شاشة الطلبات'; end if;
  if v_to = 'cancelled' and not v_boss and not private.order_direct(v_o) then
    raise exception 'إلغاء هالطلب بدو موافقة المالك أو المدير. ابعتلهم طلب إلغاء مع السبب';
  end if;
  if not (
       (v_o.status = 'new'       and v_to in ('preparing', 'ready', 'done', 'cancelled'))
    or (v_o.status = 'preparing' and v_to in ('ready', 'done', 'cancelled', 'new'))
    or (v_o.status = 'ready'     and v_to in ('done', 'preparing', 'cancelled'))
    or (v_o.status = 'done'      and (v_to = 'ready' or (v_to = 'cancelled' and v_boss)))) then
    raise exception 'ما بيصير ينتقل الطلب لهالحالة';
  end if;
  if v_to = 'cancelled' and char_length(btrim(coalesce(p_reason, ''))) > 120 then raise exception 'سبب الإلغاء طويل'; end if;
  if v_to = 'cancelled' and not private.order_direct(v_o) and char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'اكتب سبب الإلغاء';
  end if;
  update public.orders set status = v_to, updated_at = now(),
    ready_at = case when v_to = 'ready' then now() when v_to in ('new', 'preparing') then null else ready_at end,
    cancel_reason = case when v_to = 'cancelled' then btrim(coalesce(p_reason, '')) else '' end
  where id = v_o.id;
  perform private.orders_ping(p_cafe, v_o.token, v_to);
  return private.order_json(v_o.id, true);
end;
$$;

create or replace function public.order_set_status(p_cafe uuid, p_id bigint, p_status text, p_reason text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
begin
  return private.order_status_core(p_cafe, p_id, p_status, p_reason, v_role);
end;
$$;

-- ---------------------------------------------------------
-- تعديل الطلب
-- p_ops = {"lines":[{"id":سطر,"qty":0..50,"note":"..."}], "add":[{"item":صنف,"qty":1..50,"note":"..."}]}
-- qty = 0 يعني شيل السطر. p_apply = false: بيفحص وبيرجّع الملخص بلا ما يغيّر شي (لطلب الموافقة).
-- ---------------------------------------------------------
create or replace function private.inv_line_delta(p_cafe uuid, p_order bigint, p_item bigint, p_delta integer, p_no integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if p_item is null or p_delta = 0 or not private.inv_on(p_cafe) then return; end if;
  for r in select rc.material_id, rc.qty * abs(p_delta) as q, m.cost from public.inv_recipes rc
             join public.inv_materials m on m.id = rc.material_id where rc.item_id = p_item loop
    if p_delta > 0 then
      perform private.inv_move(p_cafe, r.material_id, 'sale', -r.q, r.q * r.cost, p_order, 'تعديل الطلب #' || p_no);
    else
      perform private.inv_move(p_cafe, r.material_id, 'cancel', r.q, r.q * r.cost, p_order, 'تعديل الطلب #' || p_no);
    end if;
  end loop;
end;
$$;

create or replace function private.order_edit_core(p_cafe uuid, p_id bigint, p_ops jsonb, p_apply boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_o public.orders; r record; l public.order_lines; i public.menu_items;
        v_parts text[] := '{}'; v_total bigint; v_count integer; v_qty integer; v_note text; v_seen bigint[] := '{}';
        v_lines jsonb := coalesce(p_ops->'lines', '[]'::jsonb); v_add jsonb := coalesce(p_ops->'add', '[]'::jsonb);
begin
  if p_ops is null or jsonb_typeof(p_ops) <> 'object' or jsonb_typeof(v_lines) <> 'array' or jsonb_typeof(v_add) <> 'array'
     or jsonb_array_length(v_lines) + jsonb_array_length(v_add) = 0 or jsonb_array_length(v_lines) + jsonb_array_length(v_add) > 40 then
    raise exception 'التعديل غير صالح';
  end if;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب مو موجود'; end if;
  if v_o.status = 'cancelled' then raise exception 'الطلب ملغى'; end if;
  if v_o.paid_at is not null then raise exception 'الطلب مدفوع: لازم المالك أو المدير يتراجع عن الدفع أول، وبعدين بيتعدّل'; end if;
  v_total := v_o.total;

  for r in select e from jsonb_array_elements(v_lines) e loop
    if jsonb_typeof(r.e) <> 'object' or coalesce(r.e->>'id', '') !~ '^[0-9]{1,15}$'
       or (r.e ? 'qty' and coalesce(r.e->>'qty', '') !~ '^[0-9]{1,2}$')
       or (r.e ? 'note' and char_length(coalesce(r.e->>'note', '')) > 200) then
      raise exception 'التعديل غير صالح';
    end if;
    select * into l from public.order_lines where id = (r.e->>'id')::bigint and order_id = v_o.id;
    if l.id is null then raise exception 'في صنف ما عاد موجود بالطلب. حدّث الصفحة'; end if;
    if l.id = any (v_seen) then raise exception 'التعديل غير صالح'; end if;
    v_seen := v_seen || l.id;
    v_qty := coalesce((r.e->>'qty')::int, l.qty);
    v_note := coalesce(btrim(r.e->>'note'), l.note);
    if v_qty > 50 then raise exception 'الكمية لحد 50'; end if;
    if v_qty = 0 then
      v_parts := v_parts || ('شيل ' || l.name);
    else
      if v_qty <> l.qty then v_parts := v_parts || (l.name || ': ' || l.qty || ' ← ' || v_qty); end if;
      if v_note <> l.note then v_parts := v_parts || ('ملاحظة ' || l.name || ': ' || case when v_note = '' then 'بلا' else v_note end); end if;
    end if;
    v_total := v_total + l.price::bigint * (v_qty - l.qty);
    if p_apply then
      perform private.inv_line_delta(p_cafe, v_o.id, l.item_id, v_qty - l.qty, v_o.no);
      if v_qty = 0 then delete from public.order_lines where id = l.id;
      else update public.order_lines set qty = v_qty, note = v_note where id = l.id; end if;
    end if;
  end loop;

  for r in select e from jsonb_array_elements(v_add) e loop
    if jsonb_typeof(r.e) <> 'object' or coalesce(r.e->>'item', '') !~ '^[0-9]{1,15}$'
       or coalesce(r.e->>'qty', '') !~ '^[0-9]{1,2}$' or (r.e->>'qty')::int not between 1 and 50
       or char_length(coalesce(r.e->>'note', '')) > 200 then
      raise exception 'التعديل غير صالح';
    end if;
    select * into i from public.menu_items where id = (r.e->>'item')::bigint and cafe_id = p_cafe;
    if i.id is null then raise exception 'في صنف ما عاد موجود بالمنيو. حدّث الصفحة'; end if;
    if not i.available then raise exception '«%» نفد هلق', i.name; end if;
    v_parts := v_parts || ('+ ' || (r.e->>'qty') || '× ' || i.name);
    v_total := v_total + i.price::bigint * (r.e->>'qty')::int;
    if p_apply then
      insert into public.order_lines (order_id, item_id, name, price, qty, note)
      values (v_o.id, i.id, i.name, i.price, (r.e->>'qty')::int, left(btrim(coalesce(r.e->>'note', '')), 200));
    end if;
  end loop;

  if cardinality(v_parts) = 0 then raise exception 'ما غيّرت شي'; end if;
  if p_apply then
    select count(*), coalesce(sum(price::bigint * qty), 0) into v_count, v_total from public.order_lines where order_id = v_o.id;
    if v_count = 0 then raise exception 'ما بيصير الطلب يضل فاضي. ألغيه بدل هيك'; end if;
    if v_count > 30 then raise exception 'الطلب كبير كتير (أكتر من 30 صنف)'; end if;
    -- انعدّل: ورقة المطبخ القديمة ما عادت صحيحة، فبترجع «ما انطبعت» لتنطبع ورقة جديدة
    update public.orders set total = v_total, ticket_at = null, updated_at = now() where id = v_o.id;
    perform private.orders_ping(p_cafe, v_o.token, v_o.status);
  end if;
  return jsonb_build_object('summary', left(array_to_string(v_parts, ' · '), 480), 'old_total', v_o.total, 'new_total', v_total, 'no', v_o.no);
end;
$$;

create or replace function public.order_edit(p_cafe uuid, p_id bigint, p_ops jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, true); v_o public.orders; v_res jsonb;
begin
  if v_role = 'kitchen' then raise exception 'تعديل الطلب من الكاشير'; end if;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe;
  if v_o.id is null then raise exception 'الطلب مو موجود'; end if;
  if v_role not in ('owner', 'manager') and not private.order_direct(v_o) then
    raise exception 'تعديل هالطلب بدو موافقة المالك أو المدير. ابعتلهم طلب تعديل مع السبب';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) > 200 then raise exception 'السبب طويل'; end if;
  v_res := private.order_edit_core(p_cafe, p_id, p_ops, true);
  perform private.audit(p_cafe, 'تعديل طلب', 'طلب #' || v_o.no,
    (v_res->>'summary') || ' · الإجمالي ' || private.fmt_money((v_res->>'old_total')::bigint) || ' ← ' || private.fmt_money((v_res->>'new_total')::bigint)
    || case when btrim(coalesce(p_reason, '')) <> '' then ' · السبب: ' || btrim(p_reason) else '' end);
  return private.order_json(p_id, true);
end;
$$;

-- ---------------------------------------------------------
-- المصاريف: تعديل + حذف (نفس قواعد pv_0007 + قاعدة الكاشير)
-- ---------------------------------------------------------
create or replace function private.expense_edit_core(p_cafe uuid, p_id bigint, p_amount bigint, p_category text, p_note text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_e public.expenses;
begin
  select * into v_e from public.expenses where id = p_id and cafe_id = p_cafe for update;
  if v_e.id is null then raise exception 'المصروف مو موجود'; end if;
  if p_amount is null or p_amount not between 1 and 1000000000000 then raise exception 'اكتب المبلغ'; end if;
  if char_length(btrim(coalesce(p_category, ''))) not between 1 and 40 then raise exception 'اختار نوع المصروف'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'الملاحظة طويلة'; end if;
  if p_amount <> v_e.amount and v_e.from_drawer and v_e.shift_id is not null
     and exists (select 1 from public.shifts where id = v_e.shift_id and closed_at is not null) then
    raise exception 'وردية هالمصروف تسكّرت: ما بيصير يتغيّر مبلغه (بيغيّر حساب الدرج)';
  end if;
  if p_amount = v_e.amount and btrim(p_category) = v_e.category and btrim(coalesce(p_note, '')) = v_e.note then
    raise exception 'ما غيّرت شي';
  end if;
  update public.expenses set amount = p_amount, category = btrim(p_category), note = btrim(coalesce(p_note, '')) where id = v_e.id;
  perform private.orders_ping(p_cafe, null, null);
end;
$$;

create or replace function private.expense_delete_core(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_e public.expenses;
begin
  select * into v_e from public.expenses where id = p_id and cafe_id = p_cafe for update;
  if v_e.id is null then raise exception 'المصروف مو موجود'; end if;
  -- مصروف الدرج بوردية مسكّرة ما بينحذف (بيغيّر حساب الدرج)، أما المصروف من برّا الدرج فعادي
  if v_e.from_drawer and v_e.shift_id is not null and exists (select 1 from public.shifts where id = v_e.shift_id and closed_at is not null) then
    raise exception 'وردية هالمصروف تسكّرت، ما بيصير ينحذف';
  end if;
  delete from public.expenses where id = v_e.id;
  perform private.orders_ping(p_cafe, null, null);
end;
$$;

create or replace function public.expense_edit(p_cafe uuid, p_id bigint, p_amount bigint, p_category text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.acc_assert(p_cafe); v_e public.expenses;
begin
  select * into v_e from public.expenses where id = p_id and cafe_id = p_cafe;
  if v_e.id is null then raise exception 'المصروف مو موجود'; end if;
  if v_role not in ('owner', 'manager') and not private.expense_direct(v_e) then
    raise exception 'تعديل هالمصروف بدو موافقة المالك أو المدير. ابعتلهم طلب تعديل مع السبب';
  end if;
  perform private.expense_edit_core(p_cafe, p_id, p_amount, p_category, p_note);
end;
$$;

create or replace function public.expense_delete(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.acc_assert(p_cafe); v_e public.expenses;
begin
  select * into v_e from public.expenses where id = p_id and cafe_id = p_cafe;
  if v_e.id is null then raise exception 'المصروف مو موجود'; end if;
  if v_role not in ('owner', 'manager') and not private.expense_direct(v_e) then
    raise exception 'حذف هالمصروف بدو موافقة المالك أو المدير. ابعتلهم طلب حذف مع السبب';
  end if;
  perform private.expense_delete_core(p_cafe, p_id);
end;
$$;

-- ---------------------------------------------------------
-- طلبات الموافقة
-- ---------------------------------------------------------
create table if not exists public.approval_requests (
  id                bigint generated always as identity primary key,
  cafe_id           uuid not null references public.cafes (id) on delete cascade,
  kind              text not null check (kind in ('order_cancel', 'order_edit', 'expense_edit', 'expense_delete')),
  order_id          bigint references public.orders (id) on delete set null,
  expense_id        bigint references public.expenses (id) on delete set null,
  subject           text not null default '' check (char_length(subject) <= 120),
  payload           jsonb not null default '{}'::jsonb,
  summary           text not null default '' check (char_length(summary) <= 600),
  reason            text not null check (char_length(reason) between 3 and 200),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  requested_by      uuid references auth.users (id) on delete set null,
  requested_by_name text not null default '',
  created_at        timestamptz not null default now(),
  decided_by        uuid references auth.users (id) on delete set null,
  decided_by_name   text not null default '',
  decided_at        timestamptz,
  decide_note       text not null default '' check (char_length(decide_note) <= 200)
);
create index if not exists approval_requests_cafe_idx on public.approval_requests (cafe_id, status, created_at desc);
create index if not exists approval_requests_order_idx on public.approval_requests (order_id);
create index if not exists approval_requests_expense_idx on public.approval_requests (expense_id);
create index if not exists approval_requests_req_idx on public.approval_requests (requested_by);
create index if not exists approval_requests_dec_idx on public.approval_requests (decided_by);
alter table public.approval_requests enable row level security;
revoke all on public.approval_requests from anon, authenticated;

create or replace function private.request_json(r public.approval_requests) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'kind', r.kind, 'order_id', r.order_id, 'expense_id', r.expense_id, 'subject', r.subject,
    'summary', r.summary, 'reason', r.reason, 'status', r.status, 'by', r.requested_by_name, 'mine', r.requested_by = auth.uid(),
    'at', r.created_at, 'decided_by', r.decided_by_name, 'decided_at', r.decided_at, 'decide_note', r.decide_note,
    'order', case when r.order_id is not null then private.order_json(r.order_id, true) end,
    'expense', (select jsonb_build_object('id', e.id, 'amount', e.amount, 'category', e.category, 'note', e.note, 'from_drawer', e.from_drawer, 'at', e.created_at, 'by', e.created_by_name)
                  from public.expenses e where e.id = r.expense_id));
$$;

-- طلب موافقة (الكاشير). المالك والمدير بيعملوها مباشرة.
create or replace function public.request_create(p_cafe uuid, p_kind text, p_target bigint, p_payload jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
        v_o public.orders; v_e public.expenses; v_subject text; v_summary text; v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
        v_res jsonb; v_r public.approval_requests;
begin
  if v_role is null then raise exception 'ما عندك صلاحية على هالمقهى'; end if;
  if v_role = 'kitchen' then raise exception 'الطلبات من الكاشير'; end if;
  if v_role in ('owner', 'manager') then raise exception 'إنت بتقدر تعملها مباشرة بلا موافقة'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 200 then raise exception 'اكتب السبب (3 أحرف على الأقل)'; end if;
  if jsonb_typeof(v_payload) <> 'object' or char_length(v_payload::text) > 6000 then raise exception 'الطلب غير صالح'; end if;

  if p_kind in ('order_cancel', 'order_edit') then
    perform private.orders_assert_staff(p_cafe, true);
    select * into v_o from public.orders where id = p_target and cafe_id = p_cafe;
    if v_o.id is null then raise exception 'الطلب مو موجود'; end if;
    if v_o.status = 'cancelled' then raise exception 'الطلب ملغى من قبل'; end if;
    if exists (select 1 from public.approval_requests where cafe_id = p_cafe and order_id = v_o.id and status = 'pending') then
      raise exception 'في طلب موافقة لسا ناطر على هالطلب';
    end if;
    v_subject := 'طلب #' || v_o.no;
    if p_kind = 'order_cancel' then
      v_payload := '{}'::jsonb;
      v_summary := 'إلغاء الطلب (' || private.fmt_money(v_o.total) || case when v_o.paid_at is not null then '، مدفوع' else '' end || ')';
    else
      v_payload := jsonb_build_object('lines', coalesce(v_payload->'lines', '[]'::jsonb), 'add', coalesce(v_payload->'add', '[]'::jsonb));
      v_res := private.order_edit_core(p_cafe, v_o.id, v_payload, false);   -- فحص بلا تطبيق
      v_summary := (v_res->>'summary') || ' · الإجمالي ' || private.fmt_money((v_res->>'old_total')::bigint) || ' ← ' || private.fmt_money((v_res->>'new_total')::bigint);
    end if;
  elsif p_kind in ('expense_edit', 'expense_delete') then
    perform private.acc_assert(p_cafe);
    select * into v_e from public.expenses where id = p_target and cafe_id = p_cafe;
    if v_e.id is null then raise exception 'المصروف مو موجود'; end if;
    if exists (select 1 from public.approval_requests where cafe_id = p_cafe and expense_id = v_e.id and status = 'pending') then
      raise exception 'في طلب موافقة لسا ناطر على هالمصروف';
    end if;
    v_subject := v_e.category || ' · ' || private.fmt_money(v_e.amount);
    if p_kind = 'expense_delete' then
      v_payload := '{}'::jsonb;
      v_summary := 'حذف المصروف';
    else
      if coalesce(v_payload->>'amount', '') !~ '^[0-9]{1,13}$' then raise exception 'اكتب المبلغ'; end if;
      v_payload := jsonb_build_object('amount', (v_payload->>'amount')::bigint, 'category', left(btrim(coalesce(v_payload->>'category', '')), 40),
                                      'note', left(btrim(coalesce(v_payload->>'note', '')), 200));
      if (v_payload->>'amount')::bigint = v_e.amount and v_payload->>'category' = v_e.category and v_payload->>'note' = v_e.note then
        raise exception 'ما غيّرت شي';
      end if;
      if char_length(v_payload->>'category') = 0 then raise exception 'اختار نوع المصروف'; end if;
      v_summary := concat_ws(' · ',
        case when (v_payload->>'amount')::bigint <> v_e.amount then 'المبلغ: ' || private.fmt_money(v_e.amount) || ' ← ' || private.fmt_money((v_payload->>'amount')::bigint) end,
        case when v_payload->>'category' <> v_e.category then 'النوع: ' || v_e.category || ' ← ' || (v_payload->>'category') end,
        case when v_payload->>'note' <> v_e.note then 'الملاحظة: ' || (v_payload->>'note') end);
    end if;
  else
    raise exception 'نوع الطلب غير صالح';
  end if;

  insert into public.approval_requests (cafe_id, kind, order_id, expense_id, subject, payload, summary, reason, requested_by, requested_by_name)
  values (p_cafe, p_kind, v_o.id, v_e.id, left(v_subject, 120), v_payload, left(v_summary, 600), btrim(p_reason), auth.uid(), private.my_name(p_cafe))
  returning * into v_r;
  perform private.audit(p_cafe, 'طلب موافقة', v_subject, v_summary || ' · السبب: ' || btrim(p_reason));
  perform private.orders_ping(p_cafe, null, null);
  return private.request_json(v_r);
end;
$$;

-- القائمة: المالك والمدير كل الطلبات، الكاشير طلباته هو. pending = الناطرة بس، غير هيك آخر ٧ أيام
create or replace function public.requests_list(p_cafe uuid, p_pending_only boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
begin
  if v_role is null then raise exception 'ما عندك صلاحية على هالمقهى'; end if;
  if v_role = 'kitchen' then raise exception 'الموافقات للكاشير والإدارة'; end if;
  return jsonb_build_object('role', v_role,
    'pending', (select count(*) from public.approval_requests where cafe_id = p_cafe and status = 'pending'
                  and (v_role in ('owner', 'manager') or requested_by = auth.uid())),
    'rows', coalesce((select jsonb_agg(private.request_json(r) order by (r.status = 'pending') desc, r.created_at desc)
      from (select * from public.approval_requests
             where cafe_id = p_cafe and (v_role in ('owner', 'manager') or requested_by = auth.uid())
               and (status = 'pending' or (not coalesce(p_pending_only, false) and created_at > now() - interval '7 days'))
             order by created_at desc limit 200) r), '[]'::jsonb));
end;
$$;

-- قرار المالك أو المدير. الموافقة بتطبّق التغيير فوراً (وإذا ما عاد ينفع، بيطلع السبب وما بيتغيّر شي)
create or replace function public.request_decide(p_cafe uuid, p_id bigint, p_approve boolean, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe); v_r public.approval_requests;
begin
  if v_role is null or v_role not in ('owner', 'manager') then raise exception 'الموافقة للمالك أو المدير'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'الملاحظة طويلة'; end if;
  select * into v_r from public.approval_requests where id = p_id and cafe_id = p_cafe for update;
  if v_r.id is null then raise exception 'الطلب مو موجود'; end if;
  if v_r.status <> 'pending' then raise exception 'هالطلب انحسم من قبل'; end if;
  if coalesce(p_approve, false) then
    perform set_config('pv.via', 'بموافقة على طلب ' || coalesce(nullif(v_r.requested_by_name, ''), 'موظف')
      || case when v_r.kind = 'order_cancel' then '' else ' · السبب: ' || v_r.reason end, true);
    if v_r.kind = 'order_cancel' then
      if v_r.order_id is null then raise exception 'الطلب ما عاد موجود'; end if;
      perform private.order_status_core(p_cafe, v_r.order_id, 'cancelled', v_r.reason, v_role);
    elsif v_r.kind = 'order_edit' then
      if v_r.order_id is null then raise exception 'الطلب ما عاد موجود'; end if;
      perform private.orders_assert_staff(p_cafe, true);
      declare v_res jsonb;
      begin
        v_res := private.order_edit_core(p_cafe, v_r.order_id, v_r.payload, true);
        perform set_config('pv.via', '', true);
        perform private.audit(p_cafe, 'تعديل طلب', v_r.subject,
          (v_res->>'summary') || ' · الإجمالي ' || private.fmt_money((v_res->>'old_total')::bigint) || ' ← ' || private.fmt_money((v_res->>'new_total')::bigint)
          || ' · بموافقة على طلب ' || coalesce(nullif(v_r.requested_by_name, ''), 'موظف') || ' · السبب: ' || v_r.reason);
      end;
    elsif v_r.kind = 'expense_edit' then
      if v_r.expense_id is null then raise exception 'المصروف ما عاد موجود'; end if;
      perform private.acc_assert(p_cafe);
      perform private.expense_edit_core(p_cafe, v_r.expense_id, (v_r.payload->>'amount')::bigint, v_r.payload->>'category', v_r.payload->>'note');
    elsif v_r.kind = 'expense_delete' then
      if v_r.expense_id is null then raise exception 'المصروف ما عاد موجود'; end if;
      perform private.acc_assert(p_cafe);
      perform private.expense_delete_core(p_cafe, v_r.expense_id);
    end if;
    perform set_config('pv.via', '', true);
  end if;
  update public.approval_requests set status = case when coalesce(p_approve, false) then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_by_name = private.my_name(p_cafe), decided_at = now(), decide_note = btrim(coalesce(p_note, ''))
   where id = v_r.id returning * into v_r;
  perform private.audit(p_cafe, case when v_r.status = 'approved' then 'موافقة' else 'رفض طلب' end, v_r.subject,
    v_r.summary || ' · طلب ' || coalesce(nullif(v_r.requested_by_name, ''), 'موظف')
    || case when v_r.decide_note <> '' then ' · ملاحظة: ' || v_r.decide_note else '' end);
  perform private.orders_ping(p_cafe, null, null);
  return private.request_json(v_r);
end;
$$;

-- الكاشير بيسحب طلبه قبل القرار
create or replace function public.request_withdraw(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r public.approval_requests;
begin
  if private.member_role(p_cafe) is null then raise exception 'ما عندك صلاحية على هالمقهى'; end if;
  select * into v_r from public.approval_requests where id = p_id and cafe_id = p_cafe for update;
  if v_r.id is null or v_r.requested_by is distinct from auth.uid() then raise exception 'الطلب مو موجود'; end if;
  if v_r.status <> 'pending' then raise exception 'هالطلب انحسم من قبل'; end if;
  update public.approval_requests set status = 'withdrawn', decided_at = now() where id = v_r.id;
  perform private.audit(p_cafe, 'سحب طلب موافقة', v_r.subject, v_r.summary);
  perform private.orders_ping(p_cafe, null, null);
end;
$$;

-- سجل التتبع (المالك والمدير): لحد ٣١ يوم بالمرة
create or replace function public.audit_list(p_cafe uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
        v_today date := (now() at time zone 'Asia/Damascus')::date;
        v_from date := coalesce(p_from, v_today); v_to date := coalesce(p_to, v_today);
begin
  if v_role is null or v_role not in ('owner', 'manager') then raise exception 'سجل التتبع للمالك أو المدير'; end if;
  if v_to < v_from or v_to - v_from > 31 then raise exception 'اختار فترة لحد شهر'; end if;
  return jsonb_build_object('from', v_from, 'to', v_to,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'at', x.at, 'by', x.by_name, 'role', x.by_role,
                'action', x.action, 'subject', x.subject, 'details', x.details) order by x.at desc, x.id desc)
      from (select * from public.audit_log
             where cafe_id = p_cafe
               and at >= (v_from::timestamp at time zone 'Asia/Damascus')
               and at <  ((v_to + 1)::timestamp at time zone 'Asia/Damascus')
             order by at desc, id desc limit 2000) x), '[]'::jsonb));
end;
$$;

revoke all on function private.order_status_core(uuid, bigint, text, text, public.cafe_role),
  private.inv_line_delta(uuid, bigint, bigint, integer, integer), private.order_edit_core(uuid, bigint, jsonb, boolean),
  private.expense_edit_core(uuid, bigint, bigint, text, text), private.expense_delete_core(uuid, bigint),
  private.request_json(public.approval_requests) from public;
revoke all on function public.order_set_status(uuid, bigint, text, text), public.order_edit(uuid, bigint, jsonb, text),
  public.expense_edit(uuid, bigint, bigint, text, text), public.expense_delete(uuid, bigint),
  public.request_create(uuid, text, bigint, jsonb, text), public.requests_list(uuid, boolean),
  public.request_decide(uuid, bigint, boolean, text), public.request_withdraw(uuid, bigint),
  public.audit_list(uuid, date, date) from public, anon;
grant execute on function public.order_set_status(uuid, bigint, text, text), public.order_edit(uuid, bigint, jsonb, text),
  public.expense_edit(uuid, bigint, bigint, text, text), public.expense_delete(uuid, bigint),
  public.request_create(uuid, text, bigint, jsonb, text), public.requests_list(uuid, boolean),
  public.request_decide(uuid, bigint, boolean, text), public.request_withdraw(uuid, bigint),
  public.audit_list(uuid, date, date) to authenticated;
