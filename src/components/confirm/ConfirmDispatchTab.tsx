// 조회서발송관리 › 조회서 발송및진행
// 연도의 거래처를 죽 세우고, 펼치면 조회처별로 발송을 처리한다.
//  · 전자조회 — 클릭으로 발송/취소
//  · 실물발송 — 등기번호를 넣으면 발송 처리 + 우체국 조회 링크
// 모두 발송되면 그 거래처가 '발송완료'가 되고 발송일이 표시된다(집계는 조회처에서 계산).
import { useEffect, useMemo, useState } from 'react';
import { useKindCpaFilter } from '../common/KindCpaChips';
import { todayYmd } from '../../lib/format';
import {
  listConfirmations,
  listFiscalYears,
  listItemsByYear,
  setSent,
  setFaxCheck,
  bulkApply,
  summarize,
  defaultFiscalYear,
  type Confirmation,
  type ConfirmItem,
  methodOf,
  METHOD_LABEL,
} from '../../lib/confirmApi';
import { FAX_STEPS, faxReady, faxNumberOf, defaultFaxCover, downloadFaxCover, type FaxCoverFields } from '../../lib/confirmFax';
import TrackingLink from '../docsend/TrackingLink';
import { Grid, GridExport, useGrid, type GridCol } from '../billing/grid';
import { ColumnSettings } from '../clients/tableKit';
import DateParts from '../common/DateParts';
import { useAuth } from '../../context/AuthContext';


/** 거래처 발송 단계 — 조회처 집계에서 파생한다 */
export function sendStage(sent: number, total: number): '미발송' | '발송중' | '발송완료' {
  if (total === 0 || sent === 0) return '미발송';
  return sent >= total ? '발송완료' : '발송중';
}
export const stageStyle = (s: string): React.CSSProperties => {
  if (s === '발송완료') return { background: '#D1FAE5', color: '#065F46' };
  if (s === '발송중') return { background: '#DBEAFE', color: '#1E40AF' };
  return { background: '#F3F4F6', color: 'var(--ink-3)' };
};

export default function ConfirmDispatchTab() {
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

  const yearOptions = useMemo(
    () => [...new Set([defaultFiscalYear(), ...years])].sort((a, b) => b - a),
    [years],
  );

  const totals = useMemo(() => {
    const all = rows.flatMap((r) => items[r.id] ?? []);
    return summarize(all);
  }, [rows, items]);

  // 거래처 한 줄 = 조회서 하나. 표는 Grid 한 부품으로 — 정렬·열 필터·열 숨김/순서·너비·복사(2026-12-13).
  // 줄을 누르면 아래에 조회처별 발송 처리 상자가 펼쳐진다(부품의 detail).
  type Row = { conf: Confirmation; its: ConfirmItem[]; p: ReturnType<typeof summarize>; stage: ReturnType<typeof sendStage> };
  const perClient: Row[] = useMemo(() => rows.map((conf) => {
    const its = items[conf.id] ?? [];
    const p = summarize(its);
    return { conf, its, p, stage: sendStage(p.sent, p.total) };
  }), [rows, items]);
  const sentDateOf = (x: Row) => (x.stage === '발송완료' && x.p.lastSentDate ? x.p.lastSentDate : x.p.firstSentDate ?? '');
  const cols: GridCol<Row>[] = [
    { key: 'open', label: '', width: 30, value: () => '', style: { textAlign: 'center' },
      cell: (x) => <span style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>{openId === x.conf.id ? '▾' : '▸'}</span> },
    { key: 'company', label: '거래처명', width: 200, value: (x) => x.conf.companyName,
      cell: (x) => <b style={{ color: 'var(--navy)' }}>{x.conf.companyName}</b> },
    { key: 'baseDate', label: '기준일', width: 100, value: (x) => x.conf.baseDate ?? '',
      style: { textAlign: 'center' }, cell: (x) => x.conf.baseDate?.replace(/-/g, '.') },
    { key: 'acct', label: '담당회계사', width: 92, value: (x) => x.conf.accountantName ?? '',
      cell: (x) => x.conf.accountantName || <span style={{ color: 'var(--ink-4)' }}>—</span> },
    { key: 'progress', label: '발송 진행', width: 160, num: true,
      value: (x) => (x.p.total ? Math.round((x.p.sent / x.p.total) * 100) : 0),
      cell: (x) => <Bar done={x.p.sent} total={x.p.total} color="#1E40AF" />,
      foot: (rs) => {
        const t = summarize(rs.flatMap((x) => x.its));
        return <Bar done={t.sent} total={t.total} color="#1E40AF" />;
      } },
    { key: 'method', label: '전자 / 실물', width: 120, value: (x) => x.p.elecTotal - x.p.elecSent + x.p.postTotal - x.p.postSent,
      style: { textAlign: 'center' },
      cell: (x) => (
        <>
          <span style={{ color: '#1E40AF' }}>전자 {x.p.elecSent}/{x.p.elecTotal}</span>
          <span style={{ color: 'var(--ink-4)' }}> · </span>
          <span style={{ color: '#8a5a00' }}>실물 {x.p.postSent}/{x.p.postTotal}</span>
        </>
      ) },
    { key: 'stage', label: '상태', width: 90, value: (x) => x.stage, opts: ['미발송', '발송중', '발송완료'],
      style: { textAlign: 'center' },
      cell: (x) => <span className="bdg" style={{ fontSize: 'var(--fs-0)', ...stageStyle(x.stage) }}>{x.stage}</span> },
    { key: 'sentDate', label: '발송일', width: 100, value: sentDateOf, style: { textAlign: 'center' },
      cell: (x) => (x.stage === '발송완료' && x.p.lastSentDate
        ? x.p.lastSentDate.replace(/-/g, '.')
        : x.p.firstSentDate
          ? <span style={{ color: 'var(--ink-3)' }}>{x.p.firstSentDate.replace(/-/g, '.')}~</span>
          : <span style={{ color: 'var(--ink-4)' }}>—</span>) },
  ];
  const grid = useGrid('confirm-dispatch', cols, perClient);
  const tblH = Math.max(320, Math.round(window.innerHeight * 0.62));

  if (loading) {
    return (
      <div className="card">
        <div className="chdr">📮 조회서 발송및진행</div>
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-3)' }}>불러오는 중…</div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="chdr">조회서 발송및진행</div>

      {error && <div className="alert-w">{error}</div>}
      {msg && <div className="alert-s" style={{ fontSize: 'var(--fs-2)' }}>{msg}</div>}

      <div className="alert-i" style={{ fontSize: 'var(--fs-1)' }}>
        📮 <b>전자조회</b>는 발송 버튼을 눌러 처리하고, <b>실물발송</b>은 <b>등기번호를 입력</b>하면 발송 처리됩니다.
        등기번호를 클릭하면 우체국 배달조회가 새 창으로 열립니다. 조회처를 모두 발송하면 거래처가 <b>발송완료</b>가 되고 발송일이 표시됩니다.
      </div>

      <div className="sbar">
        <select value={year} onChange={(e) => { setYear(Number(e.target.value)); setOpenId(null); }}>
          {yearOptions.map((y) => <option key={y} value={y}>{y}년</option>)}
        </select>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>거래처 {rows.length}곳 · 조회처 {totals.total}건</span>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--navy)', fontWeight: 700 }}>
          발송 {totals.sent}/{totals.total}
        </span>
        <button className="btn-sm" style={{ fontSize: 'var(--fs-1)', padding: '2px 8px' }} onClick={() => void load()}>🔄 새로고침</button>
        <GridExport grid={grid} name={`조회서발송_${year}`} onMessage={flash} />
        <ColumnSettings cols={grid.ordered} view={grid.view} onMessage={flash} />
        {grid.filterCount > 0 && (
          <button className="btn-sm" onClick={grid.clearFilters}>열 필터 지우기 ({grid.filterCount})</button>
        )}
      </div>
      {kc.chips && <div style={{ padding: '2px 0 4px' }}>{kc.chips}</div>}

      <Grid grid={grid} rowKey={(x) => x.conf.id} maxHeight={tblH}
        rowStyle={(x) => (openId === x.conf.id ? { background: '#EEF6FF' } : {})}
        detail={{
          isOpen: (x) => openId === x.conf.id,
          onToggle: (x) => setOpenId(openId === x.conf.id ? null : x.conf.id),
          render: (x) => <ClientDetail conf={x.conf} items={x.its} busy={busy || readonly} onRun={run} />,
        }}
        footerLabel={`거래처 ${grid.rowsView.length}곳`}
        empty={`${year}년에 등록된 조회서가 없습니다. ‘조회서등록’에서 먼저 등록하세요.`} />
    </div>
  );
}

/** 거래처를 펼쳤을 때 — 일괄 처리 바 + 조회처별 발송 처리 표. 표 부품이 줄 아래에 끼워 넣는다. */
function ClientDetail({
  conf, items, busy, onRun,
}: {
  conf: Confirmation;
  items: ConfirmItem[];
  busy: boolean;
  onRun: (job: () => Promise<void>, done?: string) => Promise<void>;
}) {
  const [date, setDate] = useState(todayYmd());
  const unsentIds = items.filter((i) => !i.sent).map((i) => i.id);
  const unsentElecIds = items.filter((i) => !i.sent && i.isElectronic).map((i) => i.id);

  return (
    <div style={{ background: '#F7FAFF', padding: 10 }}>
            {/* 일괄 처리 바 */}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
              <label style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-2)', display: 'flex', alignItems: 'center', gap: 4 }}>
                발송일
                <DateParts value={date} onChange={(v) => setDate(v)} style={{ fontSize: 'var(--fs-2)' }} />
              </label>
              <button
                className="btn-sm btn-p"
                style={{ fontSize: 'var(--fs-1)' }}
                disabled={busy || unsentElecIds.length === 0}
                title="아직 발송하지 않은 전자조회 건을 한 번에 발송 처리합니다"
                onClick={() =>
                  void onRun(async () => {
                    const { ok, fails } = await bulkApply(unsentElecIds, (id) => setSent(id, { sent: true, sentDate: date }));
                    if (fails.length) throw new Error(`${ok}건 처리, ${fails.length}건 실패 — ${fails[0]}`);
                  }, `⚡ 전자조회 ${unsentElecIds.length}건 발송 처리`)
                }
              >
                ⚡ 전자조회 일괄발송 ({unsentElecIds.length})
              </button>
              <span style={{ fontSize: 'var(--fs-0)', color: '#8a5a00' }}>
                실물발송은 등기번호가 건마다 달라 개별로 입력합니다.
              </span>
              <span style={{ marginLeft: 'auto', fontSize: 'var(--fs-1)', color: 'var(--ink-2)' }}>
                미발송 {unsentIds.length}건
              </span>
            </div>

            <table className="tbl">
              <thead>
                <tr>
                  <th style={{ width: 36, textAlign: 'center' }}>No.</th>
                  <th style={{ width: 88 }}>구분</th>
                  <th style={{ width: 160 }}>금융기관명</th>
                  <th style={{ width: 84, textAlign: 'center' }}>조회방식</th>
                  <th>주소 / 수신자</th>
                  <th style={{ width: 176 }}>등기번호</th>
                  <th style={{ width: 96, textAlign: 'center' }}>발송일</th>
                  <th style={{ width: 106, textAlign: 'center' }}>발송</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--ink-4)', padding: 16 }}>
                    조회처가 없습니다. ‘조회서등록’에서 명세를 입력하세요.
                  </td></tr>
                )}
                {items.map((it, i) => (
                  <ItemRow key={it.id} conf={conf} it={it} seq={i + 1} date={date} busy={busy} onRun={onRun} />
                ))}
              </tbody>
            </table>
    </div>
  );
}

function ItemRow({
  conf, it, seq, date, busy, onRun,
}: {
  conf: Confirmation;
  it: ConfirmItem;
  seq: number;
  date: string;
  busy: boolean;
  onRun: (job: () => Promise<void>, done?: string) => Promise<void>;
}) {
  const [tn, setTn] = useState(it.trackingNo);
  // 발송 정보 고치기 — 전에는 발송을 취소해야 했고 그때 회수 기록이 지워졌다(사용자 2026-12-01 점검).
  const [editing, setEditing] = useState(false);
  const [sd, setSd] = useState(it.sentDate ?? date);
  const m = methodOf(it);
  const needsTracking = m === '우편';          // 등기번호는 우편일 때만 — FAX 는 등기가 없다
  const fax = m === 'FAX' ? faxReady(it.faxChecks) : null;

  return (
    <>
    <tr style={it.sent ? { background: '#F6FBF7' } : undefined}>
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
      <td style={{ fontSize: 'var(--fs-1)' }}>
        {it.isElectronic ? (
          <span style={{ color: '#93a3b8' }}>—</span>
        ) : (
          <>
            {it.address || <span style={{ color: 'var(--ink-4)' }}>{m === 'FAX' ? '주소 없음(FAX)' : '주소 미입력'}</span>}
            {it.contactName && <span style={{ color: 'var(--ink-3)' }}> · {it.contactName}</span>}
            {m === 'FAX' && it.phone && <span style={{ color: 'var(--ink-3)' }}> · ☎ {it.phone}</span>}
          </>
        )}
      </td>
      <td>
        {!needsTracking ? (
          <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-1)' }}>{m === 'FAX' ? `FAX ${faxNumberOf(it.note) || '번호 없음'} · 하나팩스` : '해당 없음'}</span>
        ) : it.sent && it.trackingNo && !editing ? (
          <TrackingLink no={it.trackingNo} />
        ) : (
          <input
            value={tn}
            onChange={(e) => setTn(e.target.value)}
            placeholder={it.sent ? '등기번호' : '등기번호 입력 후 발송'}
            style={{ width: '100%', fontSize: 'var(--fs-1)' }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && tn.trim() && !busy && !it.sent) {
                void onRun(() => setSent(it.id, { sent: true, sentDate: date, trackingNo: tn }), '📮 발송 처리');
              }
            }}
          />
        )}
      </td>
      <td style={{ textAlign: 'center', fontSize: 'var(--fs-1)' }}>
        {editing ? (
          <input type="date" value={sd} onChange={(e) => setSd(e.target.value)} style={{ fontSize: 'var(--fs-1)' }} />
        ) : it.sentDate ? it.sentDate.replace(/-/g, '.') : <span style={{ color: 'var(--ink-4)' }}>—</span>}
      </td>
      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
        {it.sent && editing ? (
          <>
            <button
              className="btn-sm btn-p"
              style={{ fontSize: 'var(--fs-0)' }}
              disabled={busy || !sd || (needsTracking && !tn.trim())}
              onClick={() => void onRun(async () => {
                await setSent(it.id, { sentDate: sd, ...(needsTracking ? { trackingNo: tn } : {}) });
                setEditing(false);
              }, '✏️ 발송 정보 수정')}
            >
              저장
            </button>{' '}
            <button className="btn-sm" style={{ fontSize: 'var(--fs-0)' }} disabled={busy}
              onClick={() => { setEditing(false); setTn(it.trackingNo); setSd(it.sentDate ?? date); }}>
              취소
            </button>
          </>
        ) : it.sent ? (
          <>
            <button
              className="btn-sm"
              style={{ fontSize: 'var(--fs-0)', background: '#D1FAE5', color: '#065F46', fontWeight: 700 }}
              disabled={busy}
              title="발송을 취소하고 미발송으로 되돌립니다"
              onClick={() => {
                const lost = it.collectStatus
                  ? `\n\n⚠️ 이 조회처의 회수 기록(${it.collectStatus}${it.returnReason ? ` · ${it.returnReason}` : ''})도 함께 지워집니다.` +
                    (it.collectStatus === '반송' ? '\n반송 뒤 다시 보내려면 발송 취소 대신 [회수관리]의 「재발송」을 쓰세요.' : '')
                  : '';
                if (!confirm(`‘${it.institution}’ 발송을 취소할까요?${lost}`)) return;
                void onRun(() => setSent(it.id, { sent: false }), '↩ 발송 취소');
              }}
            >
              ✅ 발송됨
            </button>{' '}
            <button className="btn-sm" style={{ fontSize: 'var(--fs-0)' }} disabled={busy} title="발송일·등기번호 고치기(회수 기록은 그대로)"
              onClick={() => { setTn(it.trackingNo); setSd(it.sentDate ?? date); setEditing(true); }}>
              ✏️
            </button>
          </>
        ) : (
          <button
            className="btn-sm btn-p"
            style={{ fontSize: 'var(--fs-0)' }}
            disabled={busy || (needsTracking && !tn.trim())}
            title={needsTracking && !tn.trim() ? '우편 발송은 등기번호를 먼저 입력하세요' : fax ? '하나팩스로 보낸 뒤 누르세요' : undefined}
            onClick={() => {
              if (fax && !fax.ready && !confirm(`‘${it.institution}’ FAX 준비가 ${fax.done}/${fax.total} 단계입니다.\n빠진 단계: ${FAX_STEPS.filter((x) => !it.faxChecks[x.key]).map((x) => x.label).join(', ')}\n\n그래도 발송 처리할까요?`)) return;
              void onRun(
                () => setSent(it.id, { sent: true, sentDate: date, trackingNo: needsTracking ? tn : '' }),
                '📮 발송 처리',
              );
            }}
          >
            발송
          </button>
        )}
      </td>
    </tr>
    {fax && <FaxPrepRow conf={conf} it={it} busy={busy} onRun={onRun} />}
    </>
  );
}

// ── FAX 조회 준비 — 체크리스트 + FAX 표지(사용자 2026-12-01, 현대캐피탈) ─────────────
const LS = {
  sender: 'confirmFax.sender',
  senderPhone: 'confirmFax.senderPhone',
  contactPhone: (name: string) => `confirmFax.contactPhone.${name}`,
};
const lsGet = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 저장 못 해도 표지는 만든다 */ } };

function FaxPrepRow({
  conf, it, busy, onRun,
}: {
  conf: Confirmation;
  it: ConfirmItem;
  busy: boolean;
  onRun: (job: () => Promise<void>, done?: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<FaxCoverFields | null>(null);
  const r = faxReady(it.faxChecks);

  function openCover() {
    const base = defaultFaxCover(conf, it, todayYmd());
    setF({
      ...base,
      보내는사람: lsGet(LS.sender) || '정우철 공인회계사',
      보내는전화: lsGet(LS.senderPhone),
      담당연락처: base.담당자 ? lsGet(LS.contactPhone(base.담당자)) : '',
    });
    setOpen(true);
  }
  async function make() {
    if (!f) return;
    if (!f.받는팩스) { alert('받는 곳 팩스번호가 없습니다. 조회처 명세의 비고에 「FAX 02-…」로 넣거나 여기에 적으세요.'); return; }
    lsSet(LS.sender, f.보내는사람);
    lsSet(LS.senderPhone, f.보내는전화);
    if (f.담당자) lsSet(LS.contactPhone(f.담당자), f.담당연락처);
    try {
      await downloadFaxCover(f);
      if (!it.faxChecks.cover) void onRun(() => setFaxCheck(it, 'cover', true), '📠 FAX 표지 — 체크했습니다');
    } catch (e) {
      alert(e instanceof Error ? e.message : 'FAX 표지를 만들지 못했습니다.');
    }
  }
  const field = (k: keyof FaxCoverFields, label: string, w = 150) => (
    <label style={{ display: 'flex', flexDirection: 'column', fontSize: 'var(--fs-0)', color: 'var(--ink-3)', gap: 2 }}>
      {label}
      <input value={f?.[k] ?? ''} onChange={(e) => setF((p) => (p ? { ...p, [k]: e.target.value } : p))}
        style={{ width: w, fontSize: 'var(--fs-1)' }} />
    </label>
  );

  return (
    <tr style={{ background: '#FAF8FF' }}>
      <td></td>
      <td colSpan={7} style={{ fontSize: 'var(--fs-1)', paddingTop: 2 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ color: '#5B21B6', fontWeight: 700 }}>📠 FAX 준비 {r.done}/{r.total}</span>
          {FAX_STEPS.map((st) => (
            <label key={st.key} title={st.hint || undefined} style={{ display: 'flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }}>
              <input type="checkbox" checked={!!it.faxChecks[st.key]} disabled={busy || it.sent}
                onChange={(e) => void onRun(() => setFaxCheck(it, st.key, e.target.checked))} />
              <span style={{ color: it.faxChecks[st.key] ? '#065F46' : 'var(--ink-2)' }}>{st.label}</span>
              {it.faxChecks[st.key] && <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-0)' }}>{it.faxChecks[st.key].slice(5).replace('-', '.')}</span>}
            </label>
          ))}
          <button className="btn-sm" style={{ fontSize: 'var(--fs-0)', marginLeft: 'auto' }} disabled={busy}
            onClick={() => (open ? setOpen(false) : openCover())}>
            {open ? '닫기' : '📄 FAX 표지 만들기'}
          </button>
        </div>
        {open && f && (
          <div style={{ marginTop: 6, padding: 8, border: '1px solid #DDD6FE', borderRadius: 6, background: '#fff' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              {field('받는곳', '받는 곳', 130)}
              {field('받는팩스', '받는 팩스', 120)}
              {field('받는전화', '받는 전화', 120)}
              {field('보내는사람', '보내는 사람(인덕회계법인 …)', 150)}
              {field('보내는팩스', '보내는 팩스', 120)}
              {field('보내는전화', '보내는 전화', 120)}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 6 }}>
              {field('회사명', '회사명(정식 이름)', 170)}
              {field('연도', '연도', 60)}
              {field('날짜', '날짜', 100)}
              {field('담당자', '담당 회계사', 90)}
              {field('담당연락처', '담당 연락처', 120)}
              {field('회신주소', '회신주소', 340)}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginTop: 6 }}>
              {field('첨부서류', '첨부서류', 600)}
              <button className="btn-sm btn-p" style={{ fontSize: 'var(--fs-1)' }} onClick={() => void make()}>⬇ FAX 표지(docx)</button>
            </div>
            <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', marginTop: 4 }}>
              보내는 사람·전화와 담당 연락처는 이 컴퓨터에 기억해 두었다가 다음에 채웁니다. 표지를 받으면 「FAX 표지」가 체크됩니다.
              하나팩스로 보낸 뒤 위 줄의 <b>발송</b>을 누르세요.
            </div>
          </div>
        )}
      </td>
    </tr>
  );
}

/** 진행 막대 — 숫자와 비율을 함께 */
export function Bar({ done, total, color }: { done: number; total: number; color: string }) {
  const r = total > 0 ? (done / total) * 100 : 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{ flex: 1, height: 7, background: '#E9EDF3', borderRadius: 4, overflow: 'hidden', minWidth: 52 }}>
        <div style={{ width: `${r}%`, height: '100%', background: color, transition: 'width .2s' }} />
      </div>
      <span style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-2)', whiteSpace: 'nowrap', minWidth: 52 }}>
        {done}/{total} ({Math.round(r)}%)
      </span>
    </div>
  );
}
