-- 0237 [인당] 지출결의서 보관함 1-a — 결재완료 지출결의서 최종본(본문·결재이력·첨부)을 사람별로 쌓는다(사용자 2026-12-15).
--
-- 설계: docs/지출결의서/설계.md. 각자 IBCENTER 에 로그인한 뒤 JAYTAX 메뉴에서 받은 북마크 단추로 올린다(1-b).
-- 이 마이그레이션은 표·저장소·읽기 권한만 만든다. **쓰기는 엣지함수 ev-ingest(서비스 키)만** 한다 —
-- 화면(authenticated)에는 insert/update/delete 정책을 두지 않는다.
--
-- 볼 수 있는 사람(개인 지출 자료): 본인 · 그 사람의 귀속 회계사(basket) · 정남지 · 정우철(대표).
-- 기존 💳 경비귀속처리(expense_line 등, 연 1회 귀속 판단)는 그대로 두고 2단계에서 잇는다.

-- ── 대상자 ───────────────────────────────────────────────
create table if not exists public.inbang_member (
  id              uuid primary key default gen_random_uuid(),
  team            text not null check (team in ('감사team', 'taxteam')),   -- 화면 표기는 teamLabel()
  name            text not null unique,
  erp_emp_no      text,                                                   -- ERP 사번(결재 이력 「이름[사번]」)
  basket          text check (basket in ('정우철', '조현규', '김준성')),   -- 귀속 회계사, null = 미정
  profile_id      uuid references auth.users(id) on delete set null,      -- JAYTAX 계정
  active          boolean not null default true,
  upload_key_hash text,                                                   -- 올리기 열쇠(sha256 hex). 원문은 저장하지 않는다
  key_issued_at   timestamptz,
  created_at      timestamptz not null default now()
);
comment on table public.inbang_member is '[인당] 지출결의서 대상자 — 팀·이름·ERP 사번·귀속 회계사. 올리기 열쇠는 해시만.';

-- ── 결의서(전자결재번호마다 1줄) ─────────────────────────
create table if not exists public.ev_doc (
  id              uuid primary key default gen_random_uuid(),
  member_id       uuid not null references public.inbang_member(id) on delete restrict,
  wf_no           text not null unique,            -- 전자결재번호 26-1113-0075
  exjunpyo_no     text not null,                   -- 지출결의서번호 26-1113-0049
  object_doc_no   text not null,                   -- ERP 내부 문서번호 26-1113-2138050367
  title           text not null default '',
  amount          numeric not null default 0,      -- 지출합계금액
  submitted_on    date,                            -- 상신일자
  approved_at     timestamptz,                     -- 결재완료 일시(결재 이력의 마지막 처리)
  latest_version  integer not null default 1,
  first_seen_at   timestamptz not null default now(),
  last_seen_at    timestamptz not null default now()
);
comment on table public.ev_doc is '[인당] 결재완료 지출결의서 — 전자결재번호마다 한 줄, 최신 버전 번호를 가진다.';
create index if not exists ev_doc_member_idx on public.ev_doc(member_id, submitted_on desc);

-- ── 버전(내용이 바뀔 때마다) ─────────────────────────────
create table if not exists public.ev_doc_version (
  id              uuid primary key default gen_random_uuid(),
  doc_id          uuid not null references public.ev_doc(id) on delete cascade,
  version         integer not null,
  content_hash    text not null,
  header          jsonb not null default '{}'::jsonb,  -- 제목·자금집행예정일·지출합계·비고·거래유형·카드(가림)·신청부서
  approval_log    jsonb not null default '[]'::jsonb,  -- [{seq, kind, name, dept, status, at}]
  run_id          uuid,
  created_at      timestamptz not null default now(),
  unique (doc_id, version)
);
comment on table public.ev_doc_version is '[인당] 지출결의서 버전 — 본문이 바뀌면 새 버전, 이전 버전은 남긴다.';

create table if not exists public.ev_line (
  id              uuid primary key default gen_random_uuid(),
  version_id      uuid not null references public.ev_doc_version(id) on delete cascade,
  line_no         integer not null,
  spend_date      date,
  vendor          text not null default '',
  description     text not null default '',
  inv_slip        text not null default '',          -- 거래전표번호
  supply          numeric not null default 0,
  vat             numeric not null default 0,
  adjust          numeric not null default 0,
  total           numeric not null default 0,
  debit_account   text not null default '',
  credit_account  text not null default '',
  project         text not null default '',
  account_info    text not null default '',          -- 계좌정보(번호는 뒤 4자리만)
  unique (version_id, line_no)
);
comment on table public.ev_line is '[인당] 지출결의서 최종본 줄(버전마다).';

-- ── 첨부(ERP 첨부 id 로 한 번만) ─────────────────────────
create table if not exists public.ev_attachment (
  id              uuid primary key default gen_random_uuid(),
  doc_id          uuid not null references public.ev_doc(id) on delete cascade,
  erp_file_id     text not null,
  file_name       text not null default '',
  mime            text not null default '',
  size            bigint not null default 0,
  sha256          text not null default '',
  storage_path    text not null,                     -- expense-evidence/{member_id}/{wf_no}/{erp_file_id}-{이름}
  created_at      timestamptz not null default now(),
  unique (doc_id, erp_file_id)
);
comment on table public.ev_attachment is '[인당] 지출결의서 첨부 증빙 — 파일은 비공개 버킷 expense-evidence.';

-- ── 수집 기록 ─────────────────────────────────────────────
create table if not exists public.ev_collect_run (
  id              uuid primary key default gen_random_uuid(),
  member_id       uuid not null references public.inbang_member(id) on delete cascade,
  source          text not null default '단추',
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  range_from      date,
  range_to        date,
  n_new           integer not null default 0,
  n_changed       integer not null default 0,
  n_same          integer not null default 0,
  n_attach        integer not null default 0,
  status          text not null default '진행' check (status in ('진행', '성공', '실패', '중단')),
  error           text
);
comment on table public.ev_collect_run is '[인당] 지출결의서 수집 기록.';

-- ── 누가 보나 ─────────────────────────────────────────────
-- 정우철(대표)·정남지는 전부, 조현규·김준성은 자기 바구니, 대상자는 자기 것.
create or replace function public.ev_can_see_member(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.profiles p
    join public.inbang_member m on m.id = p_member
    where p.id = auth.uid() and not coalesce(p.sandbox, false)
      and (p.name in ('정우철', '정남지') or p.name = m.basket or m.profile_id = p.id)
  );
$$;
revoke all on function public.ev_can_see_member(uuid) from public, anon;
grant execute on function public.ev_can_see_member(uuid) to authenticated;
comment on function public.ev_can_see_member(uuid) is '[인당] 지출결의서 — 이 대상자의 자료를 지금 사용자가 볼 수 있나.';

alter table public.inbang_member   enable row level security;
alter table public.ev_doc          enable row level security;
alter table public.ev_doc_version  enable row level security;
alter table public.ev_line         enable row level security;
alter table public.ev_attachment   enable row level security;
alter table public.ev_collect_run  enable row level security;

drop policy if exists inbang_member_sel on public.inbang_member;
create policy inbang_member_sel on public.inbang_member for select using (public.ev_can_see_member(id));
drop policy if exists ev_doc_sel on public.ev_doc;
create policy ev_doc_sel on public.ev_doc for select using (public.ev_can_see_member(member_id));
drop policy if exists ev_doc_version_sel on public.ev_doc_version;
create policy ev_doc_version_sel on public.ev_doc_version for select using (
  exists (select 1 from public.ev_doc d where d.id = doc_id and public.ev_can_see_member(d.member_id)));
drop policy if exists ev_line_sel on public.ev_line;
create policy ev_line_sel on public.ev_line for select using (
  exists (select 1 from public.ev_doc_version v join public.ev_doc d on d.id = v.doc_id
          where v.id = version_id and public.ev_can_see_member(d.member_id)));
drop policy if exists ev_attachment_sel on public.ev_attachment;
create policy ev_attachment_sel on public.ev_attachment for select using (
  exists (select 1 from public.ev_doc d where d.id = doc_id and public.ev_can_see_member(d.member_id)));
drop policy if exists ev_collect_run_sel on public.ev_collect_run;
create policy ev_collect_run_sel on public.ev_collect_run for select using (public.ev_can_see_member(member_id));

-- 열쇠 해시는 화면에 내보내지 않는다(서비스 키만 읽음). 표 단위 권한을 거두고 칸 단위로 다시 준다.
revoke all on public.inbang_member from anon, authenticated;
grant select (id, team, name, erp_emp_no, basket, profile_id, active, key_issued_at, created_at)
  on public.inbang_member to authenticated;
-- 쓰기는 ev-ingest(서비스 키)만 — 화면 계정에는 쓰기 권한 자체를 주지 않는다.
revoke insert, update, delete on public.ev_doc, public.ev_doc_version, public.ev_line,
  public.ev_attachment, public.ev_collect_run from anon, authenticated;
revoke all on public.ev_doc, public.ev_doc_version, public.ev_line,
  public.ev_attachment, public.ev_collect_run from anon;

-- ── 비공개 저장소 ─────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('expense-evidence', 'expense-evidence', false, 20971520)
on conflict (id) do update set public = false;

drop policy if exists "expense_evidence_read" on storage.objects;
create policy "expense_evidence_read" on storage.objects for select to authenticated
  using (bucket_id = 'expense-evidence'
         and public.ev_can_see_member(((storage.foldername(name))[1])::uuid));

-- ── 첫 대상자: 정우철(1-a 시험용) — 나머지는 정남지 과장과 정한 뒤(1-d) ──
insert into public.inbang_member (team, name, erp_emp_no, basket, profile_id)
select '감사team', '정우철', '201310005', '정우철', p.id
from public.profiles p where p.name = '정우철'
on conflict (name) do nothing;
