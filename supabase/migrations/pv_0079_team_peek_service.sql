-- pv_0079: دالة الدخول (team) تقرأ الدعوة بالمفتاح السري: تحتاج صلاحية تنفيذ team_invite_peek
grant execute on function public.team_invite_peek(text) to service_role;
