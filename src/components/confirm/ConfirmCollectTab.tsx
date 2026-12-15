// 조회서발송관리 › 조회서 회수관리
// 발송한 조회처를 거래처별로 펼쳐 회수완료/반송을 처리한다. 체크해서 일괄 반영도 된다.
// 반송은 사유가 필수이고, 그 사유가 조회현황에 그대로 나타난다.
import { useEffect, useMemo, useState } from 'react';
import { useKindCpaFilter } from '../common/KindCpaChips';
import { todayYmd } from '../../lib/format';
import {
  listConfirmations,
  listFiscalYears,
  listItemsByYear,
  setCollect,
  resendItem,
  cancelResend,
  methodOf,
  METHOD_LABEL,
  bulkApply,
  summarize,
  defaultFiscalYear,
  type Confirmation,
  type ConfirmItem,
  findOverdue,
  countPending,
  OVERDUE_THRESHOLDS,
  DEFAULT_OVERDUE_DAYS,
  type CollectStatus,
  type OverdueRow,
} from '../../lib/confirmApi';
import TrackingLink from '../docsend/TrackingLink';
import { Bar } from './ConfirmDispatchTab';
import { Grid, GridExport, useGrid, type GridCol } from '../billing/grid';
import { ColumnSettings } from '../clients/tableKit';
import DateParts from '../common/DateParts';
import { useAuth } from '../../context/AuthContext';


/** 거래처 회수 단계 — 조회처 집계에서 파생 */
function collectStage(collected: number, sent: number, returned: number): string {
  if (sent === 0) return '발송 전';
  if (collected >= sent && sent > 0) return '회수완료';
  if (returned > 0) return '반송 있음';
  return collected > 0 ? '회수중' : '미회수';
}
const stageStyle = (s: string): React.CSSProperties => {
  if (s === '회수완료') return { background: '#D1FAE5', color: '#065F46' };
  if (s === '반송 있음') return { background: '#FEE2E2', color: 'var(--bad)' };
  if (s === '회수중') return { background: '#DBEAFE', color: '#1E40AF' };
  return { background: '#F3F4F6', color: 'var(--ink-3)' };
};

export default function ConfirmCollectTab() {
  const [allRows, setRows] = useState<Confirmation[]>([]);
  // 구분·담당 거르기 — 다른 감사 화면과 같은 묶음(사용자 2026-12-16). 아래 표·합계는 걸러진 거래처로 센다.
  const kc = useKindCpaFilter(allRows, (r) => ({ fy: r.fiscalYear, entityId: r.entityId }));
  const rows = useMemo(() => allRows.filter(kc.pass), [allRows, kc.sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const [items, setItems] = useState<Record<string, ConfirmItem[]>>({});
  const [years, setYears] = useState<number[]>([]);
  const [year, setYear] = useState(defaultFiscalYear());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 쓰기 잠금 계정은 발송·회수 처리 단추가 모두 잠긴다(서버도 0166 에서 막는다).
  // 체험 계정도 조회서는 보기만(서버 0168).
  const { readonly: ro, sandbox } = useAuth();
  const readonly = ro || sandbox;
  // 독촉 대상 — 발송했는데 임계일이 지나도록 회신이 없는 건. 거래처를 가로질러 본다.
  const [mode, setMode] = useState<'client' | 'overdue'>('client');
  const [overdueDays, setOverdueDays] = useState<number>(DEFAULT_OVERDUE_DAYS);

  async function load(y = year) {
    try {
      setError(null);
      const [list, ys, map] = await Promise.all([listConfirmations(y), listFiscalYears(), listItemsByYear(y)]);
      setRows(list);
      setYears(ys);
      setItems(map);
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load(year);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  function flash(t: string) {
    setMsg(t);
    setTimeout(() => setMsg(''), 3000);
  }

  async function run(job: () => Promise<void>, done?: string) {
    setBusy(true);
    try {
      await job();
      await load();
      if (done) flash(done);
    } catch (e) {
      alert(e instanceof Error ? e.message : '처리하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  const yearOptions = useMemo(() => [...new Set([defaultFiscalYear(), ...years])].sort((a, b) => b - a), [years]);
  const totals = useMemo(() => summarize(rows.flatMap((r) => items[r.id] ?? [])), [rows, items]);
  const overdue = useMemo(() => findOverdue(rows, items, overdueDays), [rows, items, overdueDays]);
  const pending = useMemo(() => countPending(rows, items), [rows, items]);

  // 거래처 한 줄 = 조회서 하나. 표는 Grid 한 부품으로 — 정렬·열 필터·열 숨김/순서·너비·복사(2026-12-13).
  // 줄을 누르면 아래에 조회처별 회수 처리 상자가 펼쳐진다(부품의 detail).
  type Row = { conf: Confirmation; its: ConfirmItem[]; p: ReturnType<typeof summarize>; stage: string };
  const perClient: Row[] = useMemo(() => rows.map((conf) => {
    const its = items[conf.id] ?? [];
    const p = summarize(its);
    return { conf, its, p, stage: collectStage(p.collected, p.sent, p.returned) };
  }), [rows, items]);
  const cols: GridCol<Row>[] = [
    { key: 'open', label: '', width: 30, value: () => '', style: { textAlign: 'center' },
      cell: (x) => <span style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>{openId === x.conf.id ? '▾' : '▸'}</span> },
    { key: 'company', label: '거래처명', width: 200, value: (x) => x.conf.companyName,
      cell: (x) => <b style={{ color: 'var(--navy)' }}>{x.conf.companyName}</b> },
    { key: 'baseDate', label: '기준일', width: 100, value: (x) => x.conf.baseDate ?? '',
      style: { textAlign: 'center' }, cell: (x) => x.conf.baseDate?.replace(/-/g, '.') },
    { key: 'acct', label: '담당회계사', width: 92, value: (x) => x.conf.accountantName ?? '',
      cell: (x) => x.conf.accountantName || <span style={{ color: 'var(--ink-4)' }}>—</span> },
    { key: 'progress', label: '회수 진행', width: 160, num: true,
      value: (x) => (x.p.sent ? Math.round((x.p.collected / x.p.sent) * 100) : 0),
      cell: (x) => <Bar done={x.p.collected} total={x.p.sent} color="#059669" />,
      foot: (rs) => {
        const t = summarize(rs.flatMap((x) => x.its));
        return <Bar done={t.collected} total={t.sent} color="#059669" />;
      } },
    { key: 'method', label: '전자 / 실물', width: 120, value: (x) => x.p.sent - x.p.collected,
      style: { textAlign: 'center' },
      cell: (x) => (
        <>
          <span style={{ color: '#1E40AF' }}>전자 {x.p.elecCollected}/{x.p.elecSent}</span>
          <span style={{ color: 'var(--ink-4)' }}> · </span>
          <span style={{ color: '#8a5a00' }}>실물 {x.p.postCollected}/{x.p.postSent}</span>
        </>
      ) },
    { key: 'returned', label: '반송', width: 62, num: true, value: (x) => x.p.returned,
      style: { textAlign: 'center' }, sum: (x) => x.p.returned,
      cell: (x) => (x.p.returned > 0
        ? <b style={{ color: 'var(--bad)' }}>{x.p.returned}</b>
        : <span style={{ color: 'var(--ink-4)' }}>—</span>) },
    { key: 'stage', label: '상태', width: 90, value: (x) => x.stage,
      opts: ['발송 전', '미회수', '회수중', '반송 있음', '회수완료'], style: { textAlign: 'center' },
      cell: (x) => <span className="bdg" style={{ fontSize: 'var(--fs-0)', ...stageStyle(x.stage) }}>{x.stage}</span> },
  ];
  const grid = useGrid('confirm-collect', cols, perClient);
  const tblH = Math.max(320, Math.round(window.innerHeight * 0.62));

  if (loading) {
    return (
      <div className="card">
        <div className="chdr">📬 조회서 회수관리</div>
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-3)' }}>불러오는 중…</div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="chdr">조회서 회수관리</div>

      {error && <div className="alert-w">{error}</div>}
      {msg && <div className="alert-s" style={{ fontSize: 'var(--fs-2)' }}>{msg}</div>}

      <div className="alert-i" style={{ fontSize: 'var(--fs-1)' }}>
        📬 <b>발송한 조회처</b>만 표시됩니다. 회신되면 <b>회수완료</b>, 되돌아오면 <b>반송</b>(사유 필수)으로 처리하세요.
        체크해서 <b>일괄 반영</b>도 됩니다. 반송 사유는 <b>조회현황</b>에 그대로 표시됩니다.
        금융기관조회서는 <b>100% 회수</b>가 목표입니다.
      </div>

      <div className="sbar">
        <select value={year} onChange={(e) => { setYear(Number(e.target.value)); setOpenId(null); }}>
          {yearOptions.map((y) => <option key={y} value={y}>{y}년</option>)}
        </select>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>발송 {totals.sent}건</span>
        <span style={{ fontSize: 'var(--fs-1)', color: '#065F46', fontWeight: 700 }}>회수 {totals.collected}/{totals.sent}</span>
        {totals.returned > 0 && (
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--bad)', fontWeight: 700 }}>반송 {totals.returned}</span>
        )}
        <button className="btn-sm" style={{ fontSize: 'var(--fs-1)', padding: '2px 8px' }} onClick={() => void load()}>🔄 새로고침</button>
        {mode === 'client' && (
          <>
            <GridExport grid={grid} name={`조회서회수_${year}`} onMessage={flash} />
            <ColumnSettings cols={grid.ordered} view={grid.view} onMessage={flash} />
            {grid.filterCount > 0 && (
              <button className="btn-sm" onClick={grid.clearFilters}>열 필터 지우기 ({grid.filterCount})</button>
            )}
          </>
        )}

        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            className="btn-sm"
            style={{
              fontSize: 'var(--fs-1)', padding: '2px 8px', fontWeight: 700,
              ...(mode === 'overdue'
                ? { background: '#FEE2E2', color: 'var(--bad)' }
                : overdue.length > 0
                  ? { background: '#FEF3C7', color: 'var(--warn)' }
                  : {}),
            }}
            onClick={() => { setMode(mode === 'overdue' ? 'client' : 'overdue'); setOpenId(null); }}
            title="발송했는데 회신이 없는 건을 거래처 구분 없이 모아 봅니다"
          >
            {mode === 'overdue' ? '← 거래처별로' : `⏰ 독촉 대상 ${overdue.length}`}
          </button>
          {mode === 'overdue' && (
            <select
              value={overdueDays}
              onChange={(e) => setOverdueDays(Number(e.target.value))}
              style={{ fontSize: 'var(--fs-1)' }}
              title="발송 후 며칠이 지난 건을 독촉 대상으로 볼지"
            >
              {OVERDUE_THRESHOLDS.map((d) => <option key={d} value={d}>{d}일 경과</option>)}
            </select>
          )}
        </span>
      </div>
      {kc.chips && <div style={{ padding: '2px 0 4px' }}>{kc.chips}</div>}

      {mode === 'overdue' ? (
        <OverdueView
          rows={overdue}
          days={overdueDays}
          pending={pending}
          busy={busy || readonly}
          onRun={run}
        />
      ) : (
        <Grid grid={grid} rowKey={(x) => x.conf.id} maxHeight={tblH}
          rowStyle={(x) => (openId === x.conf.id ? { background: '#EEF6FF' } : {})}
          detail={{
            isOpen: (x) => openId === x.conf.id,
            onToggle: (x) => setOpenId(openId === x.conf.id ? null : x.conf.id),
            render: (x) => <ClientDetail items={x.its} busy={busy || readonly} onRun={run} />,
          }}
          footerLabel={`거래처 ${grid.rowsView.length}곳`}
          empty={`${year}년에 등록된 조회서가 없습니다.`} />
      )}
    </div>
  );
}

/** 거래처를 펼쳤을 때 — 일괄 처리 바 + 발송한 조회처별 회수 처리 표. 표 부품이 줄 아래에 끼워 넣는다. */
function ClientDetail({
  items, busy, onRun,
}: {
  items: ConfirmItem[];
  busy: boolean;
  onRun: (job: () => Promise<void>, done?: string) => Promise<void>;
}) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [date, setDate] = useState(todayYmd());

  // 회수 대상은 '발송한' 조회처뿐이다.
  const sentItems = items.filter((i) => i.sent);
  const pending = sentItems.filter((i) => i.collectStatus === null);
  const selected = [...sel].filter((id) => sentItems.some((i) => i.id === id));

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  async function bulkCollect(status: CollectStatus) {
    if (!selected.length) return;
    let reason = '';
    if (status === '반송') {
      const r = prompt(`선택한 ${selected.length}건을 반송 처리합니다.\n반송 사유를 입력하세요.`, '');
      if (r === null) return;
      if (!r.trim()) { alert('반송 사유를 입력해야 합니다.'); return; }
      reason = r;
    }
    await onRun(async () => {
      const { ok, fails } = await bulkApply(selected, (id) => setCollect(id, status, { date, reason }));
      setSel(new Set());
      if (fails.length) throw new Error(`${ok}건 처리, ${fails.length}건 실패 — ${fails[0]}`);
    }, status === '반송' ? `↪ ${selected.length}건 반송 처리` : `✅ ${selected.length}건 회수완료`);
  }

  return (
    <div style={{ background: '#F7FAFF', padding: 10 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
              <label style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-2)', display: 'flex', alignItems: 'center', gap: 4 }}>
                처리일
                <DateParts value={date} onChange={(v) => setDate(v)} style={{ fontSize: 'var(--fs-2)' }} />
              </label>
              <button
                className="btn-sm"
                style={{ fontSize: 'var(--fs-1)' }}
                disabled={busy || pending.length === 0}
                onClick={() => setSel(new Set(pending.map((i) => i.id)))}
              >
                미처리 전체선택 ({pending.length})
              </button>
              <button className="btn-sm" style={{ fontSize: 'var(--fs-1)' }} disabled={busy || sel.size === 0} onClick={() => setSel(new Set())}>
                해제
              </button>
              <span style={{ fontSize: 'var(--fs-1)', fontWeight: 700, color: 'var(--navy)' }}>{selected.length}건 선택</span>
              <button
                className="btn-p"
                style={{ fontSize: 'var(--fs-1)' }}
                disabled={busy || selected.length === 0}
                onClick={() => void bulkCollect('회수완료')}
              >
                ✅ 회수완료
              </button>
              <button
                className="btn-sm"
                style={{ fontSize: 'var(--fs-1)', background: '#FEE2E2', color: 'var(--bad)', fontWeight: 700 }}
                disabled={busy || selected.length === 0}
                onClick={() => void bulkCollect('반송')}
              >
                ↪ 반송 (사유 입력)
              </button>
              <span style={{ marginLeft: 'auto', fontSize: 'var(--fs-1)', color: 'var(--ink-2)' }}>미처리 {pending.length}건</span>
            </div>

            <table className="tbl">
              <thead>
                <tr>
                  <th style={{ width: 32, textAlign: 'center' }}>☑</th>
                  <th style={{ width: 36, textAlign: 'center' }}>No.</th>
                  <th style={{ width: 84 }}>구분</th>
                  <th style={{ width: 160 }}>금융기관명</th>
                  <th style={{ width: 84, textAlign: 'center' }}>조회방식</th>
                  <th style={{ width: 168 }}>등기번호</th>
                  <th style={{ width: 88, textAlign: 'center' }}>발송일</th>
                  <th>회수 / 반송사유</th>
                  <th style={{ width: 150, textAlign: 'center' }}>처리</th>
                </tr>
              </thead>
              <tbody>
                {sentItems.length === 0 && (
                  <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--ink-4)', padding: 16 }}>
                    아직 발송한 조회처가 없습니다. ‘조회서 발송및진행’에서 먼저 발송하세요.
                  </td></tr>
                )}
                {sentItems.map((it, i) => (
                  <CollectRow
                    key={it.id}
                    it={it}
                    seq={i + 1}
                    date={date}
                    busy={busy}
                    checked={sel.has(it.id)}
                    onCheck={() => toggle(it.id)}
                    onRun={onRun}
                  />
                ))}
              </tbody>
            </table>

            {items.some((i) => !i.sent) && (
              <div style={{ fontSize: 'var(--fs-0)', color: '#8a5a00', marginTop: 6 }}>
                ⚠️ 미발송 {items.filter((i) => !i.sent).length}건은 회수 대상이 아니라 표시하지 않았습니다.
              </div>
            )}
    </div>
  );
}

function CollectRow({
  it, seq, date, busy, checked, onCheck, onRun,
}: {
  it: ConfirmItem;
  seq: number;
  date: string;
  busy: boolean;
  checked: boolean;
  onCheck: () => void;
  onRun: (job: () => Promise<void>, done?: string) => Promise<void>;
}) {
  const done = it.collectStatus === '회수완료';
  const returned = it.collectStatus === '반송';

  function markReturned() {
    const r = prompt(`‘${it.institution}’ 반송 사유를 입력하세요.`, it.returnReason || '');
    if (r === null) return;
    if (!r.trim()) { alert('반송 사유를 입력해야 합니다.'); return; }
    void onRun(() => setCollect(it.id, '반송', { date, reason: r }), '↪ 반송 처리');
  }

  // 재발송(2차) — 1차 반송은 남겨 두고 다시 「미처리」로(사용자 2026-12-01 점검). 우편이면 등기번호를 받는다.
  const m = methodOf(it);
  function resend() {
    let tn = '';
    if (m === '우편') {
      const r = prompt(`‘${it.institution}’ 재발송 등기번호를 입력하세요(재발송일 ${date.replace(/-/g, '.')}).`, '');
      if (r === null) return;
      if (!r.trim()) { alert('우편 재발송은 등기번호를 입력해야 합니다.'); return; }
      tn = r;
    } else if (!confirm(`‘${it.institution}’을 ${date.replace(/-/g, '.')}에 재발송(${METHOD_LABEL[m]})한 것으로 기록할까요?\n1차 반송 기록(${it.returnReason || '사유 없음'})은 남겨 둡니다.`)) return;
    void onRun(() => resendItem(it, { date, trackingNo: tn }), '📮 재발송 기록');
  }

  return (
    <tr style={done ? { background: '#F6FBF7' } : returned ? { background: '#FFF7F7' } : undefined}>
      <td style={{ textAlign: 'center' }}>
        <input type="checkbox" checked={checked} onChange={onCheck} />
      </td>
      <td style={{ textAlign: 'center', fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>{seq}</td>
      <td style={{ fontSize: 'var(--fs-1)' }}>{it.kind}</td>
      <td style={{ fontSize: 'var(--fs-2)' }}><b>{it.institution}</b></td>
      <td style={{ textAlign: 'center' }}>
        <span
          className="bdg"
          style={{
            fontSize: 'var(--fs-0)',
            ...(m === '전자' ? { background: '#DBEAFE', color: '#1E40AF' }
              : m === 'FAX' ? { background: '#EDE9FE', color: '#5B21B6' }
              : { background: '#FEF3C7', color: 'var(--warn)' }),
          }}
        >
          {m === '우편' ? '우편(실물)' : METHOD_LABEL[m]}
        </span>
      </td>
      <td>
        {m !== '우편' ? <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-1)' }}>{m === 'FAX' ? 'FAX' : '—'}</span> : <TrackingLink no={it.trackingNo} />}
        {it.resent && it.resentTrackingNo && <div style={{ fontSize: 'var(--fs-0)' }}>2차 <TrackingLink no={it.resentTrackingNo} /></div>}
      </td>
      <td style={{ textAlign: 'center', fontSize: 'var(--fs-1)' }}>
        {it.sentDate ? it.sentDate.replace(/-/g, '.') : <span style={{ color: 'var(--ink-4)' }}>—</span>}
        {it.resent && <div style={{ fontSize: 'var(--fs-0)', color: '#5B21B6' }}>2차 {it.resentDate?.replace(/-/g, '.') ?? ''}</div>}
      </td>
      <td style={{ fontSize: 'var(--fs-1)' }}>
        {done && (
          <span style={{ color: '#065F46' }}>
            ✅ 회수완료{it.collectDate ? ` · ${it.collectDate.replace(/-/g, '.')}` : ''}
          </span>
        )}
        {returned && (
          <span style={{ color: 'var(--bad)' }}>
            ↪ 반송{it.collectDate ? ` · ${it.collectDate.replace(/-/g, '.')}` : ''}
            {it.returnReason && <span style={{ color: '#8a5a00' }}> — {it.returnReason}</span>}
          </span>
        )}
        {!done && !returned && <span style={{ color: 'var(--ink-4)' }}>미처리{it.resent ? ' (2차 발송 회신 대기)' : ''}</span>}
        {it.resent && it.firstReturnReason && (
          <div style={{ fontSize: 'var(--fs-0)', color: '#8a5a00' }}>
            1차 반송{it.firstReturnDate ? ` ${it.firstReturnDate.replace(/-/g, '.')}` : ''} — {it.firstReturnReason}
          </div>
        )}
      </td>
      <td style={{ textAlign: 'center' }}>
        <div style={{ display: 'flex', gap: 3, justifyContent: 'center' }}>
          {it.collectStatus === null ? (
            <>
              <button
                className="btn-sm btn-p"
                style={{ fontSize: 'var(--fs-0)' }}
                disabled={busy}
                onClick={() => void onRun(() => setCollect(it.id, '회수완료', { date }), '✅ 회수완료')}
              >
                회수
              </button>
              <button
                className="btn-sm"
                style={{ fontSize: 'var(--fs-0)', background: '#FEE2E2', color: 'var(--bad)' }}
                disabled={busy}
                onClick={markReturned}
              >
                반송
              </button>
              {it.resent && (
                <button className="btn-sm" style={{ fontSize: 'var(--fs-0)' }} disabled={busy} title="재발송 기록을 지우고 1차 반송 상태로 되돌립니다"
                  onClick={() => { if (confirm(`‘${it.institution}’ 재발송을 취소하고 1차 반송 상태로 되돌릴까요?`)) void onRun(() => cancelResend(it), '↩ 재발송 취소'); }}>
                  재발송 취소
                </button>
              )}
            </>
          ) : (
            <>
              {returned && (
                <>
                  <button className="btn-sm btn-p" style={{ fontSize: 'var(--fs-0)' }} disabled={busy} onClick={resend}
                    title="반송된 조회서를 다시 보냅니다 — 1차 반송 기록은 남깁니다">
                    재발송
                  </button>
                  <button className="btn-sm" style={{ fontSize: 'var(--fs-0)' }} disabled={busy} onClick={markReturned} title="반송 사유 수정">
                    ✏️
                  </button>
                </>
              )}
              <button
                className="btn-sm"
                style={{ fontSize: 'var(--fs-0)' }}
                disabled={busy}
                title="미처리로 되돌립니다"
                onClick={() => void onRun(() => setCollect(it.id, null), '↩ 되돌림')}
              >
                되돌리기
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

/**
 * 독촉 대상 — 발송했는데 회신이 없는 건을 거래처 구분 없이 모아 본다.
 * 오래 밀린 것부터 위로 올려, 전화 돌릴 순서를 그대로 보여준다.
 */
function OverdueView({
  rows, days, pending, busy, onRun,
}: {
  rows: OverdueRow[];
  days: number;
  pending: number;
  busy: boolean;
  onRun: (job: () => Promise<void>, done?: string) => Promise<void>;
}) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  // 회수일 — 고를 수 있다(전에는 늘 오늘이라 실제 회신일과 달랐다, 사용자 2026-12-01 점검).
  const [today, setToday] = useState(todayYmd());

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  async function bulk(status: CollectStatus) {
    const ids = [...sel];
    if (!ids.length) return;
    let reason = '';
    if (status === '반송') {
      const r = prompt(`선택한 ${ids.length}건을 반송 처리합니다.\n반송 사유를 입력하세요.`, '');
      if (r === null) return;
      if (!r.trim()) { alert('반송 사유를 입력해야 합니다.'); return; }
      reason = r;
    }
    await onRun(async () => {
      const { ok, fails } = await bulkApply(ids, (id) => setCollect(id, status, { date: today, reason }));
      setSel(new Set());
      if (fails.length) throw new Error(`${ok}건 처리, ${fails.length}건 실패 — ${fails[0]}`);
    }, status === '반송' ? `↪ ${ids.length}건 반송 처리` : `✅ ${ids.length}건 회수완료`);
  }

  /** 오래될수록 붉게 — 30일 넘으면 강조 */
  const dayStyle = (d: number): React.CSSProperties =>
    d >= 30
      ? { color: 'var(--bad)', fontWeight: 800 }
      : d >= 21
        ? { color: 'var(--warn)', fontWeight: 700 }
        : { color: 'var(--ink-2)' };

  return (
    <>
      <div className="alert-i" style={{ fontSize: 'var(--fs-1)', marginBottom: 8 }}>
        ⏰ 발송한 지 <b>{days}일</b> 넘도록 회신이 없는 건입니다({rows.length}건 / 미회수 전체 {pending}건).
        오래 밀린 순으로 보여드리니 위에서부터 확인하세요. 반송된 건은 이미 조치 대상이라 여기 나오지 않습니다.
      </div>

      {rows.length > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
          <button className="btn-sm" style={{ fontSize: 'var(--fs-1)' }} disabled={busy} onClick={() => setSel(new Set(rows.map((r) => r.item.id)))}>
            전체선택 ({rows.length})
          </button>
          <button className="btn-sm" style={{ fontSize: 'var(--fs-1)' }} disabled={busy || sel.size === 0} onClick={() => setSel(new Set())}>해제</button>
          <span style={{ fontSize: 'var(--fs-1)', fontWeight: 700, color: 'var(--navy)' }}>{sel.size}건 선택</span>
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-2)', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
            회수일 <DateParts value={today} onChange={(v) => setToday(v)} />
          </span>
          <button className="btn-p" style={{ fontSize: 'var(--fs-1)' }} disabled={busy || sel.size === 0} onClick={() => void bulk('회수완료')}>
            ✅ 회수완료
          </button>
          <button
            className="btn-sm"
            style={{ fontSize: 'var(--fs-1)', background: '#FEE2E2', color: 'var(--bad)', fontWeight: 700 }}
            disabled={busy || sel.size === 0}
            onClick={() => void bulk('반송')}
          >
            ↪ 반송 (사유 입력)
          </button>
        </div>
      )}

      <div className="tbl-scroll">
        <table className="tbl">
          <thead>
            <tr>
              <th style={{ width: 32, textAlign: 'center' }}>☑</th>
              <th style={{ width: 66, textAlign: 'center' }}>경과</th>
              <th>거래처명</th>
              <th style={{ width: 88 }}>담당회계사</th>
              <th style={{ width: 84 }}>구분</th>
              <th style={{ width: 170 }}>금융기관명</th>
              <th style={{ width: 84, textAlign: 'center' }}>조회방식</th>
              <th style={{ width: 168 }}>등기번호</th>
              <th style={{ width: 92, textAlign: 'center' }}>발송일</th>
              <th style={{ width: 128 }}>연락처</th>
              <th style={{ width: 140, textAlign: 'center' }}>처리</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={11} style={{ textAlign: 'center', color: '#7A9B7A', padding: 24, fontSize: 'var(--fs-2)' }}>
                🎉 {days}일 넘게 밀린 건이 없습니다.
              </td></tr>
            )}
            {rows.map(({ conf, item, days: d }) => (
              <tr key={item.id}>
                <td style={{ textAlign: 'center' }}>
                  <input type="checkbox" checked={sel.has(item.id)} onChange={() => toggle(item.id)} />
                </td>
                <td style={{ textAlign: 'center', fontSize: 'var(--fs-2)', ...dayStyle(d) }}>{d}일</td>
                <td style={{ fontSize: 'var(--fs-2)' }}><b style={{ color: 'var(--navy)' }}>{conf.companyName}</b></td>
                <td style={{ fontSize: 'var(--fs-1)' }}>{conf.accountantName || <span style={{ color: 'var(--ink-4)' }}>—</span>}</td>
                <td style={{ fontSize: 'var(--fs-1)' }}>{item.kind}</td>
                <td style={{ fontSize: 'var(--fs-2)' }}><b>{item.institution}</b></td>
                <td style={{ textAlign: 'center' }}>
                  <span
                    className="bdg"
                    style={{
                      fontSize: 'var(--fs-0)',
                      ...(item.isElectronic ? { background: '#DBEAFE', color: '#1E40AF' } : { background: '#FEF3C7', color: 'var(--warn)' }),
                    }}
                  >
                    {item.isElectronic ? '전자조회' : '실물발송'}
                  </span>
                </td>
                <td>{item.isElectronic ? <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-1)' }}>—</span> : <TrackingLink no={item.trackingNo} />}</td>
                <td style={{ textAlign: 'center', fontSize: 'var(--fs-1)' }}>{item.sentDate?.replace(/-/g, '.') ?? '—'}</td>
                <td style={{ fontSize: 'var(--fs-1)' }}>{item.phone || <span style={{ color: 'var(--ink-4)' }}>—</span>}</td>
                <td style={{ textAlign: 'center' }}>
                  <div style={{ display: 'flex', gap: 3, justifyContent: 'center' }}>
                    <button
                      className="btn-sm btn-p"
                      style={{ fontSize: 'var(--fs-0)' }}
                      disabled={busy}
                      onClick={() => void onRun(() => setCollect(item.id, '회수완료', { date: today }), '✅ 회수완료')}
                    >
                      회수
                    </button>
                    <button
                      className="btn-sm"
                      style={{ fontSize: 'var(--fs-0)', background: '#FEE2E2', color: 'var(--bad)' }}
                      disabled={busy}
                      onClick={() => {
                        const r = prompt(`‘${item.institution}’ 반송 사유를 입력하세요.`, '');
                        if (r === null) return;
                        if (!r.trim()) { alert('반송 사유를 입력해야 합니다.'); return; }
                        void onRun(() => setCollect(item.id, '반송', { date: today, reason: r }), '↪ 반송 처리');
                      }}
                    >
                      반송
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
