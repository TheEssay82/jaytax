// 직원 급여계좌 — 최고관리자만 보고, 최고관리자만 넣는다 (사용자 2026-12-10).
//
// 목록은 끝 4자리만. 「보기」를 누르면 그 한 건만 전체 번호가 30초 동안 보이고 다시 가려진다.
// 전체 번호는 2차 인증을 마친 세션에서만 서버가 내준다 — 열 때마다 접속기록에 남는다.
import { useEffect, useRef, useState } from 'react';
import { confirmDanger } from '../common/DangerConfirm';
import Guide from '../common/Guide';
import { kstDateTime } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import {
  listPayrollAccounts, savePayrollAccount, revealPayrollAccount, deletePayrollAccount, maskedAccount, BANKS,
  type PayrollAccount, type PayrollAccountInput,
} from '../../lib/payrollAccountApi';

const REVEAL_SECONDS = 30;

const EMPTY: PayrollAccountInput = {
  id: null, staffName: '', profileId: null, bank: '', account: '', holder: '', memo: '', leftAt: null,
};

export default function PayrollAccountTab() {
  const [rows, setRows] = useState<PayrollAccount[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState<PayrollAccountInput | null>(null);
  const [shown, setShown] = useState<{ id: string; number: string } | null>(null);
  const timer = useRef<number | null>(null);

  async function load() {
    setBusy(true); setErr('');
    try {
      const [r, p] = await Promise.all([
        listPayrollAccounts(),
        supabase.from('profiles').select('id, name').in('role', ['superuser', 'accountant', 'per_head_accountant', 'team_lead', 'team_member']).order('name'),
      ]);
      setRows(r);
      setPeople((p.data ?? []) as { id: string; name: string }[]);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);

  // 화면을 떠나면 보이던 번호도 같이 지운다.
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  function hide() {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    setShown(null);
  }

  async function reveal(a: PayrollAccount) {
    if (shown?.id === a.id) { hide(); return; }
    setErr('');
    try {
      const number = await revealPayrollAccount(a.id);
      hide();
      setShown({ id: a.id, number });
      timer.current = window.setTimeout(() => { setShown(null); timer.current = null; }, REVEAL_SECONDS * 1000);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }

  function edit(a: PayrollAccount) {
    hide();
    setForm({ id: a.id, staffName: a.staffName, profileId: a.profileId, bank: a.bank, account: '',
      holder: a.holder, memo: a.memo, leftAt: a.leftAt });
  }

  async function save() {
    if (!form) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const byName = people.find((p) => p.name === form.staffName.trim());
      await savePayrollAccount({ ...form, profileId: byName?.id ?? null });
      setMsg(`✅ ${form.staffName.trim()} 급여계좌를 ${form.id ? '고쳤습니다' : '등록했습니다'}.`);
      setForm(null);
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  async function remove(a: PayrollAccount) {
    const reason = prompt(
      `${a.staffName} — ${maskedAccount(a)} 를 지웁니다.\n\n`
      + '잘못 넣은 것만 지우세요. 퇴사한 직원은 지우지 말고 「퇴사일」을 적으면 보존기한(5년) 뒤 파기됩니다.\n\n'
      + '지우는 사유를 적어 주세요 (접속기록에 남습니다).', '잘못 입력');
    if (reason === null) return;
    if (!reason.trim()) return alert('사유 없이는 지울 수 없습니다.');
    if (!await confirmDanger({ title: `${a.staffName} 급여계좌를 지웁니다`, target: a.staffName,
      detail: `${maskedAccount(a)} · 되돌릴 수 없습니다.`, okLabel: '지웁니다' })) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await deletePayrollAccount(a.id, reason.trim());
      if (shown?.id === a.id) hide();
      setMsg(`🗑️ ${a.staffName} 급여계좌를 지웠습니다.`);
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  const active = rows.filter((r) => !r.leftAt);
  const left = rows.filter((r) => r.leftAt);

  return (
    <div className="card">
      <div className="chdr" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        🏦 직원 급여계좌
        <button className="btn-sm" style={{ marginLeft: 'auto' }} disabled={busy || !!form}
          onClick={() => { hide(); setForm({ ...EMPTY }); }}>+ 등록</button>
        <button className="btn-sm" disabled={busy} onClick={() => void load()}>{busy ? '조회 중…' : '새로고침'}</button>
      </div>

      <Guide id="payroll-account" label="어떻게 지켜지나"
        summary={<>최고관리자만 보고 넣습니다. 목록에는 <b>끝 4자리</b>만 보이고, 전체 번호는 <b>2차 인증</b>을 마친 뒤
          {' '}「보기」로 한 건씩 {REVEAL_SECONDS}초 동안 보입니다.</>}>
        · 계좌번호는 <b>암호화</b>해 저장합니다. 거래처 주민번호와 <b>다른 열쇠</b>를 써서, 거래처 열람 권한으로는 풀리지 않습니다.
        <br />· 「보기」를 누를 때마다 <b>접속기록</b>(누가·언제·어디서·누구 것)에 남습니다 — 🔎 접속기록 점검에서 확인합니다.
        <br />· 다른 직원은 이 메뉴도, 자료도 볼 수 없습니다. AI 상담으로도 계좌번호는 나가지 않습니다(가림 처리).
        <br />· <b>퇴사한 직원은 지우지 말고 퇴사일을 적어 두세요.</b> 퇴사 후 5년이 지나면 🗑️ 보존기한 · 파기 화면에 파기 대상으로 뜹니다.
        <br />· 급여 지급은 근로계약 이행이라 따로 동의서를 받을 필요는 없습니다(개인정보 보호법 제15조제1항제4호).
      </Guide>

      {msg && <div className="alert-s" style={{ fontSize: 'var(--fs-1)' }}>{msg}</div>}
      {err && <div className="alert-e" style={{ fontSize: 'var(--fs-1)' }}>{err}</div>}

      {form && (
        <div className="card" style={{ background: '#F8FAFC', margin: '8px 0', padding: 12 }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>{form.id ? '급여계좌 고치기' : '급여계좌 등록'}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8, fontSize: 'var(--fs-1)' }}>
            <label>직원 이름
              <input list="payroll-people" value={form.staffName} autoComplete="off"
                onChange={(e) => setForm({ ...form, staffName: e.target.value })} />
              <datalist id="payroll-people">{people.map((p) => <option key={p.id} value={p.name} />)}</datalist>
            </label>
            <label>은행
              <input list="payroll-banks" value={form.bank} autoComplete="off"
                onChange={(e) => setForm({ ...form, bank: e.target.value })} />
              <datalist id="payroll-banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
            </label>
            <label>계좌번호{form.id && <span style={{ color: 'var(--ink-3)' }}> (바꿀 때만)</span>}
              <input value={form.account} autoComplete="off" inputMode="numeric" spellCheck={false}
                placeholder={form.id ? '비워 두면 그대로' : '숫자와 - 만'}
                onChange={(e) => setForm({ ...form, account: e.target.value })} />
            </label>
            <label>예금주 <span style={{ color: 'var(--ink-3)' }}>(본인과 다를 때)</span>
              <input value={form.holder} autoComplete="off" onChange={(e) => setForm({ ...form, holder: e.target.value })} />
            </label>
            <label>퇴사일
              <input type="date" value={form.leftAt ?? ''} onChange={(e) => setForm({ ...form, leftAt: e.target.value || null })} />
            </label>
            <label>메모
              <input value={form.memo} autoComplete="off" onChange={(e) => setForm({ ...form, memo: e.target.value })} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            <button className="btn-sm" style={{ fontWeight: 700 }} disabled={busy} onClick={() => void save()}>저장</button>
            <button className="btn-sm" disabled={busy} onClick={() => setForm(null)}>취소</button>
          </div>
        </div>
      )}

      <AccountTable title={`재직 ${active.length}명`} rows={active} shown={shown} busy={busy}
        onReveal={reveal} onEdit={edit} onRemove={remove} />
      {left.length > 0 && (
        <AccountTable title={`퇴사 ${left.length}명 — 보존기한(퇴사 후 5년)까지 보관`} rows={left} shown={shown} busy={busy}
          onReveal={reveal} onEdit={edit} onRemove={remove} />
      )}
    </div>
  );
}

function AccountTable({ title, rows, shown, busy, onReveal, onEdit, onRemove }: {
  title: string;
  rows: PayrollAccount[];
  shown: { id: string; number: string } | null;
  busy: boolean;
  onReveal: (a: PayrollAccount) => void;
  onEdit: (a: PayrollAccount) => void;
  onRemove: (a: PayrollAccount) => void;
}) {
  return (
    <>
      <div style={{ fontWeight: 700, color: 'var(--navy)', margin: '12px 0 4px', fontSize: 'var(--fs-1)' }}>{title}</div>
      <table className="tbl" style={{ fontSize: 'var(--fs-1)' }}>
        <thead>
          <tr>
            <th style={{ minWidth: 90 }}>직원</th>
            <th style={{ minWidth: 220 }}>계좌</th>
            <th style={{ minWidth: 80 }}>예금주</th>
            <th style={{ width: 96 }}>퇴사일</th>
            <th style={{ minWidth: 120 }}>메모</th>
            <th style={{ minWidth: 130 }}>고친 때</th>
            <th style={{ width: 150 }}></th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--ink-3)', padding: 12 }}>등록된 계좌가 없습니다.</td></tr>
          )}
          {rows.map((a) => {
            const open = shown?.id === a.id;
            return (
              <tr key={a.id}>
                <td style={{ fontWeight: 700 }}>{a.staffName}</td>
                <td style={{ fontFamily: 'var(--mono, monospace)', whiteSpace: 'nowrap' }}>
                  {open ? <b>{a.bank} {shown!.number}</b> : maskedAccount(a)}
                </td>
                <td>{a.holder || <span style={{ color: 'var(--ink-4)' }}>본인</span>}</td>
                <td style={{ color: 'var(--ink-2)' }}>{a.leftAt ?? '—'}</td>
                <td style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-2)' }}>{a.memo}</td>
                <td style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>
                  {kstDateTime(a.updatedAt)}{a.updatedByName && ` · ${a.updatedByName}`}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="btn-sm" disabled={busy} onClick={() => onReveal(a)}>{open ? '가리기' : '보기'}</button>
                  {' '}<button className="btn-sm" disabled={busy} onClick={() => onEdit(a)}>고치기</button>
                  {' '}<button className="btn-sm btn-sm-del" disabled={busy} onClick={() => onRemove(a)}>지우기</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
