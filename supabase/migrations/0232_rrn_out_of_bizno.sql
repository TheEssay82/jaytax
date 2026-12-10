-- 0232 사업자번호 칸의 주민등록번호 정리 (사용자 2026-12-10 「사업자번호 칸 주민번호 9건도 고쳐주세요」)
--
-- 사업자 없는 개인 9곳은 biz_place.biz_reg_no 에 주민번호가 평문으로 들어가 있었다(0050 설계는
-- no_biz=true + biz_entity.resident_no_enc 암호화). 같은 번호가 따라 복사된 곳도 있었다 —
-- 예전 거래처 표(clients.tax_id) · 청구기록 스냅숏(billing_records.payload) ·
-- 거래처 변경로그(biz_audit_log.before/after) · ERP 거래전표(biz_erp_slip.biz_no).
--
-- ── 고치는 법 ────────────────────────────────────────────
--  1) 원본 보존: 거래처(biz_entity.resident_no_enc)에 암호화본이 없으면 먼저 옮겨 넣는다.
--  2) 평문 자리는 「900101-1******」 로 가린다. 앞 7자리(생년월일·성별)는 남긴다 —
--     ERP 전표와 거래처를 잇는 열쇠로 쓰인다(ERP 엑셀에는 주민번호가 그대로 온다).
--     우리 거래처 200여 곳에서 생년월일·성별·사업자없음이 겹칠 일은 사실상 없다.
--  3) **암호화본이 있는 번호만** 가린다. 암호화본이 없거나 다른 번호(옛 거래처 한홍택 ·
--     황유민 2024 청구기록)는 가리면 원본이 사라지므로 이번에는 두고 사용자에게 묻는다.
--  4) 다시 들어오지 않게 트리거:
--     · biz_place — 사업자번호 칸에 주민번호가 오면 거래처 암호화 칸으로 옮기고 가린다(no_biz=true).
--       거래처에 이미 **다른** 주민번호가 있으면 막는다(어느 쪽이 맞는지 사람이 봐야 한다).
--     · biz_erp_slip · clients · billing_records — 들어오는 순간 가린다.
--     · biz_audit_log 은 biz_place 의 BEFORE 트리거 뒤 행 이미지를 적으므로 저절로 가려진다.

-- ── 가리기 함수 ─────────────────────────────────────────
-- 생년월일(월 01~12 · 일 01~31)과 성별 자리(1~8)까지 맞아야 주민번호로 본다 — 금액 같은 숫자를 건드리지 않게.
create or replace function public.rrn_re() returns text language sql immutable as $$
  select '(?<![0-9])([0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01]))-?([1-8])[0-9]{6}(?![0-9])'
$$;

create or replace function public.mask_rrn(t text) returns text language sql immutable as $$
  select case when t is null then null else regexp_replace(t, public.rrn_re(), '\1-\2******', 'g') end
$$;

create or replace function public.is_rrn(t text) returns boolean language sql immutable as $$
  select coalesce(btrim(t) ~ ('^' || public.rrn_re() || '$'), false)
$$;

-- ── 1. 원본 보존 — 거래처 암호화 칸이 비어 있으면 사업장 사업자번호의 주민번호를 옮긴다 ──
update public.biz_entity e
   set resident_no_enc = public.biz_encrypt(p.biz_reg_no)
  from public.biz_place p
 where p.entity_id = e.id and e.kind = '개인' and e.resident_no_enc is null and public.is_rrn(p.biz_reg_no);

-- 암호화본 목록(숫자만) — 이것과 같은 번호만 가린다.
drop table if exists _kept_rrn;
create temporary table _kept_rrn as
  select distinct regexp_replace(extensions.pgp_sym_decrypt(x.enc, public.biz_pii_key()), '[^0-9]', '', 'g') as d
    from (select resident_no_enc enc from public.biz_entity where resident_no_enc is not null
          union all
          select resident_no_enc from public.biz_representative where resident_no_enc is not null) x;

create or replace function pg_temp.mask_kept(t text) returns text language plpgsql as $$
declare k record; v text := t;
begin
  if v is null or v !~ public.rrn_re() then return v; end if;
  for k in select d from _kept_rrn where length(d) = 13 loop
    v := regexp_replace(v, '(?<![0-9])' || left(k.d, 6) || '-?' || substr(k.d, 7, 1) || right(k.d, 6) || '(?![0-9])',
                        left(k.d, 6) || '-' || substr(k.d, 7, 1) || '******', 'g');
  end loop;
  return v;
end $$;

-- ── 2. 평문 자리 가리기 ──────────────────────────────────
-- 변경로그에 「수정」 줄이 생기지 않게 biz_place 의 감사 트리거는 잠시 끈다(값은 같은 사람의 같은 번호다).
alter table public.biz_place disable trigger trg_biz_place_audit;
update public.biz_place set biz_reg_no = pg_temp.mask_kept(biz_reg_no), no_biz = true
 where public.is_rrn(biz_reg_no) and pg_temp.mask_kept(biz_reg_no) <> biz_reg_no;
alter table public.biz_place enable trigger trg_biz_place_audit;

update public.biz_erp_slip set biz_no = pg_temp.mask_kept(biz_no)
 where biz_no ~ public.rrn_re() and pg_temp.mask_kept(biz_no) <> biz_no;

alter table public.clients disable trigger trg_clients_member_guard;
alter table public.clients disable trigger trg_clients_updated;
update public.clients set tax_id = pg_temp.mask_kept(tax_id)
 where tax_id ~ public.rrn_re() and pg_temp.mask_kept(tax_id) <> tax_id;
alter table public.clients enable trigger trg_clients_member_guard;
alter table public.clients enable trigger trg_clients_updated;

alter table public.billing_records disable trigger trg_billing_updated;
update public.billing_records set payload = pg_temp.mask_kept(payload::text)::jsonb
 where payload::text ~ public.rrn_re() and pg_temp.mask_kept(payload::text) <> payload::text;
alter table public.billing_records enable trigger trg_billing_updated;

update public.biz_audit_log set
  before = case when before is null then null else pg_temp.mask_kept(before::text)::jsonb end,
  after  = case when after  is null then null else pg_temp.mask_kept(after::text)::jsonb end
 where coalesce(before::text, '') || coalesce(after::text, '') ~ public.rrn_re();

drop table if exists _kept_rrn;

-- ── 3. 다시 들어오지 않게 ────────────────────────────────
create or replace function public.biz_place_rrn_guard()
returns trigger language plpgsql security definer set search_path = public as $fn$
declare v_has bytea; v_old text; v_kind text;
begin
  if not public.is_rrn(new.biz_reg_no) then return new; end if;
  -- 법인등록번호도 앞 6자리가 날짜로 읽힐 수 있다 — 개인 거래처에서만 주민번호로 본다.
  select e.resident_no_enc, e.kind into v_has, v_kind from public.biz_entity e where e.id = new.entity_id;
  if v_kind is distinct from '개인' then return new; end if;
  if v_has is null then
    update public.biz_entity set resident_no_enc = public.biz_encrypt(new.biz_reg_no) where id = new.entity_id;
  else
    v_old := regexp_replace(extensions.pgp_sym_decrypt(v_has, public.biz_pii_key()), '[^0-9]', '', 'g');
    if v_old <> regexp_replace(new.biz_reg_no, '[^0-9]', '', 'g') then
      raise exception '사업자번호 칸에 주민등록번호를 넣을 수 없습니다 — 이 거래처에는 이미 다른 주민번호가 있습니다. 주민번호는 거래처의 주민번호 칸에서 고쳐 주세요.';
    end if;
  end if;
  new.biz_reg_no := public.mask_rrn(new.biz_reg_no);
  new.no_biz := true;
  return new;
end $fn$;
revoke all on function public.biz_place_rrn_guard() from public, anon, authenticated;
drop trigger if exists trg_biz_place_rrn on public.biz_place;
create trigger trg_biz_place_rrn before insert or update of biz_reg_no on public.biz_place
  for each row execute function public.biz_place_rrn_guard();

create or replace function public.mask_rrn_cols()
returns trigger language plpgsql set search_path = public as $fn$
begin
  -- 법인은 건드리지 않는다(법인등록번호가 날짜 꼴일 수 있다). ERP 「사업자등록증」 칸은 법인이면 사업자번호뿐이다.
  if tg_table_name = 'biz_erp_slip' then new.biz_no := public.mask_rrn(new.biz_no);
  elsif tg_table_name = 'clients' and new.biz_type = '개인' then new.tax_id := public.mask_rrn(new.tax_id);
  elsif tg_table_name = 'billing_records' and new.biz_type = '개인'
        and new.payload is not null and new.payload::text ~ public.rrn_re() then
    new.payload := public.mask_rrn(new.payload::text)::jsonb;
  end if;
  return new;
end $fn$;
revoke all on function public.mask_rrn_cols() from public, anon, authenticated;

drop trigger if exists trg_biz_erp_slip_rrn on public.biz_erp_slip;
create trigger trg_biz_erp_slip_rrn before insert or update of biz_no on public.biz_erp_slip
  for each row execute function public.mask_rrn_cols();
drop trigger if exists trg_clients_rrn on public.clients;
create trigger trg_clients_rrn before insert or update of tax_id on public.clients
  for each row execute function public.mask_rrn_cols();
drop trigger if exists trg_billing_rrn on public.billing_records;
create trigger trg_billing_rrn before insert or update of payload on public.billing_records
  for each row execute function public.mask_rrn_cols();

-- 가리기 함수는 누구나 불러도 해가 없지만(입력을 가릴 뿐) 0150 원칙대로 PUBLIC 은 회수.
revoke all on function public.rrn_re() from public, anon;
revoke all on function public.mask_rrn(text) from public, anon;
revoke all on function public.is_rrn(text) from public, anon;
grant execute on function public.rrn_re() to authenticated;
grant execute on function public.mask_rrn(text) to authenticated;
grant execute on function public.is_rrn(text) to authenticated;
