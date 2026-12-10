-- pv_0025: إشارة النداء بلا تفاصيل.
-- قناة orders:<المقهى> عامة (أي شخص يعرف معرّف المقهى يستطيع الاستماع)، فكانت ترسل رقم الطاولة ونوع النداء.
-- التطبيق لا يستعمل هذه التفاصيل؛ يعيد تحميل النداءات من الخادم المحمي. الآن تُرسل إشارة فارغة فقط.
do $$
declare
  v_def text := pg_get_functiondef('public.public_call(text,integer,text)'::regprocedure);
  v_old text := $q$realtime.send(jsonb_build_object('kind', p_kind, 'table', p_table), 'call',$q$;
  v_new text := $q$realtime.send('{}'::jsonb, 'call',$q$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'pv_0025: نص الإرسال غير موجود مرة واحدة بالضبط';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;
