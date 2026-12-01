-- 0215 조회서 — 등록완료 뒤에도 추가·수정 · 발송한 조회처는 못 지움 · 체험 계정은 시연 회사 조회서만 읽음 (사용자 2026-12-01).
--
-- ① 잠금 완화: 「기말에 등록완료 뒤에도 조회처가 늘 수 있으니 수정 가능해야 한다」. 바꾼 것은 변경이력(0044)에 다 남는다.
--    대신 **발송한 조회처의 삭제**는 상태와 상관없이 막는다 — 발송·회수 기록이 함께 사라진다.
--    조회서(거래처×연도)를 통째로 지울 때의 연쇄 삭제는 막지 않는다(그때는 부모 행이 이미 없다).
-- ② 체험 계정(profiles.sandbox): 0169 가 조회서를 「둠」으로 남겨 실제 거래처의 금융기관 목록이 읽혔다.
--    시연 회사(biz_entity.is_demo) 조회서만 읽게 좁힌다.

create or replace function public.confirm_item_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if TG_OP = 'DELETE' and old.sent
     and exists (select 1 from public.confirmations where id = old.confirmation_id) then
    raise exception '발송한 조회처(%)는 지울 수 없습니다 — 발송·회수 기록이 함께 사라집니다. 먼저 [발송·진행]에서 발송을 취소하세요.', old.institution;
  end if;
  if TG_OP = 'DELETE' then return old; end if;
  return new;
end; $$;

create or replace function public.is_demo_confirmation(cid uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select b.is_demo from public.confirmations c
                     join public.doc_clients d on d.id = c.client_id
                     join public.biz_entity b on b.id = d.entity_id
                    where c.id = cid), false);
$$;
revoke execute on function public.is_demo_confirmation(uuid) from public, anon;
grant execute on function public.is_demo_confirmation(uuid) to authenticated;

drop policy if exists sbx_select on public.confirmations;
create policy sbx_select on public.confirmations as restrictive for select
  using (not public.is_sandbox() or public.is_demo_confirmation(id));

drop policy if exists sbx_select on public.confirmation_items;
create policy sbx_select on public.confirmation_items as restrictive for select
  using (not public.is_sandbox() or public.is_demo_confirmation(confirmation_id));

drop policy if exists sbx_select on public.confirmation_audit_log;
create policy sbx_select on public.confirmation_audit_log as restrictive for select
  using (not public.is_sandbox() or (confirmation_id is not null and public.is_demo_confirmation(confirmation_id)));
