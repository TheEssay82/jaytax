-- 결산지원 방 — 회사 계정 2단계 인증 초기화(대표님 2026-12-26, 점검 7번 (나)).
-- 회사 계정 하나를 여럿이 쓰면 처음 등록 때 함께 QR 을 찍어야 하고, 사람이 늘거나 바뀌면 초기화 뒤 모두 다시 찍는다.
-- 그 초기화를 인덕 화면(방 관리 › 회사 계정)에서 한다. 지우는 것: 그 계정의 인증 앱 등록(auth.mfa_factors)과
-- 로그인 세션(auth.sessions — 이미 들어와 있던 휴대폰 · PC 도 다시 로그인해야 함). 비밀번호는 건드리지 않는다.
-- 누가 · 누구를 · 언제 초기화했는지 pa_mfa_reset_log 에 남긴다(접속기록 · 고시 제8조).

create table if not exists public.pa_mfa_reset_log (
  id        uuid primary key default gen_random_uuid(),
  room_key  text not null,
  user_id   uuid not null,
  user_name text,
  factors   int not null default 0,
  sessions  int not null default 0,
  by_id     uuid default auth.uid(),
  by_name   text,
  at        timestamptz not null default now()
);
alter table public.pa_mfa_reset_log enable row level security;
drop policy if exists pa_mfa_reset_log_sel on public.pa_mfa_reset_log;
create policy pa_mfa_reset_log_sel on public.pa_mfa_reset_log for select to authenticated using ((select public.pa_staff()));
-- 쓰기는 아래 함수만(정책 없음 = 직접 insert · update · delete 불가).

create or replace function public.pa_reset_client_mfa(p_room text, p_user uuid)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_f int; v_s int; v_name text;
begin
  if not public.pa_staff_w() then raise exception '인덕 직원(쓰기 권한)만 초기화할 수 있습니다.'; end if;
  if not exists (select 1 from public.pa_access a where a.room_key = p_room and a.user_id = p_user) then
    raise exception '이 방에 연결된 회사 계정이 아닙니다.';
  end if;
  select coalesce(p.name, p.email) into v_name from public.profiles p where p.id = p_user and p.role = 'client_user';
  if not found then raise exception '회사 담당자 계정만 초기화할 수 있습니다.'; end if;

  delete from auth.mfa_factors where user_id = p_user;  get diagnostics v_f = row_count;
  delete from auth.sessions    where user_id = p_user;  get diagnostics v_s = row_count;

  insert into public.pa_mfa_reset_log (room_key, user_id, user_name, factors, sessions, by_name)
  values (p_room, p_user, v_name, v_f, v_s, (select coalesce(name, email) from public.profiles where id = auth.uid()));
  return json_build_object('factors', v_f, 'sessions', v_s);
end; $$;

revoke all on function public.pa_reset_client_mfa(text, uuid) from public, anon;
grant execute on function public.pa_reset_client_mfa(text, uuid) to authenticated;

comment on table public.pa_mfa_reset_log is '결산지원 방 회사 계정 2단계 인증 초기화 기록 — 누가 · 누구를 · 언제. 인덕 직원만 읽음, 쓰기는 pa_reset_client_mfa 만.';
