-- =========================================================
-- pv_0038 — باقات موقع الشركة تبقى: بريميوم، إكسترا، VIP. الثلاث الأولى صارت في برايم كاش (pv_0037).
-- =========================================================
update public.pv_content set data = jsonb_set(data, '{plans,items}', (
    select jsonb_agg(case when p ->> 'name' = 'بريميوم'
        then jsonb_set(p, '{features}', (select jsonb_agg(case when f = '"كل ما في النظام الكامل"'::jsonb then '"كل ما في «النظام الكامل» من برايم كاش"'::jsonb else f end order by n)
                                           from jsonb_array_elements(p -> 'features') with ordinality x(f, n)))
        else p end order by ord)
      from jsonb_array_elements(data #> '{plans,items}') with ordinality t(p, ord)
     where p ->> 'name' not in ('المنيو الرقمي', 'نظام الطلبات', 'النظام الكامل')))
where id = 1 and exists (select 1 from jsonb_array_elements(data #> '{plans,items}') p where p ->> 'name' = 'النظام الكامل');
