-- 0244 결산지원 방 3단계 — 연결 방 · ③ 종속회사 연결 패키지(설계 §6, 사용자 2026-12-22 결정).
--
-- 결정: 연결 방에 「패키지 칸」을 더한다 · 패키지는 넵튠 담당자가 모아서 올린다(종속회사 계정 없음) · 연결 방 담당은 김준성.
-- 패키지 한 곳 = 요청 한 건(pa_request.kind = 'pkg', content = 종속회사 이름)으로 둔다 — 파일 · 대화 · 상태 ·
-- 권한(RLS · 저장소 경로) · 알림을 요청자료와 그대로 같이 쓴다. 번호는 종류마다 따로(요청자료 엑셀의 No 와 섞이지 않게).
-- 파일을 올릴 때 브라우저가 읽은 요약(paPkgRead — 회사 · 기간 · TB 합계 · 차대 일치)을 parsed 에 함께 둔다.

alter table public.pa_request add column if not exists kind text not null default 'req' check (kind in ('req', 'pkg'));
alter table public.pa_request drop constraint if exists pa_request_room_key_no_key;
alter table public.pa_request add constraint pa_request_room_kind_no_key unique (room_key, kind, no);
comment on column public.pa_request.kind is 'req = 요청자료(엑셀 No) · pkg = 연결 방의 종속회사 패키지(content = 회사 이름)';

alter table public.pa_request_file add column if not exists parsed jsonb;
comment on column public.pa_request_file.parsed is '패키지 파일 — 브라우저가 읽은 요약(paPkgRead). 요청자료 파일은 null.';

-- 알림 문구 — 패키지는 「No.n」 대신 「패키지 회사」.
create or replace function public.pa_request_label(q public.pa_request) returns text
language sql immutable set search_path = public as $$
  select case when q.kind = 'pkg' then '패키지 ' || q.content else format('No.%s %s', q.no, left(q.content, 40)) end;
$$;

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
      format('%s %s — %s', r.name, public.pa_request_label(q), new.name), 'pa', q.id);
  end if;
  return new;
end; $$;

create or replace function public.pa_msg_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare q public.pa_request; r public.pa_room;
begin
  select * into q from public.pa_request where id = new.request_id;
  select * into r from public.pa_room where key = new.room_key;
  if new.by_side = '회사' then
    perform public.notify_user(r.cpa_id, 'pa_msg', '📦 결산지원 방 — 회사 메모',
      format('%s %s — %s', r.name, public.pa_request_label(q), left(new.body, 60)), 'pa', q.id);
  else
    perform public.pa_notify_clients(r.key, 'pa_msg', '📦 결산지원 방 — 인덕 메모',
      format('%s — %s', public.pa_request_label(q), left(new.body, 60)), q.id);
  end if;
  return new;
end; $$;

create or replace function public.pa_request_status_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = '보완요청' and old.status is distinct from '보완요청' then
    perform public.pa_notify_clients(new.room_key, 'pa_supplement', '📦 결산지원 방 — 보완 요청',
      public.pa_request_label(new), new.id);
  end if;
  return new;
end; $$;

revoke all on function public.pa_request_label(public.pa_request) from public, anon, authenticated;
revoke all on function public.pa_file_after(), public.pa_msg_after(), public.pa_request_status_after() from public, anon, authenticated;
