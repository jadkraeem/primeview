-- pv_0093: إشعارات تطبيق أندرويد (APK برايم تيم) عبر خدمة Google (FCM) بدل إشعارات المتصفح.
-- الجهاز يُحفظ في push_devices نفسه: endpoint = 'fcm:' || رمز الجهاز، وp256dh/auth فارغان.
-- دالة push-send ترسل لهذه الأجهزة عبر FCM HTTP v1 (السر FCM_SERVICE_ACCOUNT في أسرار الدوال).
create or replace function public.push_on_native(p_token text, p_kinds text[])
returns void language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := auth.uid(); v_end text;
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول'; end if;
  if coalesce(p_token, '') !~ '^[A-Za-z0-9_:-]{100,400}$' then raise exception 'رمز الجهاز غير صالح'; end if;
  if not coalesce(p_kinds, '{}') <@ array['order', 'call', 'approval', 'report', 'team'] then raise exception 'بيانات غير صالحة'; end if;
  v_end := 'fcm:' || p_token;
  if (select count(*) from public.push_devices where user_id = v_uid and off_at is null and endpoint <> v_end) >= 10 then
    raise exception 'الإشعارات مفعّلة على 10 أجهزة. أوقفها على جهاز قديم أولاً';
  end if;
  insert into public.push_devices (user_id, app, endpoint, p256dh, auth, kinds) values (v_uid, 'cash', v_end, '', '', coalesce(p_kinds, '{}'))
  on conflict (endpoint) do update set user_id = v_uid, app = 'cash', kinds = excluded.kinds, seen_at = now(), off_at = null, fails = 0;
end $$;
revoke all on function public.push_on_native(text, text[]) from public, anon;
grant execute on function public.push_on_native(text, text[]) to authenticated;
