-- 0227 경영자확인서(서면진술서) — 기본양식 8300A + 전기 참조 + 당기 고르기(사용자 2026-12-06 재설계).
-- 「기본양식틀을 올리고, 전기 양식을 참조하여, 당기 양식을 업데이트」 · 완성본은 심리 완료 뒤(최종 재무제표·주석이 그때 나온다).
-- 기본양식은 일반조서 표준양식 묶음(gwp_template)의 8300A 서면진술서 docx. 여기에는 회사 × 연도의 고른 것만 남긴다 —
-- 내년에는 올해 고른 것이 기본값이 된다.

create table if not exists public.audit_rep_letter (
  fiscal_year    integer not null check (fiscal_year between 2020 and 2100),
  entity_id      uuid not null references public.biz_entity(id) on delete cascade,
  picks          jsonb not null default '{}'::jsonb,   -- 항목 key → 넣음(true)/뺌(false)
  extras         jsonb not null default '[]'::jsonb,   -- 덧붙인 회사 고유 문장(작년에서 가져온 것)
  attach         jsonb not null default '{}'::jsonb,   -- 별첨 번호 → 넣음(false = 해당사항 없음)
  fills          jsonb not null default '{}'::jsonb,   -- company(정식 이름) · currency(기능통화)
  question_line  boolean not null default false,       -- 「또한 우리는 … 질문을 수행하였습니다」
  final_at       timestamptz,                          -- 완성본 만든 때(심리 완료 뒤)
  updated_by     uuid references auth.users(id) on delete set null,
  updated_at     timestamptz not null default now(),
  primary key (fiscal_year, entity_id)
);
comment on table public.audit_rep_letter is
  '경영자확인서(서면진술서) 고른 것 — 기본양식 8300A 의 항목·별첨 넣기, 덧붙인 문장, 회사 정식 이름. 사용자 2026-12-06.';

create or replace function public.audit_rep_letter_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists audit_rep_letter_touch on public.audit_rep_letter;
create trigger audit_rep_letter_touch before insert or update on public.audit_rep_letter
  for each row execute function public.audit_rep_letter_touch();
revoke execute on function public.audit_rep_letter_touch() from public, anon, authenticated;

alter table public.audit_rep_letter enable row level security;
drop policy if exists audit_rep_letter_sel on public.audit_rep_letter;
create policy audit_rep_letter_sel on public.audit_rep_letter for select using (public.is_audit_staff() and not public.is_sandbox());
drop policy if exists audit_rep_letter_ins on public.audit_rep_letter;
create policy audit_rep_letter_ins on public.audit_rep_letter for insert with check (public.is_audit_staff() and not public.is_readonly() and not public.is_sandbox());
drop policy if exists audit_rep_letter_upd on public.audit_rep_letter;
create policy audit_rep_letter_upd on public.audit_rep_letter for update using (public.is_audit_staff() and not public.is_readonly() and not public.is_sandbox()) with check (public.is_audit_staff() and not public.is_readonly() and not public.is_sandbox());

-- 날인본(회사가 도장 찍어 돌려준 PDF) 도 같은 파일 표에
alter table public.audit_rep_file drop constraint if exists audit_rep_file_kind_check;
alter table public.audit_rep_file add constraint audit_rep_file_kind_check check (kind in ('letter', 'bank', 'rp', 'adj', 'fs', 'signed'));
