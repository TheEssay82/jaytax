-- 0243 결산지원 방 2단계 — 진행 현황(설계: docs/결산지원방/설계.md §4, 사용자 2026-12-21 「2단계 진행」).
--
-- 진행 현황은 인덕만 올린다 — 그날그날 최신 정산표(WTB, xlsx)와 DSD. 시스템이 읽어 현황을 보여 준다.
--   pa_snapshot — 판. 파일은 고치지 않고 판이 쌓인다. 읽은 결과(json)를 함께 두어 화면은 파일을 다시 열지 않는다.
--                 「회사 공개」인 판만 회사가 보고 내려받는다.
--   pa_notice   — 인덕이 쓰는 짧은 공지(일정 · 고지). 회사 담당자에게 🔔.
--
-- ⚠️ DSD 를 서버에 두는 것은 주석·DSD 관리(dsdFile.ts)의 「DSD 는 서버에 올리지 않는다」 원칙의 예외다.
--    설계(2026-12-20)가 판을 쌓기로 정했고, 비공개 버킷 · 방 단위 권한 · 회사는 공개 판만으로 묶는다.

create table if not exists public.pa_snapshot (
  id          uuid primary key default gen_random_uuid(),
  room_key    text not null references public.pa_room (key) on delete cascade,
  kind        text not null check (kind in ('wtb', 'dsd')),
  path        text not null unique,                 -- storage pa-room 버킷: <방키>/snapshots/<id>.<확장자>
  name        text not null,                        -- 원래 파일 이름
  size        bigint not null default 0,
  memo        text not null default '',
  parsed      jsonb not null default '{}'::jsonb,   -- paWtbRead · paDsdRead 결과
  is_public   boolean not null default false,
  by_id       uuid default auth.uid() references auth.users (id) on delete set null,
  by_name     text,
  at          timestamptz not null default now()
);
create index if not exists pa_snapshot_room_idx on public.pa_snapshot (room_key, kind, at desc);

create table if not exists public.pa_notice (
  id          uuid primary key default gen_random_uuid(),
  room_key    text not null references public.pa_room (key) on delete cascade,
  body        text not null check (length(btrim(body)) > 0 and length(body) <= 2000),
  by_id       uuid default auth.uid() references auth.users (id) on delete set null,
  by_name     text,
  at          timestamptz not null default now()
);
create index if not exists pa_notice_room_idx on public.pa_notice (room_key, at desc);

alter table public.pa_snapshot enable row level security;
alter table public.pa_notice enable row level security;

create policy pa_snapshot_sel on public.pa_snapshot for select to authenticated
  using ((select public.pa_staff()) or (is_public and (select public.pa_client(room_key))));
create policy pa_snapshot_ins on public.pa_snapshot for insert to authenticated with check ((select public.pa_staff_w()));
create policy pa_snapshot_upd on public.pa_snapshot for update to authenticated using ((select public.pa_staff_w())) with check ((select public.pa_staff_w()));
create policy pa_snapshot_del on public.pa_snapshot for delete to authenticated using ((select public.pa_staff_w()));

create policy pa_notice_sel on public.pa_notice for select to authenticated using ((select public.pa_can(room_key)));
create policy pa_notice_ins on public.pa_notice for insert to authenticated with check ((select public.pa_staff_w()));
create policy pa_notice_del on public.pa_notice for delete to authenticated using ((select public.pa_staff_w()));

-- 이름은 로그인한 사람에서 채운다.
create or replace function public.pa_by_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.by_id := auth.uid();
  new.by_name := (select p.name from public.profiles p where p.id = auth.uid());
  return new;
end; $$;
create trigger pa_snapshot_by before insert on public.pa_snapshot for each row execute function public.pa_by_fill();
create trigger pa_notice_by   before insert on public.pa_notice   for each row execute function public.pa_by_fill();

-- 공지는 회사 담당자에게 🔔.
create or replace function public.pa_notice_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.pa_notify_clients(new.room_key, 'pa_notice', '📦 결산지원 방 — 공지', left(new.body, 80), new.id);
  return new;
end; $$;
create trigger pa_notice_after after insert on public.pa_notice for each row execute function public.pa_notice_after();

-- 저장소 경로 권한 — 회사는 요청 건 파일과 「회사 공개」 판만 읽는다. 판 올리기는 인덕만(0242 의 직원 갈래).
create or replace function public.pa_file_path_ok(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.pa_staff() then (not p_write or public.pa_staff_w())
                                and exists (select 1 from public.pa_room r where r.key = split_part(p_name, '/', 1))
    when split_part(p_name, '/', 2) = 'snapshots' then
         not p_write and public.pa_client(split_part(p_name, '/', 1))
         and exists (select 1 from public.pa_snapshot s where s.path = p_name and s.is_public)
    else split_part(p_name, '/', 2) = 'requests'
         and (case when p_write then public.pa_client_w(split_part(p_name, '/', 1)) else public.pa_client(split_part(p_name, '/', 1)) end)
         and exists (select 1 from public.pa_request q
                     where q.id::text = split_part(p_name, '/', 3) and q.room_key = split_part(p_name, '/', 1)
                       and (not p_write or not q.closed))
  end;
$$;

revoke all on function public.pa_file_path_ok(text, boolean) from public, anon;
grant execute on function public.pa_file_path_ok(text, boolean) to authenticated;
revoke all on function public.pa_by_fill(), public.pa_notice_after() from public, anon, authenticated;

comment on table public.pa_snapshot is '결산지원 방 진행 현황의 판 — 정산표(wtb) · DSD. 읽은 결과는 parsed. 회사는 is_public 판만.';
comment on table public.pa_notice is '결산지원 방 공지 — 인덕이 쓰고 회사 담당자에게 알린다.';
