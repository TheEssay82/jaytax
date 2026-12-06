// 감사업무 › 일정·관리 › 📊 감사 진행 현황 — 감사 회사 전체가 어디까지 왔는지(사용자 2026-12-06, 작년 엑셀 「회계감사」 시트).
// 위: 보고서담당별 · 책임회계사별 단계 그래프. 아래: 회사마다 필드 · 일반조서 · 조회서 · 보고서 발행 날짜 · 인쇄.
// 사람이 적는 칸은 audit_progress 에 바로 저장하고, 나머지는 다른 화면에서 가져온다(auditProgressApi.ts).
import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import Loading from '../common/Loading';
import DateParts from '../common/DateParts';
import { useAuth } from '../../context/AuthContext';
import { defaultAuditFy } from '../../lib/dsdNotes';
import { kindLabel, usesLobby, type AuditKind } from '../../lib/auditKind';
import {
  AUDIT_PEOPLE, REVIEWERS, CONF_AR, STEPS, countBy, dartApplies, dartDue, fieldParts, reportDateOf, reviewDue, stepOf, warningsOf,
  type ProgressRec,
} from '../../lib/auditProgress';
import { loadProgress, saveProgress, type ProgressRow } from '../../lib/auditProgressApi';
import { requestConfFocus } from '../../lib/confFocus';

const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const md = (d: string | null) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');

// 단계 색 — 한 색(파랑) 밝은 → 진한, 검사기 통과(ordinal, 2026-12-06). 0 = 아직 필드 전(회색).
const STEP_COLOR = ['#e3e1dc', '#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96'];
const STEP_NAME = ['필드 전', ...STEPS];

type KindFilter = 'all' | 'lobby' | '임의' | 'paper';
const KIND_FILTERS: [KindFilter, string][] = [['all', '전체'], ['lobby', '외감·상장'], ['임의', '임의'], ['paper', 'PAPER']];
const kindIn = (k: AuditKind, f: KindFilter) => f === 'all' || (f === 'lobby' ? usesLobby(k) : f === '임의' ? k === '임의' : k === 'PEF' || k === 'SPC');

export default function AuditProgressTab({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const { role, readonly } = useAuth();
  const canWrite = !readonly && (role === 'superuser' || role === 'accountant' || role === 'per_head_accountant');
  const [fy, setFy] = useState(defaultAuditFy());
  const [rows, setRows] = useState<ProgressRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [kf, setKf] = useState<KindFilter>('all');
  const [who, setWho] = useState<string>('');
  const t = today();

  useEffect(() => {
    let off = false;
    setRows(null); setErr(null);
    loadProgress(fy).then((r) => { if (!off) setRows(r); }).catch((e) => { if (!off) setErr(e instanceof Error ? e.message : '불러오지 못했습니다.'); });
    return () => { off = true; };
  }, [fy]);

  const view = useMemo(() => (rows ?? []).map((r) => {
    const field = fieldParts(r.schedule, t);
    return { ...r, field, step: stepOf({ kind: r.kind, rec: r.rec, field, papersClosed: !!r.gwp?.closed3 }), warns: warningsOf(r.kind, r.rec, t) };
  }), [rows, t]);
  const shown = view.filter((r) => kindIn(r.kind, kf) && (!who || r.rec.reportOwner === who || r.cpa === who));
  const people = useMemo(() => [...new Set(view.flatMap((r) => [r.rec.reportOwner, r.cpa]).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'ko')), [view]);
  // 고르기 후보 — 감사팀 회계사(늘 보임) + 이 해에 이미 적힌 이름. 「법인(지정)」은 책임회계사 표기라 뺀다.
  const pickPeople = useMemo(() => {
    const seen = view.flatMap((r) => [r.rec.reportOwner, r.rec.bankGuide, r.rec.arGuide, r.cpa]).filter((x): x is string => !!x && !x.startsWith('법인'));
    return [...new Set([...AUDIT_PEOPLE, ...seen])];
  }, [view]);
  const pickReview = useMemo(() => [...new Set([...REVIEWERS, ...pickPeople, ...view.map((r) => r.rec.reviewOwner).filter((x): x is string => !!x)])], [view, pickPeople]);
  /** 금융기관 칸 — 📊 조회현황으로 그 해 · 그 회사를 걸러서 */
  const openBank = (r: ProgressRow) => {
    if (!onNavigate) return;
    requestConfFocus({ year: fy, company: r.bank?.company || r.company });
    onNavigate('conf-status');
  };

  async function save(r: ProgressRow, patch: Partial<ProgressRec>) {
    setErr(null);
    setRows((p) => p?.map((x) => (x.entityId === r.entityId ? { ...x, rec: { ...x.rec, ...patch }, saved: true } : x)) ?? null);
    try {
      // 처음 적는 줄은 처음 값(임의·PAPER 의 다트공시 n/a, 작년에서 이어받은 담당·전기 부수)도 함께 남긴다.
      await saveProgress(fy, r.entityId, r.saved ? patch : { na: r.rec.na, reportOwner: r.rec.reportOwner, reviewOwner: r.rec.reviewOwner, bankGuide: r.rec.bankGuide, arGuide: r.rec.arGuide, priorCopies: r.rec.priorCopies, ...patch });
    } catch (e) {
      // 못 남겼으면 화면도 되돌린다(남은 것처럼 보이지 않게).
      setRows((p) => p?.map((x) => (x.entityId === r.entityId ? { ...x, rec: r.rec, saved: r.saved } : x)) ?? null);
      setErr(`${r.company} — 저장하지 못했습니다: ${e instanceof Error ? e.message : ''}`);
    }
  }

  if (!rows && !err) return <Loading title="📊 감사 진행 현황" />;
  const done = shown.filter((r) => r.step === 5).length;

  return (
    <div className="card">
      <div className="chdr" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span>📊 감사 진행 현황</span>
        <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>— 필드 → 조서 마감 → 심리요청 → 심리완료 → 발행(인쇄·다트공시). 감사 대상 연도 FY{fy}</span>
      </div>
      {err && <div className="alert-w">{err}</div>}
      <div className="sbar" style={{ flexWrap: 'wrap' }}>
        <Pills value={fy} onChange={setFy} items={[defaultAuditFy() - 1, defaultAuditFy(), defaultAuditFy() + 1].map((y) => [y, `FY${y}`])} />
        <Pills value={kf} onChange={setKf} items={KIND_FILTERS.map(([k, l]) => [k, `${l} ${view.filter((r) => kindIn(r.kind, k)).length}`])} />
        <select value={who} onChange={(e) => setWho(e.target.value)} style={{ width: 'auto' }} title="보고서담당이나 책임회계사가 이 사람인 회사만">
          <option value="">담당 전체</option>
          {people.map((p) => <option key={p}>{p}</option>)}
        </select>
        <span style={{ fontSize: 'var(--fs-2)', color: 'var(--navy)', fontWeight: 700 }}>발행 완료 {done} / {shown.length}</span>
      </div>

      {shown.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, padding: '4px 4px 12px' }}>
          <StepChart title="보고서담당별" data={countBy(shown, (r) => r.rec.reportOwner ?? '', (r) => r.step)} />
          <StepChart title="책임회계사별(회사담당)" data={countBy(shown, (r) => r.cpa ?? '', (r) => r.step)} />
        </div>
      )}

      {!shown.length ? (
        <div style={{ padding: 16, color: 'var(--ink-3)' }}>FY{fy} 감사 회사가 없습니다 — 매출계약(회계감사)이나 이 화면에 적은 줄이 있으면 나옵니다.</div>
      ) : (
        <div className="tbl-wide" style={{ maxHeight: '70vh', overflow: 'auto' }}>
          <table className="tbl" style={{ fontSize: 'var(--fs-1)', whiteSpace: 'nowrap' }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
              <tr style={{ background: 'var(--surface-2)' }}>
                <th rowSpan={2} style={{ ...STICKY, background: 'var(--surface-2)', zIndex: 3 }}>회사</th>
                <th colSpan={4} style={GH}>담당</th>
                <th colSpan={2} style={GH}>필드 · 조서</th>
                <th colSpan={6} style={GH}>조회서</th>
                <th colSpan={9} style={GH}>보고서 발행</th>
                <th colSpan={3} style={GH}>인쇄</th>
              </tr>
              <tr style={{ background: 'var(--surface-2)' }}>
                {['단계', '보고서', '심리', '책임', '필드(일정)', '일반조서', '금융 안내', '금융기관', '채권 안내', '채권채무', '타처재고', '변호사',
                  '이사회', '주총', '심리요청', '심리완료', '보고서일', '인쇄', '다트공시', '다트만료', '경영자확인서', '부수', '전기', '법인보관'].map((h) => <th key={h}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const rc = r.rec;
                const w = (k: string) => r.warns.find((x) => x.key === k);
                const dart = dartApplies(r.kind, rc.na);
                const rd = reviewDue(r.kind, rc.agmDate);
                const ro = !canWrite;
                const set = (patch: Partial<ProgressRec>) => void save(r, patch);
                const toggleNa = (k: string) => set({ na: rc.na.includes(k) ? rc.na.filter((x) => x !== k) : [...rc.na, k] });
                return (
                  <tr key={r.entityId} style={{ background: r.step === 5 ? 'var(--good-bg)' : undefined }}>
                    <td style={{ ...STICKY, background: r.step === 5 ? 'var(--good-bg)' : '#fff' }}>
                      <b style={{ color: 'var(--navy)' }}>{r.company}</b>
                      <span style={{ marginLeft: 6, fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>{kindLabel(r.kind)}</span>
                      {!r.hasContract && fy >= defaultAuditFy() && <span style={{ marginLeft: 6, fontSize: 'var(--fs-0)', color: 'var(--ink-4)' }} title="이 해 회계감사 계약이 없는 회사(이 화면에 적은 줄로만 보임)">계약 없음</span>}
                      {r.warns.length > 0 && <span style={{ marginLeft: 6, color: 'var(--bad)', fontWeight: 700 }} title={r.warns.map((x) => x.text).join('\n')}>⚠ {r.warns.length}</span>}
                    </td>
                    <td><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: STEP_COLOR[r.step], marginRight: 5 }} />{STEP_NAME[r.step]}</td>
                    <td><PickIn value={rc.reportOwner} options={pickPeople} ro={ro} onSave={(v) => set({ reportOwner: v })} /></td>
                    <td><PickIn value={rc.reviewOwner} options={pickReview} ro={ro} onSave={(v) => set({ reviewOwner: v })} /></td>
                    <td>{r.cpa ?? <span style={{ color: 'var(--ink-4)' }}>—</span>}</td>
                    <td>{r.field.length ? r.field.map((f) => (
                      <span key={f.key} title={`${f.key} ${f.from} ~ ${f.to}`} style={{ marginRight: 6, color: f.done ? 'var(--good)' : f.started ? 'var(--navy)' : 'var(--ink-3)', fontWeight: f.done ? 700 : 400 }}>
                        {f.done ? '✓' : ''}{f.key} {md(f.from)}{f.to !== f.from ? `~${md(f.to)}` : ''}
                      </span>)) : <span style={{ color: 'var(--ink-4)' }}>일정 없음</span>}</td>
                    <td>{gwpText(r)}</td>
                    <td><PickIn value={rc.bankGuide} options={pickPeople} ro={ro} onSave={(v) => set({ bankGuide: v })} title="금융기관조회서 안내담당" /></td>
                    <td>
                      <button type="button" onClick={() => openBank(r)} disabled={!onNavigate}
                        title={`${r.bank ? `조회처 ${r.bank.total} · 발송 ${r.bank.sent} · 회수 ${r.bank.recv}\n` : ''}눌러서 📊 조회현황(조회서 발송관리)에서 보기`}
                        style={{ border: 0, background: 'none', padding: 0, font: 'inherit', cursor: onNavigate ? 'pointer' : 'default', textDecoration: onNavigate ? 'underline dotted' : undefined, textUnderlineOffset: 3,
                          color: r.bank ? (r.bank.total && r.bank.recv === r.bank.total ? 'var(--good)' : 'var(--navy)') : 'var(--ink-4)' }}>
                        {r.bank ? `회수 ${r.bank.recv}/${r.bank.total}` : '없음'} ↗
                      </button>
                    </td>
                    <td><PickIn value={rc.arGuide} options={pickPeople} ro={ro} onSave={(v) => set({ arGuide: v })} title="채권채무조회서 안내담당" /></td>
                    <td>
                      <select value={rc.confAr ?? ''} disabled={ro} onChange={(e) => set({ confAr: (e.target.value || null) as ProgressRec['confAr'] })} style={{ width: 'auto', fontSize: 'var(--fs-1)', color: rc.confAr === '수령완료' ? 'var(--good)' : undefined }}>
                        <option value="">—</option>{CONF_AR.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </td>
                    <td><SentRecv na={rc.invNa} sent={rc.invSent} recv={rc.invRecv} ro={ro} bad={!!w('inv')} onSave={(p) => set({ invNa: p.na, invSent: p.sent, invRecv: p.recv })} /></td>
                    <td><SentRecv na={rc.lawNa} sent={rc.lawSent} recv={rc.lawRecv} ro={ro} bad={!!w('law')} onSave={(p) => set({ lawNa: p.na, lawSent: p.sent, lawRecv: p.recv })} /></td>
                    <td><DateIn value={rc.boardDate} ro={ro} na={rc.na.includes('board')} onNa={() => toggleNa('board')} onSave={(v) => set({ boardDate: v })} /></td>
                    <td><DateIn value={rc.agmDate} ro={ro} onSave={(v) => set({ agmDate: v })} /></td>
                    <td><DateIn value={rc.reviewReq} ro={ro} onSave={(v) => set({ reviewReq: v })} bad={w('reviewReq')?.text} hint={rd ? `기한 ${md(rd)}` : undefined} /></td>
                    <td><DateIn value={rc.reviewDone} ro={ro} onSave={(v) => set({ reviewDone: v })} /></td>
                    <td><DateIn value={rc.reportDate} ro={ro} onSave={(v) => set({ reportDate: v })} placeholder={reportDateOf(rc)} /></td>
                    <td><DateIn value={rc.printedOn} ro={ro} onSave={(v) => set({ printedOn: v })} /></td>
                    <td>{usesLobby(r.kind)
                      ? <DateIn value={rc.dartOn} ro={ro} na={!dart} onNa={() => toggleNa('dart')} onSave={(v) => set({ dartOn: v })} bad={w('dartOn')?.text} />
                      : <span style={{ color: 'var(--ink-4)' }}>n/a</span>}</td>
                    <td style={{ color: 'var(--ink-3)' }}>{dart ? md(dartDue(rc.agmDate)) : 'n/a'}</td>
                    <td>
                      <select value={rc.repLetter ?? ''} disabled={ro} onChange={(e) => set({ repLetter: (e.target.value || null) as ProgressRec['repLetter'] })} style={{ width: 'auto', fontSize: 'var(--fs-1)', color: rc.repLetter === '수령완료' ? 'var(--good)' : undefined }}>
                        <option value="">—</option><option>발송</option><option>수령완료</option>
                      </select>
                    </td>
                    <td><NumIn value={rc.printCopies} ro={ro} onSave={(v) => set({ printCopies: v })} title="회사 필요 부수 + 법인보관용 1부" /></td>
                    <td><NumIn value={rc.priorCopies} ro={ro} onSave={(v) => set({ priorCopies: v })} title="전기 보고서 부수" /></td>
                    <td style={{ textAlign: 'center' }}><input type="checkbox" checked={rc.firmCopy} disabled={ro} onChange={(e) => set({ firmCopy: e.target.checked })} title="회계법인 보관용 1부 포함" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', marginTop: 8, lineHeight: 1.7 }}>
        구분은 📅 기말감사일정, 필드 날짜도 기말감사일정에서 가져오며 마지막 날이 지나면 ✓ 입니다. 금융기관은 조회서 메뉴의 회수 현황(누르면 📊 조회현황으로), 안내담당은 회사에 조회서를 안내하는 사람, 타처재고·변호사는 처음엔 <b>미정</b>, 일반조서는 📘 일반조서 관리의 확정·마감입니다.
        <br />점검: 외감·상장은 <b>심리요청 ≤ 주총 − 7일</b>, <b>다트공시 ≤ 주총 + 14일</b>(다트만료). 임의·PAPER 는 다트공시가 없습니다. 보고서일을 비우면 심리완료일로 봅니다(흐린 글자).
        인쇄 부수는 회사 필요 부수에 법인보관용 1부를 더한 수입니다.
      </div>
    </div>
  );
}

function gwpText(r: ProgressRow & { kind: AuditKind }): ReactNode {
  if (!r.gwp) return <span style={{ color: 'var(--ink-4)' }}>작업 건 없음</span>;
  const top = Math.max(0, ...r.gwp.confirmed);
  const close = usesLobby(r.kind) ? 'Lobby' : 'IBCENTER';
  if (r.gwp.closed3) return <span style={{ color: 'var(--good)', fontWeight: 700 }}>✓ 3차 · {close} 마감</span>;
  return <span title={`3차 확정 뒤 ${close} ${usesLobby(r.kind) ? '올림' : '첨부'}로 마감`}>{top ? `${top}차 확정` : '확정 전'}</span>;
}

// ── 그래프 ────────────────────────────────────────────
function StepChart({ title, data }: { title: string; data: [string, number[]][] }) {
  const max = Math.max(1, ...data.map(([, c]) => c.reduce((s, v) => s + v, 0)));
  const W = 420, rowH = 22, labW = 78, numW = 40, H = data.length * (rowH + 6);
  const bw = W - labW - numW;
  return (
    <div>
      <div style={{ fontWeight: 700, fontSize: 'var(--fs-2)', marginBottom: 4 }}>{title}</div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 'var(--fs-0)', color: 'var(--ink-2)', marginBottom: 6 }}>
        {STEP_NAME.map((n, i) => <span key={n}><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: STEP_COLOR[i], marginRight: 4 }} />{n}</span>)}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label={`${title} 단계별 회사 수`}>
        {data.map(([name, c], i) => {
          const y = i * (rowH + 6);
          const total = c.reduce((s, v) => s + v, 0);
          let x = labW;
          return (
            <g key={name}>
              <text x={labW - 8} y={y + rowH / 2 + 4} textAnchor="end" fontSize="12" fill="#333">{name}</text>
              {c.map((v, k) => {
                if (!v) return null;
                const w = (bw * v) / max;
                const seg = (
                  <Fragment key={k}>
                    <rect x={x} y={y} width={Math.max(1, w - 2)} height={rowH} rx={3} fill={STEP_COLOR[k]}>
                      <title>{`${name} · ${STEP_NAME[k]} ${v}곳`}</title>
                    </rect>
                    {w > 18 && <text x={x + (w - 2) / 2} y={y + rowH / 2 + 4} textAnchor="middle" fontSize="11" fill={k >= 3 ? '#fff' : '#1a1a1a'} pointerEvents="none">{v}</text>}
                  </Fragment>
                );
                x += w;
                return seg;
              })}
              <text x={labW + (bw * total) / max + 6} y={y + rowH / 2 + 4} fontSize="11" fill="#666">{c[5]}/{total}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ── 칸 ───────────────────────────────────────────────
const STICKY: CSSProperties = { position: 'sticky', left: 0, zIndex: 1, minWidth: 180 };
const GH: CSSProperties = { textAlign: 'center', fontSize: 'var(--fs-0)', color: 'var(--ink-3)', borderBottom: '1px solid var(--line)' };
const INP: CSSProperties = { fontSize: 'var(--fs-1)', padding: '1px 4px', height: 24 };

function Pills<T extends string | number>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <span style={{ display: 'inline-flex', border: '1px solid var(--navy)', borderRadius: 999, overflow: 'hidden' }}>
      {items.map(([v, t]) => (
        <button key={String(v)} onClick={() => onChange(v)} style={{
          cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--fs-1)', border: 0, padding: '2px 11px',
          background: value === v ? 'var(--navy)' : '#fff', color: value === v ? '#fff' : 'var(--ink-2)', fontWeight: value === v ? 700 : 400,
        }}>{t}</button>
      ))}
    </span>
  );
}

/**
 * 담당 고르기 — 후보 목록에서 고르고, 목록에 없으면 「직접 입력…」으로 적는다.
 * (전에는 datalist 입력칸이라 이미 적힌 이름으로 후보가 걸러져 다른 사람을 고를 수 없었다 — 사용자 2026-12-07)
 */
const TYPE_OWN = '__own__';
function PickIn({ value, options, onSave, ro, title }: { value: string | null; options: string[]; onSave: (v: string | null) => void; ro: boolean; title?: string }) {
  const [typing, setTyping] = useState(false);
  const [v, setV] = useState('');
  if (ro) return <span title={title}>{value ?? ''}</span>;
  if (typing) {
    const done = () => { setTyping(false); const n = v.trim() || null; if (n !== value) onSave(n); };
    return <input autoFocus value={v} title={title} onChange={(e) => setV(e.target.value)} style={{ ...INP, width: 74 }}
      onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setTyping(false); }} />;
  }
  const opts = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <select value={value ?? ''} title={title} style={{ width: 'auto', fontSize: 'var(--fs-1)', color: value ? undefined : 'var(--ink-4)' }}
      onChange={(e) => {
        const n = e.target.value;
        if (n === TYPE_OWN) { setV(value ?? ''); setTyping(true); return; }
        if ((n || null) !== value) onSave(n || null);
      }}>
      <option value="">—</option>
      {opts.map((o) => <option key={o} value={o}>{o}</option>)}
      <option value={TYPE_OWN}>직접 입력…</option>
    </select>
  );
}

/** 수 칸 */
function NumIn({ value, onSave, ro, title }: { value: number | null; onSave: (v: number | null) => void; ro: boolean; title?: string }) {
  const [v, setV] = useState(value == null ? '' : String(value));
  useEffect(() => setV(value == null ? '' : String(value)), [value]);
  if (ro) return <span title={title}>{value ?? ''}</span>;
  return <input value={v} inputMode="numeric" title={title} onChange={(e) => setV(e.target.value.replace(/[^\d]/g, ''))} style={{ ...INP, width: 36, textAlign: 'right' }}
    onBlur={() => { const n = v === '' ? null : Number(v); if (n !== value) onSave(n); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

/**
 * 날짜 칸 — 앱 공통 DateParts(연 → 월 → 일, 자릿수 차면 다음 칸). 날짜가 다 차면 저장, 지우기는 × 단추.
 * na 를 주면 「n/a」 단추로 해당없음. placeholder = 비었을 때 대신 보는 값(보고서일 ← 심리완료일).
 */
function DateIn({ value, onSave, ro, na, onNa, bad, hint, placeholder }: {
  value: string | null; onSave: (v: string | null) => void; ro: boolean;
  na?: boolean; onNa?: () => void; bad?: string; hint?: string; placeholder?: string | null;
}) {
  const small: CSSProperties = { padding: '0 5px', marginLeft: 3, fontSize: 'var(--fs-0)' };
  const naBtn = onNa && !ro && (
    <button type="button" className="btn-sm" onClick={onNa} title={na ? '해당없음 풀기' : '해당없음으로'} style={small}>{na ? '되살리기' : 'n/a'}</button>
  );
  if (na) return <span style={{ color: 'var(--ink-4)' }}>n/a{naBtn}</span>;
  const tip = bad ?? hint ?? (!value && placeholder ? `비우면 ${placeholder}` : undefined);
  return (
    <span title={tip} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, borderRadius: 4, outline: bad ? '1.5px solid var(--bad)' : undefined, color: bad ? 'var(--bad)' : undefined }}>
      {ro ? <span>{value ?? ''}</span>
        : <DateParts value={value ?? ''} onChange={(v) => { if (v && v !== value) onSave(v); }} style={{ fontSize: 'var(--fs-1)' }} />}
      {!ro && value && <button type="button" className="btn-sm" title="날짜 지우기" onClick={() => onSave(null)} style={{ ...small, marginLeft: 0 }}>×</button>}
      {!value && (hint || placeholder) && <span style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-4)', marginLeft: 3 }}>{hint ?? `= ${md(placeholder ?? null)}`}</span>}
      {naBtn}
    </span>
  );
}

/** 타처재고 · 변호사 — 처음은 미정(null). 「없음」= 해당사항없음, 「해당」이면 보낸·받은 곳 수 */
function SentRecv({ na, sent, recv, ro, bad, onSave }: {
  na: boolean | null; sent: number | null; recv: number | null; ro: boolean; bad: boolean;
  onSave: (p: { na: boolean | null; sent: number | null; recv: number | null }) => void;
}) {
  const small: CSSProperties = { padding: '0 5px', marginLeft: 3, fontSize: 'var(--fs-0)' };
  if (na == null) return (
    <span style={{ color: 'var(--warn)' }} title="아직 정하지 않음 — 해당 여부를 정해 주세요">미정
      {!ro && <><button type="button" className="btn-sm" style={small} onClick={() => onSave({ na: false, sent, recv })}>해당</button>
        <button type="button" className="btn-sm" style={small} onClick={() => onSave({ na: true, sent: null, recv: null })}>없음</button></>}
    </span>
  );
  if (na) return <span style={{ color: 'var(--ink-3)' }}>해당없음{!ro && <button type="button" className="btn-sm" style={small} title="미정으로 되돌리기" onClick={() => onSave({ na: null, sent: null, recv: null })}>미정</button>}</span>;
  if (ro) return <span style={{ color: bad ? 'var(--bad)' : undefined }}>{sent == null ? '—' : `보냄 ${sent} · 받음 ${recv ?? 0}`}</span>;
  return (
    <span style={{ display: 'inline-flex', gap: 3, alignItems: 'center', color: bad ? 'var(--bad)' : undefined }}>
      보냄<NumIn value={sent} ro={false} onSave={(v) => onSave({ na, sent: v, recv })} />
      받음<NumIn value={recv} ro={false} onSave={(v) => onSave({ na, sent, recv: v })} />
      <button type="button" className="btn-sm" style={{ padding: '0 5px', fontSize: 'var(--fs-0)' }} title="해당사항없음" onClick={() => onSave({ na: true, sent: null, recv: null })}>없음</button>
    </span>
  );
}
