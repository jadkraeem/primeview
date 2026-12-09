-- =========================================================
-- PrimeView — 0003: «صمّم باقتك» (الحاسبة) + طلبات الزبائن
-- - pv_orders: طلبات الزبائن. لا أحد يقرأها أو يعدّلها إلا مدير PrimeView (RLS).
-- - pv_submit_order(): الإرسال العام الوحيد. السيرفر يعيد حساب السعر من أسعار الوحدات
--   المخزّنة في pv_content ولا يثق بأي رقم من المتصفح. فيه حدّ للطلبات (3 بالساعة لكل رقم، 100 للموقع).
-- - يعبّي أسعار الوحدات الأولية في pv_content إذا لم تكن موجودة (لا يكتب فوق تعديلاتك).
-- غير مدمّر: لا يحذف ولا يغيّر أي بيانات موجودة.
-- =========================================================

create table if not exists public.pv_orders (
  id          bigint generated always as identity primary key,
  ref         text generated always as ('PV-' || lpad(id::text, 4, '0')) stored,
  created_at  timestamptz not null default now(),
  name        text not null check (char_length(name) between 2 and 80),
  phone       text not null check (char_length(phone) between 7 and 30),
  business    text not null default '' check (char_length(business) <= 80),
  note        text not null default '' check (char_length(note) <= 600),
  selection   jsonb not null check (jsonb_typeof(selection) = 'object'),
  items       jsonb not null default '[]'::jsonb,
  setup       integer not null check (setup >= 0),
  monthly     integer not null check (monthly >= 0),
  status      text not null default 'new' check (status in ('new', 'contacted', 'won', 'lost')),
  admin_note  text not null default '' check (char_length(admin_note) <= 600)
);
create index if not exists pv_orders_created_idx on public.pv_orders (created_at desc);
alter table public.pv_orders enable row level security;

-- لا صلاحيات لـ anon إطلاقاً. المدير فقط يقرأ ويغيّر الحالة وملاحظته.
revoke all on public.pv_orders from anon, authenticated;
grant select on public.pv_orders to authenticated;
grant update (status, admin_note) on public.pv_orders to authenticated;

drop policy if exists pv_orders_admin_read on public.pv_orders;
create policy pv_orders_admin_read on public.pv_orders
  for select to authenticated using ((select private.pv_is_admin()));
drop policy if exists pv_orders_admin_update on public.pv_orders;
create policy pv_orders_admin_update on public.pv_orders
  for update to authenticated
  using ((select private.pv_is_admin()))
  with check ((select private.pv_is_admin()));

-- الإرسال العام: يتحقق، يعيد حساب السعر، ويحفظ الطلب
create or replace function public.pv_submit_order(
  p_name text, p_phone text, p_business text, p_selection jsonb, p_note text
) returns jsonb
language plpgsql security definer
set search_path = ''
as $fn$
declare
  v_mods jsonb; v_m jsonb; v_key text; v_req text;
  v_qty numeric; v_max integer; v_setup numeric := 0; v_monthly numeric := 0;
  v_items jsonb := '[]'::jsonb; v_digits text; v_id bigint; v_ref text;
begin
  p_name := btrim(coalesce(p_name, ''));
  p_phone := btrim(coalesce(p_phone, ''));
  p_business := btrim(coalesce(p_business, ''));
  p_note := btrim(coalesce(p_note, ''));
  v_digits := regexp_replace(p_phone, '\D', '', 'g');

  if char_length(p_name) not between 2 and 80 then raise exception 'الاسم غير صالح'; end if;
  if char_length(v_digits) < 7 or char_length(p_phone) > 30 then raise exception 'رقم الجوال غير صالح'; end if;
  if char_length(p_business) > 80 or char_length(p_note) > 600 then raise exception 'النص أطول من المسموح'; end if;
  if jsonb_typeof(p_selection) is distinct from 'object' then raise exception 'الاختيار غير صالح'; end if;
  if (select count(*) from jsonb_object_keys(p_selection)) not between 1 and 40 then raise exception 'اختر وحدة واحدة على الأقل'; end if;

  -- حدّ للإزعاج: 3 طلبات بالساعة لكل رقم، و100 للموقع كله
  if (select count(*) from public.pv_orders
        where created_at > now() - interval '1 hour'
          and regexp_replace(phone, '\D', '', 'g') = v_digits) >= 3 then
    raise exception 'وصلنا طلبك سابقاً وسنتواصل معك قريباً';
  end if;
  if (select count(*) from public.pv_orders where created_at > now() - interval '1 hour') >= 100 then
    raise exception 'الخدمة مشغولة حالياً، جرّب بعد قليل';
  end if;

  select data -> 'builder' -> 'modules' into v_mods from public.pv_content where id = 1;
  if v_mods is null or jsonb_typeof(v_mods) <> 'array' then raise exception 'الحاسبة غير مفعّلة حالياً'; end if;

  for v_key in select jsonb_object_keys(p_selection) loop
    select m into v_m from jsonb_array_elements(v_mods) m where m ->> 'id' = v_key limit 1;
    if v_m is null then raise exception 'وحدة غير معروفة'; end if;
    if jsonb_typeof(p_selection -> v_key) <> 'number' then raise exception 'العدد غير صالح'; end if;
    v_qty := (p_selection -> v_key)::text::numeric;
    v_max := coalesce((v_m ->> 'max')::integer, 0);
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > greatest(v_max, 1) then raise exception 'العدد غير صالح'; end if;
    for v_req in select jsonb_array_elements_text(coalesce(v_m -> 'requires', '[]'::jsonb)) loop
      if not (p_selection ? v_req) then raise exception 'اختيارك ناقص: وحدة لازمة غير مختارة'; end if;
    end loop;
    v_setup := v_setup + coalesce((v_m ->> 'setup')::numeric, 0) * v_qty;
    v_monthly := v_monthly + coalesce((v_m ->> 'monthly')::numeric, 0) * v_qty;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'id', v_key, 'name', v_m ->> 'name', 'qty', v_qty,
      'setup', coalesce((v_m ->> 'setup')::numeric, 0), 'monthly', coalesce((v_m ->> 'monthly')::numeric, 0)));
  end loop;

  -- الوحدات الأساسية لازم تكون موجودة
  if exists (select 1 from jsonb_array_elements(v_mods) m
              where (m ->> 'locked') = 'true' and not (p_selection ? (m ->> 'id'))) then
    raise exception 'اختيارك ناقص: وحدة أساسية غير مختارة';
  end if;

  insert into public.pv_orders (name, phone, business, note, selection, items, setup, monthly)
  values (p_name, p_phone, p_business, p_note, p_selection, v_items, round(v_setup)::integer, round(v_monthly)::integer)
  returning id, ref into v_id, v_ref;

  return jsonb_build_object('ref', v_ref, 'setup', round(v_setup)::integer, 'monthly', round(v_monthly)::integer);
end;
$fn$;

revoke all on function public.pv_submit_order(text, text, text, jsonb, text) from public;
grant execute on function public.pv_submit_order(text, text, text, jsonb, text) to anon, authenticated;

-- أسعار الوحدات الأولية (مرة واحدة فقط: لا تكتب فوق ما عدّلته من صفحة الإعدادات)
update public.pv_content
   set data = jsonb_set(data, '{builder}', $json${"title":"صمّم باقتك","sub":"اختر الوحدات اللي بتحتاجها بس، والفاتورة بتتحسب قدامك. لو في باقة جاهزة أوفر، منقترحها عليك.","modules":[{"id":"menu","group":"الأساس","name":"المنيو الرقمي بالـ QR","desc":"منيو بهوية مقهاك وتعديل الأصناف والأسعار بنفسك","setup":50,"monthly":8,"max":0,"unit":"","requires":[],"locked":true},{"id":"orders","group":"الطلبات","name":"الطلب من الطاولة وسفري","desc":"لوحة كاشير لحظية وطلبات من جوال الزبون","setup":70,"monthly":12,"max":0,"unit":"","requires":["menu"]},{"id":"kitchen","group":"الطلبات","name":"شاشة المطبخ","desc":"تنبيه صوتي وتتبّع حالة كل طلب","setup":30,"monthly":5,"max":0,"unit":"","requires":["orders"]},{"id":"accounting","group":"الإدارة","name":"المحاسبة والورديات","desc":"صندوق، ورديات، مصاريف وأرباح","setup":40,"monthly":7,"max":0,"unit":"","requires":["orders"]},{"id":"inventory","group":"الإدارة","name":"المخزون والجرد","desc":"وصفات وخصم تلقائي وتقارير","setup":25,"monthly":4,"max":0,"unit":"","requires":["accounting"]},{"id":"ai","group":"الإدارة","name":"المساعد الذكي للموظفين","desc":"يجاوب عن المبيعات والمخزون بالعربي","setup":15,"monthly":2,"max":0,"unit":"","requires":["orders"]},{"id":"loyalty","group":"الزبائن","name":"بطاقة الولاء","desc":"أختام رقمية تشجّع الزبون يرجع","setup":25,"monthly":2,"max":0,"unit":"","requires":["menu"]},{"id":"nfc","group":"الزبائن","name":"ملصقات NFC للطاولات","desc":"الزبون يقرّب جواله بدل مسح الـ QR","setup":3,"monthly":0,"max":100,"unit":"طاولة","requires":["menu"]},{"id":"site","group":"الموقع والهوية","name":"موقع كامل للعلامة + تطبيق PWA","desc":"موقع بتصميم حصري وحركة قوية وأيقونة بشعارك","setup":200,"monthly":20,"max":0,"unit":"","requires":["menu"]},{"id":"stage","group":"الموقع والهوية","name":"مسرح المنتج وأقسام التمرير","desc":"سلايدر منتجات سينمائي وصفحة تتحرك مع التمرير","setup":200,"monthly":15,"max":0,"unit":"","requires":["site"]},{"id":"photos","group":"الموقع والهوية","name":"تجهيز صور المنتجات","desc":"قصّ الخلفية وتوحيد الإضاءة وتصدير بجودة عالية","setup":60,"monthly":5,"max":0,"unit":"","requires":["site"]},{"id":"promo","group":"الموقع والهوية","name":"فيديو إعلاني قصير","desc":"فيديو 20 إلى 30 ثانية لمقهاك","setup":60,"monthly":5,"max":0,"unit":"","requires":["site"]},{"id":"custom","group":"خدمات خاصة","name":"تصميم خاص من فيديو مرجعي","desc":"نبني حركة وهوية مبنية على مرجعك أنت","setup":400,"monthly":20,"max":0,"unit":"","requires":["site"]},{"id":"domain","group":"خدمات خاصة","name":"نطاق (دومين) خاص","desc":"موقعك باسمك: yourcafe.com","setup":20,"monthly":3,"max":0,"unit":"","requires":["menu"]},{"id":"voice","group":"خدمات خاصة","name":"فيديو إعلاني بصوت بشري","desc":"تعليق صوتي احترافي على الفيديو","setup":100,"monthly":0,"max":0,"unit":"","requires":["promo"]},{"id":"priority","group":"خدمات خاصة","name":"دعم بأولوية وتحديثات شهرية","desc":"تحديثات تصميم وتقرير شهري للمالك","setup":0,"monthly":25,"max":0,"unit":"","requires":["menu"]},{"id":"branch","group":"خدمات خاصة","name":"فرع إضافي بنظام موحّد","desc":"يُتفق على التفاصيل معنا حسب تعقيد الفروع","setup":150,"monthly":15,"max":4,"unit":"فرع","requires":["orders"]}]}$json$::jsonb, true)
 where id = 1 and not (data ? 'builder');
