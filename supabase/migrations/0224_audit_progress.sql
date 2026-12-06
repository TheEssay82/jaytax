-- 0224 감사 진행 현황 — 감사업무 › 일정·관리 › 📊 감사 진행 현황(사용자 2026-12-06, 작년 엑셀 「회계감사」 시트).
-- 회사 × 감사 대상 연도 한 줄에 사람이 적는 것만 둔다. 나머지는 화면이 다른 곳에서 가져온다:
--   구분 = 📅 기말감사일정(audit_schedule_item.kind) · 필드 날짜 = audit_schedule_day · 금융기관 조회서 = confirmation_items ·
--   일반조서 단계 = gwp_stage_event · Lobby/IBCENTER = gwp_lobby · 책임회계사 = biz_sales_contract.cpa.
-- 규칙(화면에서 계산): 외감·상장은 심리요청 ≤ 주총 − 7일 · 다트공시만료일 = 주총 + 14일 · 감사보고서일 비우면 = 심리완료일.
-- 감사팀(is_audit_staff)만 읽고 쓴다. 체험 계정은 보지 않는다.

create table if not exists public.audit_progress (
  fiscal_year    integer not null check (fiscal_year between 2020 and 2100),
  entity_id      uuid not null references public.biz_entity(id) on delete cascade,
  report_owner   text,                       -- 보고서담당(작년 표 「감사보고서」 열) — 책임회계사와 다를 수 있다
  review_owner   text,                       -- 심리담당(품질관리실 · 자체리뷰 · 사람)
  -- 조회서 — 채권채무는 단계만, 타처재고·변호사는 보낸·받은 곳 수(해당없음이 대부분)
  conf_ar        text check (conf_ar is null or conf_ar in ('해당없음', '요청', '리스트수령', '발송요청', '수령완료')),
  inv_na         boolean not null default true,   -- 대부분 해당사항없음
  inv_sent       integer check (inv_sent is null or inv_sent >= 0),
  inv_recv       integer check (inv_recv is null or inv_recv >= 0),
  law_na         boolean not null default true,
  law_sent       integer check (law_sent is null or law_sent >= 0),
  law_recv       integer check (law_recv is null or law_recv >= 0),
  -- 보고서 발행
  board_date     date,                       -- 이사회
  agm_date       date,                       -- 주주총회
  review_req     date,                       -- 심리요청
  review_done    date,                       -- 심리완료
  report_date    date,                       -- 감사보고서일(비우면 심리완료일)
  printed_on     date,                       -- 보고서인쇄
  dart_on        date,                       -- 다트공시
  na             text[] not null default '{}', -- 해당없음으로 둔 칸: board · dart (임의·PAPER 의 dart 는 화면이 기본으로 n/a)
  rep_letter     text check (rep_letter is null or rep_letter in ('발송', '수령완료')),  -- 경영자확인서
  -- 인쇄
  print_copies   integer check (print_copies is null or print_copies >= 0),  -- 회사 필요 부수 + 법인보관용 1부
  prior_copies   integer check (prior_copies is null or prior_copies >= 0),  -- 전기 보고서 부수
  firm_copy      boolean not null default true,                               -- 회계법인 보관용 포함
  note           text,
  updated_by     uuid references auth.users(id) on delete set null,
  updated_at     timestamptz not null default now(),
  primary key (fiscal_year, entity_id)
);
comment on table public.audit_progress is
  '감사 진행 현황 — 회사 × 감사 대상 연도의 조회서 진행 · 보고서 발행 날짜 · 인쇄. 사용자 2026-12-06, 원본 엑셀 「회계감사」 시트.';

create or replace function public.audit_progress_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists audit_progress_touch on public.audit_progress;
create trigger audit_progress_touch before insert or update on public.audit_progress
  for each row execute function public.audit_progress_touch();
revoke execute on function public.audit_progress_touch() from public, anon, authenticated;

alter table public.audit_progress enable row level security;
drop policy if exists audit_progress_sel on public.audit_progress;
create policy audit_progress_sel on public.audit_progress for select using (public.is_audit_staff() and not public.is_sandbox());
drop policy if exists audit_progress_ins on public.audit_progress;
create policy audit_progress_ins on public.audit_progress for insert with check (public.is_audit_staff() and not public.is_readonly() and not public.is_sandbox());
drop policy if exists audit_progress_upd on public.audit_progress;
create policy audit_progress_upd on public.audit_progress for update using (public.is_audit_staff() and not public.is_readonly() and not public.is_sandbox()) with check (public.is_audit_staff() and not public.is_readonly() and not public.is_sandbox());
drop policy if exists audit_progress_del on public.audit_progress;
create policy audit_progress_del on public.audit_progress for delete using (public.is_audit_staff() and not public.is_readonly() and not public.is_sandbox());
