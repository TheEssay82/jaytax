-- 세금계산서 발행요청: 「당월 전개」와 「확인요청」을 떼어 낸다 (v3.155.0, 2026-12-18).
--
-- 예전에는 전개 버튼 하나가 청구예정을 만들면서 담당 3인에게 바로 알림을 보냈다.
-- 전개해 놓고 먼저 훑어보거나 일부만 선발행할 틈이 없었다. 이제 전개는 조용히 하고,
-- 확인요청은 따로 누른다. 누가 언제 보냈는지 남긴다.

alter table public.biz_invoice_month
  add column if not exists check_requested_at timestamptz,
  add column if not exists check_requested_by uuid references auth.users(id) on delete set null;

comment on column public.biz_invoice_month.check_requested_at is
  '담당자 확인요청 알림을 보낸 때. null = 전개만 하고 아직 요청 전.';

-- 지금까지 연 달은 전개와 동시에 알림이 갔다 — 그때 보낸 것으로 채운다.
update public.biz_invoice_month
   set check_requested_at = opened_at, check_requested_by = opened_by
 where check_requested_at is null;

create or replace function public.biz_invoice_notify_check(p_ym text)
returns integer language plpgsql security definer set search_path = public as $fn$
declare n integer := 0; r record;
begin
  if public.is_external() then raise exception '권한이 없습니다'; end if;
  if not exists (select 1 from public.biz_invoice_month where ym = p_ym) then
    raise exception '% 을 아직 전개하지 않았습니다', p_ym;
  end if;
  for r in
    select id from public.profiles
     where trim(coalesce(name, '')) in ('김민섭', '김동주', '정남지')
  loop
    perform public.notify_user(
      r.id, 'invoice_check',
      p_ym || ' 세금계산서 발행요청 확인 요청',
      p_ym || ' 청구예정이 준비되었습니다. 변경사항을 반영한 뒤 확인을 눌러 주세요(변경이 없어도 눌러야 합니다).',
      'invoice-request', null);
    n := n + 1;
  end loop;
  update public.biz_invoice_month
     set check_requested_at = now(), check_requested_by = auth.uid()
   where ym = p_ym;
  return n;
end $fn$;

revoke execute on function public.biz_invoice_notify_check(text) from public, anon;
grant execute on function public.biz_invoice_notify_check(text) to authenticated;
