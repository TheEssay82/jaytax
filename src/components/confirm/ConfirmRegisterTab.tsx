// 조회서발송관리 › 조회서등록
// 위: 신규 등록 폼(회계연도·거래처·기준일·담당회계사) + 전기 리스트 가져오기
// 아래: 등록된 조회서 목록 — 수정·삭제, 조회처 명세 편집으로 진입
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKindCpaFilter } from '../common/KindCpaChips';
import { listDocClients, type DocClient } from '../../lib/docClientsApi';
import { listProfiles, type UserProfile } from '../../lib/usersApi';
import {
  listConfirmations,
  listFiscalYears,
  listAuditEntityIds,
  createConfirmation,
  updateConfirmation,
  deleteConfirmation,
  copyFromYear,
  defaultFiscalYear,
  fiscalYearOptions,
  defaultBaseDate,
  type Confirmation,
} from '../../lib/confirmApi';
import ConfirmItemsModal from './ConfirmItemsModal';
import { Grid, GridExport, useGrid, type GridCol } from '../billing/grid';
import { ColumnSettings } from '../clients/tableKit';
import DateParts from '../common/DateParts';
import { useAuth } from '../../context/AuthContext';

/** 담당회계사 후보 — 최고관리자·회계사·인당회계사 */
const ACCOUNTANT_ROLES = ['superuser', 'accountant', 'per_head_accountant'];

export default function ConfirmRegisterTab() {
  // 쓰기 잠금 계정은 조회만(새 등록·가져오기·수정·삭제 숨김, 서버도 0166 에서 막는다).
  // 체험 계정도 조회서는 보기만(서버 0168).
  const { readonly: ro, sandbox } = useAuth();
  const readonly = ro || sandbox;
  const [clients, setClients] = useState<DocClient[]>([]);
  const [people, setPeople] = useState<UserProfile[]>([]);
  const [rows, setRows] = useState<Confirmation[]>([]);
  const [years, setYears] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  // 신규 등록 폼
  const [fy, setFy] = useState(defaultFiscalYear());
  const [clientQ, setClientQ] = useState('');
  const [clientId, setClientId] = useState<string | null>(null);
  const [baseDate, setBaseDate] = useState(defaultBaseDate(defaultFiscalYear()));
  const [acctId, setAcctId] = useState('');
  const [saving, setSaving] = useState(false);

  // 목록 필터·편집 상태
  const [filterYear, setFilterYear] = useState<number | 'all'>(defaultFiscalYear());
  const [editId, setEditId] = useState<string | null>(null);
  const [itemsFor, setItemsFor] = useState<Confirmation | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  async function load() {
    try {
      setError(null);
      const [cs, ps, list, ys, auditIds] = await Promise.all([
        listDocClients(),
        listProfiles(),
        listConfirmations(),
        listFiscalYears(),
        listAuditEntityIds(),
      ]);
      // 조회서는 감사 절차 — 회계감사 매출계약이 등록된 거래처만 등록 후보로 둔다.
      setClients(cs.filter((c) => c.entityId && auditIds.has(c.entityId)));
      setPeople(ps.filter((p) => ACCOUNTANT_ROLES.includes(p.role)));
      setRows(list);
      setYears(ys);
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  function flash(t: string) {
    setMsg(t);
    setTimeout(() => setMsg(''), 3000);
  }

  // 회계연도를 바꾸면 기준일을 그 해 12/31 로 맞춰 준다(직접 고친 뒤라도 연도 변경은 우선).
  function changeYear(y: number) {
    setFy(y);
    setBaseDate(defaultBaseDate(y));
  }

  // 거래처 자동완성 — 전기에 조회서를 보낸 곳을 위로 올린다.
  const priorClientIds = useMemo(
    () => new Set(rows.filter((r) => r.fiscalYear < fy).map((r) => r.clientId)),
    [rows, fy],
  );
  const suggestions = useMemo(() => {
    const q = clientQ.trim().toLowerCase();
    const taken = new Set(rows.filter((r) => r.fiscalYear === fy).map((r) => r.clientId));
    const list = clients.filter((c) => !q || c.companyName.toLowerCase().includes(q));
    return [...list]
      .sort((a, b) => {
        const pa = priorClientIds.has(a.id) ? 0 : 1;
        const pb = priorClientIds.has(b.id) ? 0 : 1;
        return pa - pb || a.companyName.localeCompare(b.companyName, 'ko');
      })
      .slice(0, 40)
      .map((c) => ({ ...c, already: taken.has(c.id) }));
  }, [clients, clientQ, rows, fy, priorClientIds]);

  const yearView = useMemo(
    () => (filterYear === 'all' ? rows : rows.filter((r) => r.fiscalYear === filterYear)),
    [rows, filterYear],
  );
  // 구분·담당 거르기 — 아래 목록만(위 「등록」의 거래처 고르기는 그대로 전체). 사용자 2026-12-16
  const kc = useKindCpaFilter(yearView, (r) => ({ fy: r.fiscalYear, entityId: r.entityId }));
  const view = useMemo(() => yearView.filter(kc.pass), [yearView, kc.sig]); // eslint-disable-line react-hooks/exhaustive-deps

  // 표는 Grid 한 부품으로 — 정렬·열 필터·열 숨김/순서·너비·복사가 함께 온다(2026-12-13).
  // 「✏️」을 누르면 그 줄이 통째로 고치는 폼으로 바뀌고, 그동안 정렬·필터는 잠긴다.
  const cols: GridCol<Confirmation>[] = [
    { key: 'fy', label: '회계연도', width: 78, num: true, value: (r) => r.fiscalYear,
      style: { textAlign: 'center' } },
    { key: 'company', label: '거래처명', width: 220, value: (r) => r.companyName,
      cell: (r) => <b style={{ color: 'var(--navy)' }}>{r.companyName}</b> },
    { key: 'baseDate', label: '조회발송기준일', width: 116, value: (r) => r.baseDate ?? '',
      style: { textAlign: 'center' }, cell: (r) => r.baseDate?.replace(/-/g, '.') },
    { key: 'acct', label: '담당회계사', width: 100, value: (r) => r.accountantName ?? '',
      cell: (r) => r.accountantName || <span style={{ color: 'var(--ink-4)' }}>—</span> },
    { key: 'items', label: '조회처', width: 96, num: true, value: (r) => r.itemCount,
      sum: (r) => r.itemCount, style: { textAlign: 'center' },
      cell: (r) => (
        <button className="btn-sm btn-sm-blue" style={{ fontSize: 'var(--fs-1)', padding: '2px 8px' }}
          onClick={() => setItemsFor(r)} title="조회처(금융기관) 명세 입력·수정">
          {r.itemCount > 0 ? `${r.itemCount}건 ✏️` : '＋ 입력'}
        </button>
      ) },
    { key: 'status', label: '상태', width: 80, value: (r) => r.status, opts: ['작성중', '등록완료'],
      style: { textAlign: 'center' },
      cell: (r) => (
        <span className="bdg" style={{
          fontSize: 'var(--fs-0)',
          ...(r.status === '등록완료' ? { background: '#D1FAE5', color: '#065F46' } : { background: '#FEF3C7', color: 'var(--warn)' }),
        }}>{r.status}</span>
      ) },
    ...(readonly ? [] : [{ key: 'act', label: '관리', width: 84, value: () => '',
      cell: (r: Confirmation) => (
        <div style={{ display: 'flex', gap: 4 }}>
          <button className="btn-sm btn-sm-blue" title="수정" onClick={() => setEditId(r.id)}>✏️</button>
          <button className="btn-sm btn-sm-del" title="삭제" onClick={() => void handleDelete(r)}>🗑</button>
        </div>
      ) } as GridCol<Confirmation>]),
  ];
  const grid = useGrid('confirm-register', cols, view, undefined, editId !== null);
  const tblH = Math.max(260, Math.round(window.innerHeight * 0.5));

  /** 이름만 입력하고 목록에서 안 고른 경우 — 이름이 딱 맞거나 후보가 하나뿐이면 그것으로 본다(사용자 2026-12-01 「+등록 반응이 없다」). */
  const bare = (s: string) => s.replace(/\s|주식회사|㈜|\(주\)|\(유\)|유한회사/g, '').toLowerCase();
  function resolveClient(): DocClient | null {
    const hit = clients.find((x) => x.id === clientId);
    if (hit) return hit;
    const q = bare(clientQ);
    if (!q) return null;
    const open = suggestions.filter((x) => !x.already);
    return open.find((x) => bare(x.companyName) === q) ?? (open.length === 1 ? open[0] : null);
  }

  async function handleCreate() {
    const c = resolveClient();
    if (!c) {
      const taken = suggestions.find((x) => x.already && bare(x.companyName) === bare(clientQ));
      alert(taken ? `${taken.companyName} 은 ${fy}년 조회서가 이미 등록돼 있습니다 — 아래 목록에서 고치세요.`
        : !clientQ.trim() ? '거래처명을 입력하고 아래 목록에서 고르세요.'
        : `「${clientQ}」 와 맞는 거래처가 여럿이거나 없습니다 — 입력칸 아래 목록에서 클릭해 고르세요.`);
      return;
    }
    if (!acctId) {
      alert('담당회계사를 선택하세요.');
      return;
    }
    const p = people.find((x) => x.id === acctId);
    setSaving(true);
    try {
      await createConfirmation({
        fiscalYear: fy,
        clientId: c.id,
        companyName: c.companyName,
        baseDate,
        accountantId: acctId,
        accountantName: p?.name ?? '',
      });
      setClientQ('');
      setClientId(null);
      await load();
      setFilterYear(fy);
      flash(`✅ ${c.companyName} ${fy}년 조회서를 등록했습니다. 아래 목록에서 조회처를 입력하세요.`);
    } catch (e) {
      alert(e instanceof Error ? e.message : '등록하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(r: Confirmation) {
    const warn =
      r.itemCount > 0
        ? `‘${r.companyName}’ ${r.fiscalYear}년 조회서를 삭제하면 등록된 조회처 ${r.itemCount}건도 함께 삭제됩니다. 계속할까요?`
        : `‘${r.companyName}’ ${r.fiscalYear}년 조회서를 삭제할까요?`;
    if (!confirm(warn)) return;
    try {
      await deleteConfirmation(r.id);
      await load();
      flash('🗑 삭제했습니다.');
    } catch (e) {
      alert(e instanceof Error ? e.message : '삭제하지 못했습니다.');
    }
  }

  if (loading) {
    return (
      <div className="card">
        <div className="chdr">📮 조회서등록</div>
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-3)' }}>불러오는 중…</div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="chdr">조회서등록</div>

      {error && <div className="alert-w">{error}</div>}
      {msg && <div className="alert-s" style={{ fontSize: 'var(--fs-2)' }}>{msg}</div>}

      <div className="alert-i" style={{ fontSize: 'var(--fs-1)' }}>
        📮 감사 <b>기준일</b> 현재의 잔액 확인을 위해 보낼 <b>금융기관조회서</b>를 거래처·회계연도별로 등록합니다.
        먼저 아래에서 <b>회계연도·거래처·기준일·담당회계사</b>를 등록한 뒤, 목록에서 <b>조회처(금융기관) 명세</b>를 입력합니다.
        전년도에 보낸 적이 있으면 <b>‘전기 조회서 가져오기’</b>로 거래처를 골라 통째로 복사한 뒤 증감분만 고치는 편이 빠릅니다.
      </div>

      {/* ── 신규 등록 ── */}
      {!readonly && <div style={{ background: '#FaF8F4', border: '1px solid var(--rule)', borderRadius: 10, padding: 12, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
          <b style={{ fontSize: 'var(--fs-2)', color: 'var(--navy)' }}>＋ 새 조회서 등록</b>
          <button
            className="btn-sm btn-sm-blue"
            style={{ marginLeft: 'auto', fontSize: 'var(--fs-1)' }}
            onClick={() => setImportOpen(true)}
            title="전기에 등록한 조회서를 거래처 단위로 골라 당기로 복사합니다"
          >
            📋 전기 조회서 가져오기
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="frow" style={{ minWidth: 110 }}>
            <span className="fl">회계연도<span className="req">*</span></span>
            <select value={fy} onChange={(e) => changeYear(Number(e.target.value))}>
              {fiscalYearOptions().map((y) => (
                <option key={y} value={y}>{y}년</option>
              ))}
            </select>
          </div>

          <div className="frow" style={{ minWidth: 260, position: 'relative' }}>
            <span className="fl">거래처명<span className="req">*</span></span>
            <ClientPicker
              query={clientQ}
              onQuery={(v) => { setClientQ(v); setClientId(null); }}
              selectedId={clientId}
              onSelect={(c) => { setClientId(c.id); setClientQ(c.companyName); }}
              suggestions={suggestions}
              priorIds={priorClientIds}
            />
          </div>

          <div className="frow" style={{ minWidth: 160 }}>
            <span className="fl">조회발송기준일<span className="req">*</span></span>
            <DateParts value={baseDate} onChange={(v) => setBaseDate(v)} />
          </div>

          <div className="frow" style={{ minWidth: 150 }}>
            <span className="fl">담당회계사<span className="req">*</span></span>
            <select value={acctId} onChange={(e) => setAcctId(e.target.value)}>
              <option value="">선택</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>

          {/* 막아 두지 않는다 — 꺼진 단추는 「반응이 없다」로 보였다. 빠진 것은 누를 때 알려 준다. */}
          <button className="btn-p" disabled={saving} onClick={() => void handleCreate()}>
            {saving ? '등록 중…' : '＋ 등록'}
          </button>
        </div>
      </div>}

      {/* ── 등록된 조회서 목록 ── */}
      <div className="sbar">
        <select value={String(filterYear)} onChange={(e) => setFilterYear(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
          <option value="all">전체 연도</option>
          {[...new Set([defaultFiscalYear(), ...years])].sort((a, b) => b - a).map((y) => (
            <option key={y} value={y}>{y}년</option>
          ))}
        </select>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>{grid.rowsView.length === view.length ? `${view.length}건` : `${grid.rowsView.length} / ${view.length}건`}</span>
        <button className="btn-sm" style={{ fontSize: 'var(--fs-1)', padding: '2px 8px' }} onClick={() => void load()}>🔄 새로고침</button>
        <GridExport grid={grid} name="조회서등록" onMessage={flash} />
        <ColumnSettings cols={grid.ordered} view={grid.view} onMessage={flash} />
        {grid.filterCount > 0 && (
          <button className="btn-sm" onClick={grid.clearFilters}>열 필터 지우기 ({grid.filterCount})</button>
        )}
      </div>
      {kc.chips && <div style={{ padding: '2px 0 4px' }}>{kc.chips}</div>}

      <Grid grid={grid} rowKey={(r) => r.id} maxHeight={tblH}
        detail={{
          isOpen: () => false,
          render: () => null,
          replace: (r) => (editId === r.id ? (
            <EditRow
              row={r}
              people={people}
              onCancel={() => setEditId(null)}
              onSaved={async () => { setEditId(null); await load(); flash('✅ 수정했습니다.'); }}
            />
          ) : null),
        }}
        footerLabel={`${grid.rowsView.length}건`}
        empty="등록된 조회서가 없습니다." />

      {itemsFor && (
        <ConfirmItemsModal
          confirmation={itemsFor}
          onClose={() => setItemsFor(null)}
          onChanged={() => void load()}
        />
      )}
      {importOpen && (
        <ImportModal
          rows={rows}
          targetYear={fy}
          onClose={() => setImportOpen(false)}
          onDone={async (n) => { setImportOpen(false); await load(); setFilterYear(fy); flash(`📋 ${n}건을 ${fy}년으로 복사했습니다.`); }}
        />
      )}
    </div>
  );
}

/** 거래처 자동완성 — 타이핑하면 걸러지고, 비어 있으면 전체 목록이 뜬다. */
function ClientPicker({
  query, onQuery, selectedId, onSelect, suggestions, priorIds,
}: {
  query: string;
  onQuery: (v: string) => void;
  selectedId: string | null;
  onSelect: (c: DocClient) => void;
  suggestions: (DocClient & { already: boolean })[];
  priorIds: Set<string>;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);

  return (
    <div ref={boxRef} style={{ position: 'relative' }}>
      <input
        value={query}
        placeholder="거래처명 입력 또는 클릭해 선택"
        onChange={(e) => { onQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          // Enter — 고를 수 있는 첫 후보로
          if (e.key !== 'Enter') return;
          const first = suggestions.find((c) => !c.already);
          if (first) { e.preventDefault(); onSelect(first); setOpen(false); }
        }}
        style={{ width: '100%', borderColor: selectedId ? '#86C39A' : undefined }}
      />
      {open && (
        <div
          style={{
            position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 30,
            background: '#fff', border: '1px solid var(--rule)', borderRadius: 8,
            maxHeight: 260, overflowY: 'auto', boxShadow: '0 6px 20px rgba(0,0,0,0.12)',
          }}
        >
          {suggestions.length === 0 ? (
            <div style={{ padding: 10, fontSize: 'var(--fs-2)', color: 'var(--ink-3)' }}>
              일치하는 거래처가 없습니다. 조회서는 <b>회계감사 계약이 등록된 거래처</b>만 고를 수 있습니다 — 거래처관리 › 매출계약등록에서 회계감사 계약을 먼저 등록해 주세요.
            </div>
          ) : (
            suggestions.map((c) => (
              <button
                key={c.id}
                disabled={c.already}
                onClick={() => { onSelect(c); setOpen(false); }}
                style={{
                  display: 'block', width: '100%', textAlign: 'left', border: 'none',
                  background: 'transparent', padding: '6px 10px', fontSize: 'var(--fs-2)',
                  cursor: c.already ? 'not-allowed' : 'pointer', color: c.already ? '#BBB' : '#333',
                }}
                title={c.already ? '이 회계연도에 이미 등록된 거래처입니다' : undefined}
              >
                {priorIds.has(c.id) && <span style={{ color: '#2563eb', fontSize: 'var(--fs-0)' }}>전기 ﹒ </span>}
                {c.companyName}
                {c.already && <span style={{ fontSize: 'var(--fs-0)', color: 'var(--bad)' }}> (등록됨)</span>}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** 목록 인라인 수정 — 기준일·담당회계사·상태만 고친다(연도·거래처는 정체성이라 삭제 후 재등록). */
function EditRow({
  row, people, onCancel, onSaved,
}: {
  row: Confirmation;
  people: UserProfile[];
  onCancel: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [baseDate, setBaseDate] = useState(row.baseDate);
  const [acctId, setAcctId] = useState(row.accountantId ?? '');
  const [status, setStatus] = useState<string>(row.status);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const p = people.find((x) => x.id === acctId);
      // 담당자를 안 바꿨으면 원래 이름을 지킨다 — 후보(회계사 등급)에 없는 담당이면 이름이 비어 저장되던 것(사용자 2026-12-01 점검).
      const keep = acctId === (row.accountantId ?? '');
      await updateConfirmation(row.id, {
        baseDate,
        accountantId: acctId || null,
        accountantName: p?.name ?? (keep ? row.accountantName : ''),
        status,
      });
      await onSaved();
    } catch (e) {
      alert(e instanceof Error ? e.message : '저장하지 못했습니다.');
      setBusy(false);
    }
  }

  // 표 부품이 이 줄 자리에 통째로 끼워 넣는다(colSpan 은 부품이 맞춤) — 그래서 tr 이 아니라 한 줄 폼이다.
  return (
    <div style={{ background: '#EEF6FF', padding: '6px 8px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 'var(--fs-2)' }}>
      <b style={{ color: 'var(--navy)' }}>{row.fiscalYear} · {row.companyName}</b>
      <span style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>조회처 {row.itemCount}건</span>
      <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>기준일</span>
        <DateParts value={baseDate} onChange={(v) => setBaseDate(v)} style={{ fontSize: 'var(--fs-1)' }} />
      </label>
      <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>담당회계사</span>
        <select value={acctId} onChange={(e) => setAcctId(e.target.value)} style={{ fontSize: 'var(--fs-2)' }}>
          <option value="">선택</option>
          {/* 지금 담당이 후보에 없으면(등급이 바뀐 사람 등) 그대로 보여 준다 — 빈칸으로 열려 지워지던 것 */}
          {row.accountantId && !people.some((p) => p.id === row.accountantId) && (
            <option value={row.accountantId}>{row.accountantName || '(지금 담당)'}</option>
          )}
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>상태</span>
        <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ fontSize: 'var(--fs-1)' }}>
          <option value="작성중">작성중</option>
          <option value="등록완료">등록완료</option>
        </select>
      </label>
      <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
        <button className="btn-sm btn-p" disabled={busy} onClick={() => void save()}>저장</button>
        <button className="btn-sm" disabled={busy} onClick={onCancel}>취소</button>
      </span>
    </div>
  );
}

/** 전기 조회서 가져오기 — 원본 연도를 고르고, 거래처를 체크해 당기로 복사 */
function ImportModal({
  rows, targetYear, onClose, onDone,
}: {
  rows: Confirmation[];
  targetYear: number;
  onClose: () => void;
  onDone: (copied: number) => void | Promise<void>;
}) {
  const years = useMemo(
    () => [...new Set(rows.map((r) => r.fiscalYear))].filter((y) => y !== targetYear).sort((a, b) => b - a),
    [rows, targetYear],
  );
  const [from, setFrom] = useState<number | null>(years[0] ?? null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const takenClients = useMemo(
    () => new Set(rows.filter((r) => r.fiscalYear === targetYear).map((r) => r.clientId)),
    [rows, targetYear],
  );
  const sources = useMemo(
    () => rows.filter((r) => r.fiscalYear === from).sort((a, b) => a.companyName.localeCompare(b.companyName, 'ko')),
    [rows, from],
  );
  const copyable = sources.filter((s) => !takenClients.has(s.clientId));

  async function run() {
    if (!from || sel.size === 0) return;
    setBusy(true);
    setErr(null);
    try {
      const { copied, skipped } = await copyFromYear(from, targetYear, [...sel]);
      if (skipped.length) alert(`이미 ${targetYear}년에 등록되어 건너뛴 거래처: ${skipped.join(', ')}`);
      await onDone(copied);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '복사하지 못했습니다.');
      setBusy(false);
    }
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: '#fff', borderRadius: 10, maxWidth: 620, width: '100%', maxHeight: '82vh', overflow: 'auto', boxShadow: '0 10px 40px rgba(0,0,0,0.25)' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--rule-2)', position: 'sticky', top: 0, background: '#fff' }}>
          <span style={{ fontWeight: 700, color: 'var(--navy)' }}>📋 전기 조회서 가져오기 → {targetYear}년</span>
          <button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={onClose}>닫기</button>
        </div>

        <div style={{ padding: 14 }}>
          {years.length === 0 ? (
            <div style={{ padding: 16, color: 'var(--ink-3)', fontSize: 'var(--fs-2)', textAlign: 'center' }}>
              가져올 다른 연도의 등록분이 없습니다.
            </div>
          ) : (
            <>
              <div className="alert-i" style={{ fontSize: 'var(--fs-1)', marginBottom: 10 }}>
                선택한 거래처의 <b>조회처 명세가 그대로 복사</b>되고, 기준일은 <b>{targetYear}-12-31</b>로 바뀝니다.
                발송·회수 기록은 따라오지 않습니다. 이미 {targetYear}년에 등록된 거래처는 건너뜁니다.
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontSize: 'var(--fs-2)', color: 'var(--ink-2)' }}>원본 연도</span>
                <select value={from ?? ''} onChange={(e) => { setFrom(Number(e.target.value)); setSel(new Set()); }}>
                  {years.map((y) => <option key={y} value={y}>{y}년</option>)}
                </select>
                <button
                  className="btn-sm"
                  style={{ fontSize: 'var(--fs-1)' }}
                  onClick={() => setSel(new Set(copyable.map((s) => s.id)))}
                >
                  전체선택 ({copyable.length})
                </button>
                <button className="btn-sm" style={{ fontSize: 'var(--fs-1)' }} onClick={() => setSel(new Set())}>해제</button>
                <span style={{ marginLeft: 'auto', fontSize: 'var(--fs-1)', color: 'var(--navy)', fontWeight: 700 }}>{sel.size}건 선택</span>
              </div>

              <table className="tbl">
                <thead>
                  <tr>
                    <th style={{ width: 34, textAlign: 'center' }}>☑</th>
                    <th>거래처명</th>
                    <th style={{ width: 80, textAlign: 'center' }}>조회처</th>
                    <th style={{ width: 100 }}>담당회계사</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.map((s) => {
                    const taken = takenClients.has(s.clientId);
                    return (
                      <tr key={s.id} style={taken ? { color: 'var(--ink-4)' } : undefined}>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            disabled={taken}
                            checked={sel.has(s.id)}
                            onChange={() =>
                              setSel((p) => {
                                const n = new Set(p);
                                if (n.has(s.id)) n.delete(s.id); else n.add(s.id);
                                return n;
                              })
                            }
                          />
                        </td>
                        <td style={{ fontSize: 'var(--fs-2)' }}>
                          {s.companyName}
                          {taken && <span style={{ fontSize: 'var(--fs-0)', color: 'var(--bad)' }}> · {targetYear}년 등록됨</span>}
                        </td>
                        <td style={{ textAlign: 'center', fontSize: 'var(--fs-1)' }}>{s.itemCount}건</td>
                        <td style={{ fontSize: 'var(--fs-2)' }}>{s.accountantName}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {err && <div className="alert-w" style={{ fontSize: 'var(--fs-1)', marginTop: 10 }}>{err}</div>}

              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 12 }}>
                <button className="btn-sm" onClick={onClose} disabled={busy}>취소</button>
                <button className="btn-p" disabled={busy || sel.size === 0} onClick={() => void run()}>
                  {busy ? '복사 중…' : `${sel.size}건 가져오기`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
