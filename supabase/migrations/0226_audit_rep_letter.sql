-- 0226 경영자확인서 묶음 — 일반조서 › 최종본(사용자 2026-12-06 「3번 경영자확인서 묶음」).
-- 외감·임의·PAPER 공통. 본문 docx 는 그 회사 「작년 확인서」를 틀로 날짜만 한 해 옮기고(회사마다 고유 문단이 달라 공통 양식을 쓰지 않는다),
-- 금융기관명세서는 조회서 메뉴(confirmation_items)에서 만든다. 특수관계자명세서·수정사항집계표·재무제표(주석) PDF 는 올려 둔다.
-- 파일은 'gwp' 비공개 버킷(감사팀만, 0148) rep/<fy>/<entity>/… 에 둔다 — 올해 것이 내년의 「작년 확인서」가 된다.

create table if not exists public.audit_rep_file (
  id             uuid primary key default gen_random_uuid(),
  fiscal_year    integer not null check (fiscal_year between 2020 and 2100),
  entity_id      uuid not null references public.biz_entity(id) on delete cascade,
  kind           text not null check (kind in ('letter', 'bank', 'rp', 'adj', 'fs')),
  storage_path   text not null,
  file_name      text not null,
  file_size      integer not null default 0,
  uploaded_by    uuid references auth.users(id) on delete set null default auth.uid(),
  uploaded_email text,
  created_at     timestamptz not null default now()
);
create index if not exists audit_rep_file_fy_entity on public.audit_rep_file (entity_id, fiscal_year, kind, created_at desc);
comment on table public.audit_rep_file is
  '경영자확인서 묶음 파일 — 회사 × 연도 × 종류(letter 본문 · bank 금융기관 · rp 특수관계자 · adj 수정사항집계표 · fs 재무제표). 같은 종류는 최신 것을 쓴다.';

alter table public.audit_rep_file enable row level security;
drop policy if exists audit_rep_file_sel on public.audit_rep_file;
create policy audit_rep_file_sel on public.audit_rep_file for select using (public.is_audit_staff() and not public.is_sandbox());
drop policy if exists audit_rep_file_ins on public.audit_rep_file;
create policy audit_rep_file_ins on public.audit_rep_file for insert with check (public.is_audit_staff() and not public.is_readonly() and not public.is_sandbox());
drop policy if exists audit_rep_file_del on public.audit_rep_file;
create policy audit_rep_file_del on public.audit_rep_file for delete using (public.is_audit_staff() and not public.is_readonly() and not public.is_sandbox());

-- 감사계약서 날짜 — 계약 자료(biz_sales_contract.contract_date)가 비어 있어 확인서 카드에서 적는다.
alter table public.audit_progress add column if not exists contract_date date;
