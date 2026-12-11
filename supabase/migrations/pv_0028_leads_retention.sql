-- =========================================================
-- pv_0028: مسح اسم ورقم من طلب باقة من حاسبة موقع PrimeView بعد سنة (قرار المالك)
-- يبقى الطلب نفسه (الباقة والمبلغ والحالة) للإحصاء، ويُمسح: الاسم، الرقم، الملاحظة، اسم النشاط.
-- القيود كانت تمنع القيمة الفارغة، فنسمح بها (الفارغ = حُذف بعد سنة فقط، والإدخال الجديد ما زال يمرّ بالتحقق في pv_submit_order).
-- =========================================================

alter table public.pv_orders drop constraint if exists pv_orders_name_check;
alter table public.pv_orders add constraint pv_orders_name_check
  check (name = '' or char_length(name) between 2 and 80);
alter table public.pv_orders drop constraint if exists pv_orders_phone_check;
alter table public.pv_orders add constraint pv_orders_phone_check
  check (phone = '' or char_length(phone) between 7 and 30);

create or replace function private.privacy_retention()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orders int;
  v_pins int;
  v_cards int;
  v_leads int;
begin
  -- ١) طلبات المقاهي: بيانات الزبون بعد سنة
  update public.orders
     set customer_name = '', customer_phone = '', note = ''
   where created_at < now() - interval '1 year'
     and (customer_name <> '' or customer_phone <> '' or note <> '');
  get diagnostics v_orders = row_count;

  -- ٢) عنوان IP لمحاولات الدخول بالرمز بعد يوم
  update public.pin_attempts
     set ip = ''
   where at < now() - interval '1 day'
     and ip <> '';
  get diagnostics v_pins = row_count;

  -- ٣) بطاقات الولاء غير المستعملة سنة (نفكّ الختم أولاً كي لا يعمل مشغّل الولاء على بطاقة تُحذف)
  update public.orders o
     set loyalty_stamped = false
    from public.loyalty_cards c
   where o.loyalty_card_id = c.id
     and c.last_at < now() - interval '1 year'
     and o.loyalty_stamped;
  delete from public.loyalty_cards
   where last_at < now() - interval '1 year';
  get diagnostics v_cards = row_count;

  -- ٤) طلبات حاسبة الباقات في موقع الشركة: الاسم والرقم بعد سنة
  update public.pv_orders
     set name = '', phone = '', note = '', business = ''
   where created_at < now() - interval '1 year'
     and (name <> '' or phone <> '' or note <> '' or business <> '');
  get diagnostics v_leads = row_count;

  return jsonb_build_object('orders', v_orders, 'pin_attempts', v_pins, 'loyalty_cards', v_cards,
                            'leads', v_leads, 'at', now());
end;
$$;

revoke all on function private.privacy_retention() from public, anon, authenticated;
