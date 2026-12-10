-- 0231 직원 급여계좌 (사용자 2026-12-10 「조회권한은 superuser 인 나만」, 입력도 대표님만)
--
-- ── 지키는 것 ────────────────────────────────────────────
--  · 따로 둔 표. profiles 에 열을 붙이면 profiles 를 읽는 모든 화면이 노출 경로가 된다.
--  · 표는 RLS 를 켜고 정책을 **하나도 두지 않는다** + anon·authenticated 권한 전부 회수.
--    읽고 쓰는 길은 아래 SECURITY DEFINER 함수뿐이고, 함수마다 is_superuser() 를 본다.
--  · 계좌번호는 pgcrypto 로 암호화. 키는 거래처용(biz_pii_key)과 **다른** vault 키(payroll_key) —
--    거래처 쪽 열람권(회계사·팀장)이 넓어져도 급여계좌에는 닿지 않는다.
--  · 목록에는 끝 4자리만. 전체 번호는 payroll_account_reveal 로 한 건씩, **2차 인증(aal2)** 을
--    마친 세션에서만 풀리고, 열 때마다 접속기록(log_access)에 대상 직원과 함께 남는다.
--  · 퇴사일(left_at)이 적히면 보존기한(5년) 뒤 「보존기한 · 파기」 화면에서 행째 파기한다.
--
-- 근거: 급여 지급은 근로계약 이행 → 개인정보 보호법 제15조제1항제4호(별도 동의 불요).
--       보존 — 국세기본법 제85조의3제2항(5년) 준용. 근로기준법 제42조 임금대장 3년보다 긴 쪽.

-- ── 0. 암호화 키(vault) — 파일에 평문 키를 남기지 않고 난수로 ──
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'payroll_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'payroll_key',
      'JAYTAX 직원 급여계좌 대칭암호화 키 — 자동생성, 거래처 키와 분리. 회전 시 재암호화 필요');
  end if;
end $$;

create or replace function public.payroll_key()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'payroll_key' limit 1;
$$;
revoke all on function public.payroll_key() from public, anon, authenticated;

-- ── 1. 표 ───────────────────────────────────────────────
create table if not exists public.staff_payroll_account (
  id            uuid primary key default gen_random_uuid(),
  staff_name    text not null,                         -- 직원 이름(앱 계정이 없는 직원도 있어 글자로)
  profile_id    uuid references public.profiles(id) on delete set null,
  bank          text not null,                         -- 은행명
  account_enc   bytea not null,                        -- 계좌번호(암호문)
  account_last4 text not null,                         -- 화면 표시용 끝 4자리
  holder        text,                                  -- 예금주(본인과 다를 때만 의미)
  memo          text,
  left_at       date,                                  -- 퇴사일 — 보존기한 기산
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid
);
comment on table public.staff_payroll_account is
  '직원 급여계좌 — 최고관리자 전용. 직접 접근 불가, payroll_account_* 함수로만. 계좌번호는 payroll_key 로 암호화.';

alter table public.staff_payroll_account enable row level security;
revoke all on public.staff_payroll_account from anon, authenticated;

-- ── 2. 목록 — 끝 4자리만 ────────────────────────────────
create or replace function public.payroll_account_list()
returns table(id uuid, staff_name text, profile_id uuid, bank text, account_last4 text,
              holder text, memo text, left_at date, updated_at timestamptz, updated_by_name text)
language plpgsql stable security definer set search_path = public as $fn$
begin
  if not public.is_superuser() then raise exception '급여계좌는 최고관리자만 볼 수 있습니다'; end if;
  return query
    select a.id, a.staff_name, a.profile_id, a.bank, a.account_last4, a.holder, a.memo, a.left_at,
           a.updated_at, (select p.name from public.profiles p where p.id = a.updated_by)
      from public.staff_payroll_account a
     order by (a.left_at is not null), a.staff_name;
end $fn$;

-- ── 3. 등록·수정 — p_account 가 null 이면 번호는 그대로 둔다 ──
create or replace function public.payroll_account_save(
  p_id uuid, p_staff_name text, p_profile_id uuid, p_bank text, p_account text,
  p_holder text, p_memo text, p_left_at date
) returns uuid
language plpgsql volatile security definer set search_path = public as $fn$
declare v_id uuid := p_id; v_digits text; v_acc text;
begin
  if not public.is_superuser() then raise exception '급여계좌는 최고관리자만 등록할 수 있습니다'; end if;
  if coalesce(btrim(p_staff_name), '') = '' then raise exception '직원 이름을 적어 주세요'; end if;
  if coalesce(btrim(p_bank), '') = '' then raise exception '은행을 적어 주세요'; end if;

  v_acc := nullif(btrim(p_account), '');
  if v_acc is not null then
    v_digits := regexp_replace(v_acc, '\D', '', 'g');
    if length(v_digits) < 8 or length(v_digits) > 20 then
      raise exception '계좌번호는 숫자 8~20자리여야 합니다';
    end if;
    if v_acc !~ '^[0-9 -]+$' then raise exception '계좌번호에는 숫자와 - 만 쓸 수 있습니다'; end if;
  end if;

  if v_id is null then
    if v_acc is null then raise exception '계좌번호를 적어 주세요'; end if;
    insert into public.staff_payroll_account
      (staff_name, profile_id, bank, account_enc, account_last4, holder, memo, left_at, updated_by)
    values
      (btrim(p_staff_name), p_profile_id, btrim(p_bank),
       extensions.pgp_sym_encrypt(v_acc, public.payroll_key()), right(v_digits, 4),
       nullif(btrim(p_holder), ''), nullif(btrim(p_memo), ''), p_left_at, auth.uid())
    returning staff_payroll_account.id into v_id;
  else
    update public.staff_payroll_account a set
      staff_name = btrim(p_staff_name), profile_id = p_profile_id, bank = btrim(p_bank),
      account_enc   = case when v_acc is null then a.account_enc
                           else extensions.pgp_sym_encrypt(v_acc, public.payroll_key()) end,
      account_last4 = case when v_acc is null then a.account_last4 else right(v_digits, 4) end,
      holder = nullif(btrim(p_holder), ''), memo = nullif(btrim(p_memo), ''), left_at = p_left_at,
      updated_at = now(), updated_by = auth.uid()
     where a.id = v_id;
    if not found then raise exception '없는 급여계좌입니다'; end if;
  end if;

  -- 번호 자체는 기록에 남기지 않는다.
  perform public.log_access('payroll_save', 'staff_payroll_account', v_id, btrim(p_staff_name), null,
                            jsonb_build_object('new', p_id is null, 'account_changed', v_acc is not null));
  return v_id;
end $fn$;

-- ── 4. 전체 번호 열람 — 2차 인증 세션만, 한 건씩, 기록 ──
create or replace function public.payroll_account_reveal(p_id uuid, p_reason text default null)
returns text
language plpgsql volatile security definer set search_path = public as $fn$
declare v bytea; v_name text;
begin
  if not public.is_superuser() then raise exception '급여계좌는 최고관리자만 볼 수 있습니다'; end if;
  select a.account_enc, a.staff_name into v, v_name from public.staff_payroll_account a where a.id = p_id;
  if v_name is null then raise exception '없는 급여계좌입니다'; end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    perform public.log_access('reveal_denied', 'staff_payroll_account', p_id, v_name, p_reason,
                              jsonb_build_object('why', '2차 인증 없음'));
    raise exception '전체 계좌번호는 2차 인증을 마친 뒤에 볼 수 있습니다 — 우측 위 내 계정에서 2차 인증을 등록해 주세요';
  end if;
  perform public.log_access('reveal_payroll_account', 'staff_payroll_account', p_id, v_name, p_reason, null);
  return extensions.pgp_sym_decrypt(v, public.payroll_key());
end $fn$;

-- ── 5. 지우기(잘못 넣은 것) — 퇴사자는 지우지 말고 퇴사일을 적어 보존기한을 따른다 ──
create or replace function public.payroll_account_delete(p_id uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = public as $fn$
declare v_name text;
begin
  if not public.is_superuser() then raise exception '급여계좌는 최고관리자만 지울 수 있습니다'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception '지우는 사유를 적어 주세요'; end if;
  delete from public.staff_payroll_account a where a.id = p_id returning a.staff_name into v_name;
  if v_name is null then raise exception '없는 급여계좌입니다'; end if;
  perform public.log_access('payroll_delete', 'staff_payroll_account', p_id, v_name, p_reason, null);
end $fn$;

-- create function 은 PUBLIC 에 EXECUTE 를 준다(0150) — 먼저 회수.
revoke all on function public.payroll_account_list() from public, anon;
revoke all on function public.payroll_account_save(uuid, text, uuid, text, text, text, text, date) from public, anon;
revoke all on function public.payroll_account_reveal(uuid, text) from public, anon;
revoke all on function public.payroll_account_delete(uuid, text) from public, anon;
grant execute on function public.payroll_account_list() to authenticated;
grant execute on function public.payroll_account_save(uuid, text, uuid, text, text, text, text, date) to authenticated;
grant execute on function public.payroll_account_reveal(uuid, text) to authenticated;
grant execute on function public.payroll_account_delete(uuid, text) to authenticated;

-- ── 6. 보존기한 — 퇴사 후 5년이면 행째 파기 ─────────────
insert into public.retention_policy
  (key, label, table_name, date_col, months, basis, destroy_ok, note, mode, where_sql)
values
  ('staff_payroll_account', '직원 급여계좌', 'staff_payroll_account', 'left_at', 60,
   '퇴사 후 5년(국세기본법 제85조의3제2항 준용 — 근로기준법 제42조 임금대장 3년보다 긴 쪽)', true,
   '재직 중인 직원은 대상이 아니다 — 퇴사일을 적은 것만 센다.',
   'row', 'left_at is not null and left_at < {cutoff}')
on conflict (key) do update set
  label = excluded.label, table_name = excluded.table_name, date_col = excluded.date_col,
  months = excluded.months, basis = excluded.basis, destroy_ok = excluded.destroy_ok,
  note = excluded.note, mode = excluded.mode, where_sql = excluded.where_sql, updated_at = now();

-- 파기 대상 펼쳐 보기(0188)에 급여계좌의 「알아볼 이름」을 더한다. 번호는 내놓지 않는다.
create or replace function public.retention_due_list(p_key text)
returns table(label text, detail text, at text)
language plpgsql stable security definer set search_path = public as $fn$
declare p record; v_cut date; v_where text; v_sel text;
begin
  if not coalesce((select role = 'superuser' from public.profiles where id = auth.uid()), false) then
    raise exception '보존·파기 대상을 볼 권한이 없습니다'; end if;
  select * into p from public.retention_policy rp where rp.key = p_key;
  if p is null then raise exception '알 수 없는 보존정책입니다: %', p_key; end if;
  if p.mode = 'keep' or p.where_sql is null then return; end if;
  v_cut := (current_date - make_interval(months => p.months))::date;
  v_where := replace(p.where_sql, '{cutoff}', quote_literal(v_cut));

  v_sel := case p.table_name
    when 'biz_place' then
      $s$(select e.code || ' ' || e.name from public.biz_entity e where e.id = t.entity_id),
         coalesce(t.place_name, '') || ' · ' || coalesce(t.status, '') || coalesce(' ' || t.status_month, ''),
         coalesce(t.status_month, '')$s$
    when 'biz_entity' then
      $s$t.code || ' ' || t.name, coalesce(t.kind, ''), to_char(t.created_at, 'YYYY-MM-DD')$s$
    when 'biz_representative' then
      $s$(select e.code || ' ' || e.name from public.biz_entity e where e.id = t.entity_id),
         '대표자 ' || coalesce(t.rep_name, ''), to_char(t.created_at, 'YYYY-MM-DD')$s$
    when 'biz_contact' then
      $s$(select e.code || ' ' || e.name from public.biz_entity e where e.id = t.entity_id),
         coalesce(t.contact_name, '') || coalesce(' · ' || t.position, ''), coalesce(t.left_at::text, '')$s$
    when 'login_attempt' then
      $s$coalesce(t.email, ''), (case when t.ok then '성공' else '실패' end)::text, to_char(t.at, 'YYYY-MM-DD HH24:MI')$s$
    when 'access_log' then
      $s$coalesce(t.actor_name, ''), coalesce(t.action, '') || coalesce(' · ' || t.target, ''), to_char(t.at, 'YYYY-MM-DD HH24:MI')$s$
    when 'staff_payroll_account' then
      $s$t.staff_name, coalesce(t.bank, '') || ' ****' || t.account_last4, coalesce(t.left_at::text, '')$s$
    else
      $s$t.id::text, ''::text, ''::text$s$
  end;
  v_sel := regexp_replace(v_sel, '\mt\.', p.table_name || '.', 'g');
  return query execute format(
    'select %s from public.%I as %I where %s order by 1, 3 limit 300', v_sel, p.table_name, p.table_name, v_where);
end $fn$;

revoke all on function public.retention_due_list(text) from public, anon;
grant execute on function public.retention_due_list(text) to authenticated;
