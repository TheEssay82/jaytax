-- 0240 감사 진행 현황 — 금융기관조회서 진행상태 칸(사용자 2026-12-17 「금융 안내도 채권 안내처럼 진행상태 란이 있어야」).
-- 사람이 고른 값만 둔다. 조회서 메뉴(confirmation_items 의 method · sent · collect_status)가 더 나아가 있으면 화면이 그쪽을 보인다
-- (auditProgress.ts bankStatusOf). 전자조회와 실물(우편·FAX)을 따로 보내므로 「전자만 / 실물만 / 모두」 발송완료를 나눈다.
alter table public.audit_progress
  add column if not exists conf_bank text
    check (conf_bank is null or conf_bank in ('해당없음', '요청완료', '리스트수령', '전자만발송완료', '실물만발송완료', '모두발송완료', '수령완료'));

comment on column public.audit_progress.conf_bank is
  '금융기관조회서 진행상태(사람이 고른 값) — 해당없음 · 요청완료 · 리스트수령 · 전자만발송완료 · 실물만발송완료 · 모두발송완료 · 수령완료';
