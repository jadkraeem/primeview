-- pv_0094: إشعارات تطبيق أندرويد دون Google (الاتصال الدائم بخادمنا).
-- خدمة Firebase غير متاحة في سوريا، فالتطبيق يبقى متصلاً بقناة سرية خاصة بالجهاز على Supabase Realtime،
-- والخادم يرسل إليها مباشرة. ولكي لا يضيع إشعار وصل والجوال بلا إنترنت، يُحفظ في «صندوق» يوماً واحداً،
-- ويسحب التطبيق ما فاته عند عودة الاتصال.
-- الجهاز: endpoint = 'rt:' || سرّ عشوائي يولّده التطبيق (لا يعرفه غيره وغير الخادم)، والقناة = 'pvl-' || السر.

create table if not exists private.push_inbox (
  id bigserial primary key,
  device_id bigint not null references public.push_devices(id) on delete cascade,
  msg jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists push_inbox_device_idx on private.push_inbox (device_id, id);
revoke all on private.push_inbox from public, anon, authenticated;

-- تسجيل الجهاز (المستخدم الداخل): مثل push_on لكن بسرّ القناة
create or replace function public.push_on_live(p_secret text, p_kinds text[])
returns void language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := auth.uid(); v_end text;
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول'; end if;
  if coalesce(p_secret, '') !~ '^[A-Za-z0-9_-]{40,64}$' then raise exception 'رمز الجهاز غير صالح'; end if;
  if not coalesce(p_kinds, '{}') <@ array['order', 'call', 'approval', 'report', 'team'] then raise exception 'بيانات غير صالحة'; end if;
  v_end := 'rt:' || p_secret;
  if (select count(*) from public.push_devices where user_id = v_uid and off_at is null and endpoint <> v_end) >= 10 then
    raise exception 'الإشعارات مفعّلة على 10 أجهزة. أوقفها على جهاز قديم أولاً';
  end if;
  insert into public.push_devices (user_id, app, endpoint, p256dh, auth, kinds) values (v_uid, 'cash', v_end, '', '', coalesce(p_kinds, '{}'))
  on conflict (endpoint) do update set user_id = v_uid, app = 'cash', kinds = excluded.kinds, seen_at = now(), off_at = null, fails = 0;
end $$;
revoke all on function public.push_on_live(text, text[]) from public, anon;
grant execute on function public.push_on_live(text, text[]) to authenticated;

-- الإرسال (من دالة push-send فقط، بمفتاح الخدمة): حفظ في الصندوق ثم بثّ فوري على قناة كل جهاز
create or replace function public.push_live(p_ids bigint[], p_msg jsonb)
returns int language plpgsql security definer set search_path to '' as $$
declare d record; v_iid bigint; n int := 0;
begin
  delete from private.push_inbox where created_at < now() - interval '1 day';
  for d in select id, substr(endpoint, 4) as secret from public.push_devices
           where id = any(p_ids) and endpoint like 'rt:%' and off_at is null loop
    insert into private.push_inbox (device_id, msg) values (d.id, p_msg) returning id into v_iid;
    perform realtime.send(p_msg || jsonb_build_object('iid', v_iid), 'push', 'pvl-' || d.secret, false);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.push_live(bigint[], jsonb) from public, anon, authenticated;
grant execute on function public.push_live(bigint[], jsonb) to service_role;

-- ما فات الجهاز (يستدعيه التطبيق عند عودة الاتصال). السرّ نفسه هو الإثبات، فلا يحتاج جلسة دخول.
create or replace function public.push_inbox_fetch(p_secret text, p_after bigint default 0)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_dev bigint;
begin
  if coalesce(p_secret, '') !~ '^[A-Za-z0-9_-]{40,64}$' then return '[]'::jsonb; end if;
  select id into v_dev from public.push_devices where endpoint = 'rt:' || p_secret and off_at is null;
  if v_dev is null then return '[]'::jsonb; end if;
  update public.push_devices set seen_at = now() where id = v_dev;
  return coalesce((select jsonb_agg(i.msg || jsonb_build_object('iid', i.id) order by i.id)
    from (select id, msg from private.push_inbox
          where device_id = v_dev and id > coalesce(p_after, 0) and created_at > now() - interval '1 day'
          order by id limit 50) i), '[]'::jsonb);
end $$;
revoke all on function public.push_inbox_fetch(text, bigint) from public;
grant execute on function public.push_inbox_fetch(text, bigint) to anon, authenticated;
