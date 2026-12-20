-- 0242 결산지원 방 1단계 — 요청자료 방(설계: docs/결산지원방/설계.md, 사용자 2026-12-20).
--
-- 인덕이 결산 지원(PA)을 하는 회사와 요청자료를 주고받는 방. 감사 업무가 아니다.
-- 방 = 회사 × 사업연도 × 기간 × 별도/연결. 회사를 코드에 박지 않는다(넵튠으로 시작, 다른 PA 회사로 넓힘).
--
-- 누가 무엇을 보나
--   · 인덕 직원: 외부인 · 체험 계정이 아니면 전부 본다. 쓰기는 읽기전용이 아닐 때.
--   · 회사 담당자(client_user): pa_access 로 연결된 방만, 그리고 **2단계 인증(aal2)을 거친 세션만**.
--     상장사 공시 전 결산 자료라 화면 관문(MfaGate)에 기대지 않고 서버에서 막는다.
--   · 내부 메모(엑셀 「비고」)는 따로 표(pa_request_note)에 두어 회사에는 한 줄도 내려가지 않는다.
--     같은 authenticated 역할이라 열 권한으로는 직원/회사를 가를 수 없어서다.
-- 기존 표의 정책은 건드리지 않는다 — 새 표에만 pa_access 조건을 둔다(is_external() 은 client_user 에게 참, 0190).
--
-- 회사가 하는 일(파일 올리기 · 대화 · 해당 없음)은 표에 직접 쓰지 않고, 파일·대화는 각 표에 넣기만,
-- 해당 없음은 pa_request_na() 로만 한다. 상태 「제출」은 파일이 들어오면 트리거가 바꾼다.

-- ── 판정 함수 ───────────────────────────────────────────────────────────────
create or replace function public.pa_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(not public.is_external() and not public.is_sandbox(), false);
$$;

create or replace function public.pa_staff_w() returns boolean
language sql stable security definer set search_path = public as $$
  select public.pa_staff() and not coalesce(public.is_readonly(), false);
$$;

create table if not exists public.pa_room (
  key          text primary key check (key ~ '^[a-z0-9-]{2,60}$'),
  entity_id    uuid references public.biz_entity (id) on delete set null,
  name         text not null,                         -- 회사에 보이는 이름(회사는 biz_entity 를 못 읽는다)
  fy           int  not null check (fy between 2020 and 2100),
  period       text not null check (period in ('온기', '반기', '1분기', '3분기')),
  scope        text not null check (scope in ('별도', '연결')),
  cpa_id       uuid references auth.users (id) on delete set null,
  cpa_name     text,
  status       text not null default '진행' check (status in ('진행', '닫힘')),
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists pa_room_uniq on public.pa_room (entity_id, fy, period, scope) where entity_id is not null;

create table if not exists public.pa_access (
  user_id     uuid not null references auth.users (id) on delete cascade,
  room_key    text not null references public.pa_room (key) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, room_key)
);
create index if not exists pa_access_room_idx on public.pa_access (room_key);

-- 회사 담당자로서 이 방을 볼 수 있는가 — 연결돼 있고 2단계 인증을 거친 세션.
create or replace function public.pa_client(p_room text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
     and exists (select 1 from public.pa_access a where a.user_id = auth.uid() and a.room_key = p_room);
$$;

create or replace function public.pa_can(p_room text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.pa_staff() or public.pa_client(p_room);
$$;

-- 회사가 쓸 수 있는 방인가 — 볼 수 있고, 방이 진행 중.
create or replace function public.pa_client_w(p_room text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.pa_client(p_room)
     and exists (select 1 from public.pa_room r where r.key = p_room and r.status = '진행');
$$;

-- ── 요청 건 ─────────────────────────────────────────────────────────────────
create table if not exists public.pa_request (
  id          uuid primary key default gen_random_uuid(),
  room_key    text not null references public.pa_room (key) on delete cascade,
  no          int  not null,
  category    text not null default '',
  content     text not null default '',
  reason      text not null default '',
  target      text not null default '',               -- 엑셀 「요청 대상」
  due_text    text not null default '',               -- 엑셀 「기한(안)」 그대로(「12월 중」 같은 글)
  due_date    date,                                   -- 날짜로 읽힐 때만 — 「기한 지남」을 센다
  status      text not null default '요청' check (status in ('요청', '제출', '확인', '보완요청', '해당없음')),
  status_at   timestamptz,
  status_by   text,
  closed      boolean not null default false,         -- 엑셀에서 빠진 No — 지우지 않고 닫아 둔다(파일이 붙어 있을 수 있다)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (room_key, no)
);

-- 내부 메모(엑셀 「비고」) — 인덕만. 회사 정책이 아예 없다.
create table if not exists public.pa_request_note (
  request_id  uuid primary key references public.pa_request (id) on delete cascade,
  room_key    text not null references public.pa_room (key) on delete cascade,
  memo        text not null default '',
  updated_at  timestamptz not null default now()
);

create table if not exists public.pa_request_file (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.pa_request (id) on delete cascade,
  room_key    text not null references public.pa_room (key) on delete cascade,
  path        text not null unique,                   -- storage pa-room 버킷 경로
  name        text not null,                          -- 원래 파일 이름
  size        bigint not null default 0,
  by_id       uuid default auth.uid() references auth.users (id) on delete set null,
  by_name     text,
  by_side     text check (by_side in ('인덕', '회사')),
  at          timestamptz not null default now()
);
create index if not exists pa_request_file_req_idx on public.pa_request_file (request_id);

create table if not exists public.pa_request_msg (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.pa_request (id) on delete cascade,
  room_key    text not null references public.pa_room (key) on delete cascade,
  body        text not null check (length(btrim(body)) > 0 and length(body) <= 4000),
  by_id       uuid default auth.uid() references auth.users (id) on delete set null,
  by_name     text,
  by_side     text check (by_side in ('인덕', '회사')),
  at          timestamptz not null default now()
);
create index if not exists pa_request_msg_req_idx on public.pa_request_msg (request_id, at);

-- ── RLS ─────────────────────────────────────────────────────────────────────
alter table public.pa_room enable row level security;
alter table public.pa_access enable row level security;
alter table public.pa_request enable row level security;
alter table public.pa_request_note enable row level security;
alter table public.pa_request_file enable row level security;
alter table public.pa_request_msg enable row level security;

create policy pa_room_sel on public.pa_room for select to authenticated using ((select public.pa_can(key)));
create policy pa_room_ins on public.pa_room for insert to authenticated with check ((select public.pa_staff_w()));
create policy pa_room_upd on public.pa_room for update to authenticated using ((select public.pa_staff_w())) with check ((select public.pa_staff_w()));
create policy pa_room_del on public.pa_room for delete to authenticated using ((select public.pa_staff_w()));

-- 자기 연결은 2단계 인증 전에도 보인다 — 「결산지원 방이 있으니 인증부터」라고 안내하려고. 방 내용은 pa_room 에서 막힌다.
create policy pa_access_sel on public.pa_access for select to authenticated using (user_id = (select auth.uid()) or (select public.pa_staff()));
create policy pa_access_ins on public.pa_access for insert to authenticated with check ((select public.pa_staff_w()));
create policy pa_access_del on public.pa_access for delete to authenticated using ((select public.pa_staff_w()));

create policy pa_request_sel on public.pa_request for select to authenticated using ((select public.pa_can(room_key)));
create policy pa_request_ins on public.pa_request for insert to authenticated with check ((select public.pa_staff_w()));
create policy pa_request_upd on public.pa_request for update to authenticated using ((select public.pa_staff_w())) with check ((select public.pa_staff_w()));
create policy pa_request_del on public.pa_request for delete to authenticated using ((select public.pa_staff_w()));

create policy pa_request_note_sel on public.pa_request_note for select to authenticated using ((select public.pa_staff()));
create policy pa_request_note_all on public.pa_request_note for all to authenticated using ((select public.pa_staff_w())) with check ((select public.pa_staff_w()));

create policy pa_request_file_sel on public.pa_request_file for select to authenticated using ((select public.pa_can(room_key)));
create policy pa_request_file_ins on public.pa_request_file for insert to authenticated
  with check (((select public.pa_staff_w()) or (select public.pa_client_w(room_key))) and by_id = (select auth.uid()));
-- 잘못 올린 파일 — 인덕은 언제든, 올린 사람은 인덕이 「확인」하기 전까지만 지운다.
create policy pa_request_file_del on public.pa_request_file for delete to authenticated
  using ((select public.pa_staff_w())
         or (by_id = (select auth.uid()) and (select public.pa_client_w(room_key))
             and exists (select 1 from public.pa_request q where q.id = request_id and q.status <> '확인')));

create policy pa_request_msg_sel on public.pa_request_msg for select to authenticated using ((select public.pa_can(room_key)));
create policy pa_request_msg_ins on public.pa_request_msg for insert to authenticated
  with check (((select public.pa_staff_w()) or (select public.pa_client_w(room_key))) and by_id = (select auth.uid()));

-- ── 트리거 ──────────────────────────────────────────────────────────────────
-- 파일 · 대화: 방 키는 요청 건에서, 이름 · 편은 로그인한 사람에서 채운다(회사가 남의 방 키를 적어 넣지 못하게).
create or replace function public.pa_child_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select q.room_key into new.room_key from public.pa_request q where q.id = new.request_id and not q.closed;
  if new.room_key is null then raise exception '닫혔거나 없는 요청 건입니다.'; end if;
  new.by_id := auth.uid();
  new.by_name := (select p.name from public.profiles p where p.id = auth.uid());
  new.by_side := case when public.pa_staff() then '인덕' else '회사' end;
  return new;
end; $$;

create trigger pa_request_file_fill before insert on public.pa_request_file for each row execute function public.pa_child_fill();
create trigger pa_request_msg_fill  before insert on public.pa_request_msg  for each row execute function public.pa_child_fill();

-- 이 방의 회사 담당자 전원에게 알림.
create or replace function public.pa_notify_clients(p_room text, p_kind text, p_title text, p_body text, p_entity uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select a.user_id from public.pa_access a where a.room_key = p_room loop
    perform public.notify_user(u, p_kind, p_title, p_body, 'pa', p_entity);
  end loop;
end; $$;

-- 파일이 들어오면 「제출」로, 회사가 올렸으면 담당 회계사에게 알림.
create or replace function public.pa_file_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare q public.pa_request; r public.pa_room;
begin
  select * into q from public.pa_request where id = new.request_id;
  select * into r from public.pa_room where key = new.room_key;
  if q.status in ('요청', '보완요청', '해당없음') then
    update public.pa_request set status = '제출', status_at = now(), status_by = new.by_name, updated_at = now() where id = q.id;
  end if;
  if new.by_side = '회사' then
    perform public.notify_user(r.cpa_id, 'pa_upload', '📦 결산지원 방 — 자료 제출',
      format('%s No.%s %s — %s', r.name, q.no, left(q.content, 40), new.name), 'pa', q.id);
  end if;
  return new;
end; $$;
create trigger pa_request_file_after after insert on public.pa_request_file for each row execute function public.pa_file_after();

-- 대화 — 회사가 쓰면 담당 회계사에게, 인덕이 쓰면 회사 담당자에게.
create or replace function public.pa_msg_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare q public.pa_request; r public.pa_room;
begin
  select * into q from public.pa_request where id = new.request_id;
  select * into r from public.pa_room where key = new.room_key;
  if new.by_side = '회사' then
    perform public.notify_user(r.cpa_id, 'pa_msg', '📦 결산지원 방 — 회사 메모',
      format('%s No.%s — %s', r.name, q.no, left(new.body, 60)), 'pa', q.id);
  else
    perform public.pa_notify_clients(r.key, 'pa_msg', '📦 결산지원 방 — 인덕 메모',
      format('No.%s — %s', q.no, left(new.body, 60)), q.id);
  end if;
  return new;
end; $$;
create trigger pa_request_msg_after after insert on public.pa_request_msg for each row execute function public.pa_msg_after();

-- 인덕이 「보완요청」으로 바꾸면 회사 담당자에게.
create or replace function public.pa_request_status_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = '보완요청' and old.status is distinct from '보완요청' then
    perform public.pa_notify_clients(new.room_key, 'pa_supplement', '📦 결산지원 방 — 보완 요청',
      format('No.%s %s', new.no, left(new.content, 50)), new.id);
  end if;
  return new;
end; $$;
create trigger pa_request_status_after after update of status on public.pa_request for each row execute function public.pa_request_status_after();

-- 회사가 「해당 없음」을 표시하거나 거둔다. 인덕 직원도 같은 함수를 쓸 수 있다.
create or replace function public.pa_request_na(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare q public.pa_request; r public.pa_room; who text;
begin
  select * into q from public.pa_request where id = p_id;
  if q.id is null or q.closed then raise exception '없거나 닫힌 요청 건입니다.'; end if;
  if not (public.pa_staff_w() or public.pa_client_w(q.room_key)) then raise exception '권한이 없습니다.'; end if;
  who := (select p.name from public.profiles p where p.id = auth.uid());
  if p_on and q.status in ('요청', '보완요청') then
    update public.pa_request set status = '해당없음', status_at = now(), status_by = who, updated_at = now() where id = p_id;
    if not public.pa_staff() then
      select * into r from public.pa_room where key = q.room_key;
      perform public.notify_user(r.cpa_id, 'pa_na', '📦 결산지원 방 — 해당 없음 표시',
        format('%s No.%s %s', r.name, q.no, left(q.content, 40)), 'pa', q.id);
    end if;
  elsif not p_on and q.status = '해당없음' then
    update public.pa_request set status = '요청', status_at = now(), status_by = who, updated_at = now() where id = p_id;
  end if;
end; $$;

-- ── 저장소 ──────────────────────────────────────────────────────────────────
-- 경로: <방키>/requests/<요청건id>/<임의id>.<확장자> (원래 이름은 pa_request_file.name).
-- 50MB = 지금 요금제(무료)의 파일당 상한. 전체 1GB 를 다른 버킷과 함께 쓴다(2026-12-21 약 405MB).
insert into storage.buckets (id, name, public, file_size_limit)
values ('pa-room', 'pa-room', false, 52428800)
on conflict (id) do nothing;

create or replace function public.pa_file_path_ok(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.pa_staff() then (not p_write or public.pa_staff_w())
                                and exists (select 1 from public.pa_room r where r.key = split_part(p_name, '/', 1))
    else split_part(p_name, '/', 2) = 'requests'
         and (case when p_write then public.pa_client_w(split_part(p_name, '/', 1)) else public.pa_client(split_part(p_name, '/', 1)) end)
         and exists (select 1 from public.pa_request q
                     where q.id::text = split_part(p_name, '/', 3) and q.room_key = split_part(p_name, '/', 1)
                       and (not p_write or not q.closed))
  end;
$$;

drop policy if exists "pa_room_file_read" on storage.objects;
create policy "pa_room_file_read" on storage.objects for select to authenticated
  using (bucket_id = 'pa-room' and (select public.pa_file_path_ok(name, false)));
drop policy if exists "pa_room_file_insert" on storage.objects;
create policy "pa_room_file_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'pa-room' and (select public.pa_file_path_ok(name, true)));
-- 지우기는 표(pa_request_file)의 규칙과 같게: 인덕은 언제든, 올린 사람은 「확인」 전까지. 덮어쓰기 정책은 두지 않는다.
drop policy if exists "pa_room_file_delete" on storage.objects;
create policy "pa_room_file_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'pa-room' and (
    (select public.pa_staff_w())
    or (owner_id = (select auth.uid())::text and (select public.pa_file_path_ok(name, true))
        and exists (select 1 from public.pa_request q where q.id::text = split_part(name, '/', 3) and q.status <> '확인'))));

-- ── 함수 실행 권한 — 공개 실행부터 거둔다(0150) ─────────────────────────────
revoke all on function public.pa_staff(), public.pa_staff_w(), public.pa_client(text), public.pa_can(text), public.pa_client_w(text),
  public.pa_file_path_ok(text, boolean), public.pa_request_na(uuid, boolean) from public, anon;
grant execute on function public.pa_staff(), public.pa_staff_w(), public.pa_client(text), public.pa_can(text), public.pa_client_w(text),
  public.pa_file_path_ok(text, boolean), public.pa_request_na(uuid, boolean) to authenticated;
revoke all on function public.pa_child_fill(), public.pa_file_after(), public.pa_msg_after(), public.pa_request_status_after(),
  public.pa_notify_clients(text, text, text, text, uuid) from public, anon, authenticated;

comment on table public.pa_room is '결산지원 방 — 회사 × 사업연도 × 기간 × 별도/연결. 회사 담당자는 pa_access + 2단계 인증(aal2)으로만 본다.';
comment on table public.pa_request is '결산지원 방 요청자료 — 엑셀(No 열쇠)로 만들고 다시 올리면 문구·기한만 고친다. 상태·파일·대화는 시스템이 원본.';
comment on table public.pa_request_note is '요청자료 내부 메모(엑셀 「비고」) — 인덕 직원만. 회사에는 내려가지 않는다.';
