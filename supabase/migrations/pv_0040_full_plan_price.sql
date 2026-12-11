-- pv_0040 — باقة «النظام الكامل» في برايم كاش: 36$ شهرياً بدل 40$ (موافقة المالك 2026-12-11)
-- أدواتها منفردة 36$، فلا يجوز أن تكون الباقة أغلى منها. التجهيز يبقى 200$.
-- لا يغيّر شيئاً إن كان المدير قد عدّل السعر من اللوحة.
update public.pv_content set data = jsonb_set(data, '{primecash,plans}', (
    select jsonb_agg(case when p ->> 'id' = 'full' and (p ->> 'monthly')::numeric = 40 then jsonb_set(p, '{monthly}', '36'::jsonb) else p end order by n)
      from jsonb_array_elements(data #> '{primecash,plans}') with ordinality t(p, n)))
where id = 1 and jsonb_array_length(coalesce(data #> '{primecash,plans}', '[]'::jsonb)) > 0;
