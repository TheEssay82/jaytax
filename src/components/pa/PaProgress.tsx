// 결산지원 방 ② 진행 현황(설계 §4) — 인덕만 올린다. 그날그날 최신 정산표(WTB)와 DSD 를 올리면 읽어서 보인다.
//   요약 카드 · 주요 숫자(전 판 대비) · 검증 · 주석별 표(DSD 채움) · 공지 · 판 이력.
// 회사는 「회사 공개」로 표시한 판만 본다(서버 RLS). 인덕 화면에는 「회사에 보이는 판」을 따로 알린다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { paSummary } from '../../lib/paRequest';
import { paCheckScore, paCheckSplit, paCheckStrict, paNoteScore, paNoteInScope, paNoteDone, paMatchTitles, type PaWtbResult, type PaFs } from '../../lib/paWtbRead';
import type { PaDsdResult } from '../../lib/paDsdRead';
import {
  listPaSnapshots, readPaSnapshotFile, uploadPaSnapshot, setPaSnapshotPublic, setPaSnapshotAsOf, deletePaSnapshot, downloadPaSnapshot,
  listPaNotices, addPaNotice, deletePaNotice, listPaRequests,
  type PaSnapshot, type PaSnapKind, type PaNotice, type PaRoom,
} from '../../lib/paApi';

const td: React.CSSProperties = { padding: '5px 8px', borderBottom: '1px solid var(--rule)', fontSize: 'var(--fs-1)', verticalAlign: 'top' };
const th: React.CSSProperties = { ...td, background: '#F1F5F9', fontWeight: 700, textAlign: 'left', whiteSpace: 'nowrap' };
const num: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const when = (s: string) => { const d = new Date(s); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const won = (n: number | null | undefined) => (n == null ? '—' : n < 0 ? `(${Math.abs(Math.round(n)).toLocaleString()})` : Math.round(n).toLocaleString());
const FS_LINES: [keyof PaFs, string][] = [['totalAssets', '자산총계'], ['totalLiabilities', '부채총계'], ['totalEquity', '자본총계'], ['operatingIncome', '영업이익(손실)'], ['netIncome', '당기순이익(손실)']];

function Card({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div style={{ border: '1px solid var(--rule)', borderRadius: 8, padding: '8px 12px', minWidth: 150, background: '#fff' }}>
      <div style={{ fontSize: 'var(--fs-0, 11px)', color: 'var(--ink-3)' }}>{label}</div>
      <div style={{ fontSize: 'var(--fs-3, 18px)', fontWeight: 700, color: 'var(--navy)' }}>{value}</div>
      {sub && <div style={{ fontSize: 'var(--fs-0, 11px)', color: 'var(--ink-3)' }}>{sub}</div>}
    </div>
  );
}

export default function PaProgress({ room, staff, reloadSignal = 0 }: { room: PaRoom; staff: boolean; reloadSignal?: number }) {
  const { readonly } = useAuth();
  const canWrite = staff && !readonly;
  const [snaps, setSnaps] = useState<PaSnapshot[] | null>(null);
  const [notices, setNotices] = useState<PaNotice[]>([]);
  const [reqSum, setReqSum] = useState<{ confirmed: number; total: number } | null>(null);
  const [pkgSum, setPkgSum] = useState<{ got: number; confirmed: number; total: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [onlyScope, setOnlyScope] = useState(true);
  const [showChecks, setShowChecks] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, n, q] = await Promise.all([listPaSnapshots(room.key), listPaNotices(room.key), listPaRequests(room.key)]);
      setSnaps(s); setNotices(n);
      const sum = paSummary(q.filter((r) => r.kind === 'req'), today());
      setReqSum({ confirmed: sum.confirmed, total: sum.total - sum.na });
      const pk = q.filter((r) => r.kind === 'pkg' && !r.closed);
      setPkgSum(pk.length ? { got: pk.filter((r) => r.files.length > 0).length, confirmed: pk.filter((r) => r.status === '확인').length, total: pk.length } : null);
      setErr(null);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setSnaps([]); }
  }, [room.key]);
  useEffect(() => { setSnaps(null); void load(); }, [load, reloadSignal]);

  const run = async (f: () => Promise<void>, done?: string) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await f(); if (done) setMsg(done); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const wtbs = (snaps ?? []).filter((s) => s.kind === 'wtb');
  const dsds = (snaps ?? []).filter((s) => s.kind === 'dsd');
  const wtb = wtbs[0];
  const dsd = dsds[0];
  const w = wtb?.parsed as PaWtbResult | undefined;
  const d = dsd?.parsed as PaDsdResult | undefined;
  // 전 판 대비 — 숫자가 있는 바로 앞 판
  const prevW = wtbs.slice(1).map((s) => s.parsed as PaWtbResult).find((p) => p.fs && FS_LINES.some(([k]) => p.fs![k] != null));
  const chk = paCheckScore(w?.checks ?? null);
  const split = paCheckSplit(w?.checks ?? null);
  // 회사 화면 — 작업 중 구역은 한 줄 요약으로 접어 두고, 누르면 펼친다.
  const [openWip, setOpenWip] = useState<Set<string>>(new Set());
  const ns = paNoteScore(w?.notes ?? null);
  // 주석 진행 — 작업 중 · 작성구분별 건수, 아직 아무것도 시작 전인지(2026-12-26 회사 화면 점검 4번).
  const scopeNotes = (w?.notes ?? []).filter(paNoteInScope);
  const nProg = scopeNotes.filter((n) => !paNoteDone(n) && /중|진행/.test(n.status)).length;
  const parts = [...scopeNotes.reduce((m, n) => m.set(n.part || '—', (m.get(n.part || '—') ?? 0) + 1), new Map<string, number>())];
  const notStarted = scopeNotes.length > 0 && ns.done === 0 && nProg === 0;
  const dsdByTitle = useMemo(() => paMatchTitles((w?.notes ?? []).map((n) => n.title), d?.notes ?? []), [w, d]);
  const pubW = wtbs.find((s) => s.isPublic);
  const pubD = dsds.find((s) => s.isPublic);
  const latest = (snaps ?? [])[0];

  if (snaps === null) return <div className="card" style={{ color: 'var(--ink-3)' }}>불러오는 중…</div>;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {err && <div style={{ color: '#DC2626', fontSize: 'var(--fs-1)' }}>{err}</div>}
      {msg && <div style={{ color: '#15803D', fontSize: 'var(--fs-1)' }}>{msg}</div>}

      <div className="card">
        <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginBottom: 8, flexWrap: 'wrap' }}>
          <b style={{ color: 'var(--navy)' }}>② 진행 현황</b>
          {staff && (
            <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>
              회사에 보이는 판: 정산표 {pubW ? when(pubW.at) : '없음'} · DSD {pubD ? when(pubD.at) : '없음'} — 아래 판 이력에서 「회사 공개」로 고릅니다.
            </span>
          )}
        </div>
        {!wtb && !dsd ? (
          <div style={{ color: 'var(--ink-3)', padding: 8 }}>{staff ? '아직 올린 판이 없습니다. 아래 「판 올리기」에서 정산표(xlsx)나 DSD 를 올려 주세요.' : '아직 공개된 진행 현황이 없습니다.'}</div>
        ) : (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Card label="결산 기준일" value={w?.cover?.periodEnd ?? '—'}
              sub={w?.dataAsOf ? <b style={{ color: 'var(--ink-2)' }}>자료: {w.dataAsOf}</b>
                : staff && w ? <span style={{ color: '#B45309' }}>자료 기준 미입력 — 판 이력에서 적기</span>
                  : w?.cover ? `${w.cover.periodKind ?? ''} · 단위 ${w.cover.unit || '—'}` : undefined} />
            <Card label="최신 판 올린 때" value={latest ? when(latest.at).slice(5) : '—'} sub={latest ? `${latest.kind === 'wtb' ? '정산표' : 'DSD'} · ${latest.byName ?? ''}` : undefined} />
            {!w?.consolidated && (
              <Card label="기본 검증" value={w?.checks ? `${split.strict.ok} / ${split.strict.total}` : '—'}
                sub={split.strict.unknown ? `${split.strict.unknown}줄은 값 없음` : split.strict.issues.length ? `확인 ${split.strict.issues.length}줄` : w?.checks ? '모두 맞음' : undefined} />
            )}
            {!w?.consolidated && split.wip.total > 0 && (
              <Card label="결산 · 주석 작업 중" value={split.wip.issues.length ? `${split.wip.issues.length}줄 남음` : '다 맞음'}
                sub={`${split.wip.total}줄 중 · 자료를 다 넣으면 0`} />
            )}
            {w?.notes || !d
              ? <Card label="주석 완료" value={w?.notes ? `${ns.done} / ${ns.total}` : '—'} sub={notStarted ? '아직 작성 시작 전' : `이번 기간 대상${nProg ? ` · 작성 중 ${nProg}` : ''}`} />
              : <Card label="주석 다 채움" value={`${d.notes.filter((n) => n.fill != null && n.fill >= 1).length} / ${d.notes.filter((n) => n.fill != null).length}`} sub="DSD 숫자 주석 기준" />}
            {pkgSum && <Card label="패키지 확인" value={`${pkgSum.confirmed} / ${pkgSum.total}`} sub={`받음 ${pkgSum.got}곳`} />}
            <Card label="요청자료 확인" value={reqSum ? `${reqSum.confirmed} / ${reqSum.total}` : '—'} sub="해당 없음 제외" />
          </div>
        )}
        {w?.uncached && (
          <div style={{ marginTop: 8, background: '#FFFBEB', border: '1px solid #FCD34D', borderRadius: 6, padding: 8, fontSize: 'var(--fs-1)' }}>
            ⚠ 최신 정산표는 계산값이 비어 있어 숫자 · 검증 결과를 읽지 못했습니다. <b>엑셀에서 한 번 열어 저장한 뒤 올려 주세요.</b> (주석 목록 · 담당 · 상태는 읽었습니다)
          </div>
        )}
        {w && w.unread.length > 0 && <div style={{ marginTop: 6, fontSize: 'var(--fs-1)', color: '#B45309' }}>읽지 못함: {w.unread.join(' · ')}</div>}
      </div>

      {w?.fs && (
        <div className="card">
          <b style={{ color: 'var(--navy)' }}>주요 숫자</b> <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>당기 · 단위 {w.cover?.unit || '원'}{w.dataAsOf ? ` · 자료: ${w.dataAsOf}` : ''}{prevW ? ' · 전 판 대비' : ''}</span>
          <table style={{ borderCollapse: 'collapse', marginTop: 6 }}>
            <thead><tr><th style={th}>과목</th><th style={th}>최신 판</th>{prevW && <th style={th}>전 판</th>}{prevW && <th style={th}>변동</th>}</tr></thead>
            <tbody>
              {[...FS_LINES, ...(w.fs.ownersNetIncome !== undefined ? [['ownersNetIncome', ' ㄴ 지배기업 소유주'], ['nciNetIncome', ' ㄴ 비지배지분']] as [keyof PaFs, string][] : [])].map(([k, label]) => {
                const cur = w.fs![k]; const prev = prevW?.fs?.[k] ?? null;
                return (
                  <tr key={k}>
                    <td style={td}>{label}</td><td style={num}>{won(cur)}</td>
                    {prevW && <td style={num}>{won(prev)}</td>}
                    {prevW && <td style={{ ...num, color: cur != null && prev != null && cur !== prev ? '#B45309' : 'var(--ink-3)' }}>{cur != null && prev != null ? won(cur - prev) : '—'}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {w?.checks && (
        <div className="card">
          <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <b style={{ color: 'var(--navy)' }}>검증</b>
            <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-2)' }}>
              기본 검증 {split.strict.ok} / {split.strict.total}{split.strict.issues.length ? ` · 확인 ${split.strict.issues.length}` : ''}
              {split.wip.total > 0 && ` · 작업 중 ${split.wip.issues.length}줄 남음`}{chk.unknown ? ` · 값 없음 ${chk.unknown}` : ''}
            </span>
            <button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setShowChecks((v) => !v)}>{showChecks ? '남은 줄만' : '전부 보기'}</button>
          </div>
          <div style={{ fontSize: 'var(--fs-0, 11px)', color: 'var(--ink-3)', marginTop: 2 }}>
            <b>기본 검증</b>은 숫자끼리 늘 맞아야 하는 줄입니다(「확인」이면 인덕이 살펴봅니다).
            {split.wip.total > 0 && <> <b>작업 중</b> 줄은 결산 · 주석 자료를 아직 넣는 중이라 차이가 남아 있는 것이며, 오류가 아닙니다 — 자료를 다 넣으면 0 이 됩니다.</>}
          </div>
          {w.checks.map((g) => {
            const strict = paCheckStrict(g);
            const left = g.rows.filter((r) => r.ok === false).length;
            const rows = showChecks ? g.rows : g.rows.filter((r) => r.ok === false);
            if (!rows.length) return null;
            const folded = !strict && !staff && !showChecks && !openWip.has(g.title);
            return (
              <div key={g.title} style={{ marginTop: 6 }}>
                <div style={{ fontWeight: 700, fontSize: 'var(--fs-1)', display: 'flex', gap: 8, alignItems: 'baseline' }}>
                  {g.title}
                  {!strict && <span style={{ fontWeight: 400, color: '#B45309' }}>작업 중 {left}줄 / {g.rows.length}</span>}
                  {!strict && !staff && !showChecks && (
                    <button className="btn-sm" onClick={() => setOpenWip((m) => { const n = new Set(m); if (n.has(g.title)) n.delete(g.title); else n.add(g.title); return n; })}>
                      {folded ? '펼치기' : '접기'}
                    </button>
                  )}
                </div>
                {!folded && (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={`${r.no}-${i}`}>
                          <td style={{ ...td, width: 40 }}>{r.no}</td><td style={td}>{r.item}</td>
                          <td style={{ ...num, width: 140 }}>{won(r.value)}</td>
                          <td style={{ ...td, width: 60, fontWeight: 700, whiteSpace: 'nowrap', color: r.ok === true ? '#15803D' : r.ok === false ? (strict ? '#DC2626' : '#B45309') : 'var(--ink-3)' }}>
                            {r.ok === true ? 'OK' : r.ok === false ? (strict ? '확인' : '작업 중') : '값 없음'}
                          </td>
                          <td style={{ ...td, color: 'var(--ink-3)' }}>{r.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
          {!showChecks && chk.issues.length === 0 && <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)', marginTop: 4 }}>{chk.unknown ? '계산값이 없어 판정하지 못했습니다.' : '남은 줄이 없습니다.'}</div>}
        </div>
      )}

      {(w?.notes || d) && (
        <div className="card">
          <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <b style={{ color: 'var(--navy)' }}>주석별 진행</b>
            {w?.notes && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-2)' }}>완료 {ns.done}{nProg ? ` · 작성 중 ${nProg}` : ''} / {ns.total}</span>}
            {ns.byInduk.length > 0 && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>인덕 담당 {ns.byInduk.map(([k, v]) => `${k} ${v}`).join(' · ')}</span>}
            {ns.byClient.length > 0 && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>회사 담당 {ns.byClient.map(([k, v]) => `${k} ${v}`).join(' · ')}</span>}
            {d && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>DSD: {d.docName} · {dsd ? when(dsd.at) : ''}</span>}
            {w?.notes && (
              <label style={{ marginLeft: 'auto', fontSize: 'var(--fs-1)' }}>
                <input type="checkbox" checked={onlyScope} onChange={(e) => setOnlyScope(e.target.checked)} /> 이번 기간 대상만
              </label>
            )}
          </div>
          {w?.notes && (
            <div style={{ fontSize: 'var(--fs-0, 11px)', color: 'var(--ink-3)', marginTop: 2 }}>
              {notStarted && <div style={{ color: 'var(--ink-2)', marginBottom: 2 }}>아직 주석 작성을 시작하기 전입니다 — 결산 숫자를 먼저 맞춘 뒤 주석을 씁니다. 회사 자료가 필요하면 요청자료로 요청드립니다.</div>}
              작성구분{parts.length > 0 && <> ({parts.map(([k, v]) => `${k} ${v}`).join(' · ')})</>}: <b>PA</b> = 인덕이 작성 · <b>공동</b> = 회사 자료를 받아 함께 작성(회사 담당 칸에 적힌 분께 자료 · 확인을 부탁드립니다)
              {parts.some(([k]) => k === '회사') && <> · <b>회사</b> = 회사가 작성</>}
              {d && <> · <b>DSD 채움</b> = 최신 DSD 판에서 숫자 칸이 채워진 비율</>}
            </div>
          )}
          <div style={{ overflowX: 'auto', marginTop: 6 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr><th style={th}>No</th><th style={th}>주석 제목</th><th style={th}>작성구분</th><th style={th}>인덕 담당</th><th style={th}>회사 담당</th><th style={th}>상태</th>{d && <th style={th}>DSD 채움</th>}</tr>
              </thead>
              <tbody>
                {w?.notes
                  ? w.notes.filter((n) => !onlyScope || paNoteInScope(n)).map((n) => {
                    const dn = dsdByTitle.get(n.title);
                    return (
                      <tr key={n.no} style={{ opacity: paNoteInScope(n) ? 1 : 0.5 }}>
                        <td style={td}>{n.no}</td>
                        <td style={td}>{n.title}{!paNoteInScope(n) && <span style={{ color: 'var(--ink-3)' }}> (이번 기간 {n.thisPeriod || '?'})</span>}{n.remark && <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-0, 11px)' }}>{n.remark}</div>}</td>
                        <td style={td}>{n.part}</td><td style={td}>{n.induk}</td><td style={td}>{n.client}</td>
                        <td style={{ ...td, fontWeight: 700, color: paNoteDone(n) ? '#15803D' : /중|진행/.test(n.status) ? '#1D4ED8' : 'var(--ink-3)' }}>{n.status}</td>
                        {d && <td style={td}><DsdFill n={dn} has /></td>}
                      </tr>
                    );
                  })
                  : d!.notes.map((n) => (
                    <tr key={n.no}><td style={td}>{n.no}</td><td style={td}>{n.title}</td><td style={td} /><td style={td} /><td style={td} /><td style={td} /><td style={td}><DsdFill n={n} has /></td></tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Notices notices={notices} canWrite={canWrite} busy={busy} run={run} roomKey={room.key} />
      <History snaps={snaps} staff={staff} canWrite={canWrite} busy={busy} run={run} roomKey={room.key} />
    </div>
  );
}

function DsdFill({ n, has }: { n: { fill: number | null; filled: number; cells: number; wrong: number; check: number } | undefined; has: boolean }) {
  if (!has) return <span style={{ color: 'var(--ink-3)' }}>—</span>;
  if (!n) return <span style={{ color: 'var(--ink-3)' }}>DSD 에 없음</span>;
  const pct = n.fill == null ? null : Math.round(n.fill * 100);
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      {pct == null ? <span style={{ color: 'var(--ink-3)' }}>서술</span> : (
        <>
          <span style={{ display: 'inline-block', width: 60, height: 8, background: '#E5E7EB', borderRadius: 4, verticalAlign: 'middle', marginRight: 6 }}>
            <span style={{ display: 'block', width: `${pct}%`, height: 8, borderRadius: 4, background: pct >= 100 ? '#16A34A' : '#3B82F6' }} />
          </span>
          {pct}%
        </>
      )}
      {n.wrong > 0 && <span style={{ color: '#DC2626', marginLeft: 6 }}>풋팅 틀림 {n.wrong}</span>}
      {n.check > 0 && <span style={{ color: '#B45309', marginLeft: 6 }}>살펴볼 것 {n.check}</span>}
    </span>
  );
}

function Notices({ notices, canWrite, busy, run, roomKey }: { notices: PaNotice[]; canWrite: boolean; busy: boolean; roomKey: string; run: (f: () => Promise<void>, done?: string) => Promise<void> }) {
  const [text, setText] = useState('');
  if (!canWrite && notices.length === 0) return null;
  return (
    <div className="card">
      <b style={{ color: 'var(--navy)' }}>📢 공지</b>
      {canWrite && (
        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="일정 · 고지 — 회사 담당자에게 알림이 갑니다" style={{ flex: 1 }} />
          <button className="btn-p" disabled={busy || !text.trim()} onClick={() => void run(async () => { await addPaNotice(roomKey, text); setText(''); }, '공지를 올렸습니다.')}>올리기</button>
        </div>
      )}
      {notices.length === 0 && <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)', marginTop: 4 }}>아직 공지가 없습니다.</div>}
      {notices.map((n) => (
        <div key={n.id} style={{ borderBottom: '1px solid var(--rule)', padding: '6px 0', fontSize: 'var(--fs-1)' }}>
          <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-0, 11px)' }}>
            {when(n.at)} · {n.byName ?? ''}
            {canWrite && <button className="btn-sm" style={{ marginLeft: 8 }} disabled={busy} onClick={() => { if (confirm('이 공지를 지울까요?')) void run(() => deletePaNotice(n.id)); }}>지우기</button>}
          </div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{n.body}</div>
        </div>
      ))}
    </div>
  );
}

function History({ snaps, staff, canWrite, busy, run, roomKey }: { snaps: PaSnapshot[]; staff: boolean; canWrite: boolean; busy: boolean; roomKey: string; run: (f: () => Promise<void>, done?: string) => Promise<void> }) {
  const [pick, setPick] = useState<{ file: File; kind: PaSnapKind; parsed: Awaited<ReturnType<typeof readPaSnapshotFile>> } | null>(null);
  const [memo, setMemo] = useState('');
  const [pub, setPub] = useState(false);
  const [asOf, setAsOf] = useState('');
  const [editAsOf, setEditAsOf] = useState<{ id: string; text: string } | null>(null);
  const [readErr, setReadErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  async function choose(file: File) {
    setReadErr(null); setPick(null);
    const kind: PaSnapKind | null = /\.xlsx$/i.test(file.name) ? 'wtb' : /\.dsd$/i.test(file.name) ? 'dsd' : null;
    if (!kind) { setReadErr('정산표(.xlsx)나 DSD(.dsd)만 올립니다.'); return; }
    try { const parsed = await readPaSnapshotFile(kind, file); setPick({ file, kind, parsed }); setAsOf(kind === 'wtb' ? (parsed as PaWtbResult).dataAsOf ?? '' : ''); }
    catch (e) { setReadErr(e instanceof Error ? e.message : String(e)); }
  }
  const summary = (s: { kind: PaSnapKind; parsed: unknown }) => {
    if (s.kind === 'wtb') {
      const w = s.parsed as PaWtbResult; const c = paCheckSplit(w.checks);
      if (w.consolidated) return `연결 정산표 · ${w.cover?.periodEnd ?? ''} · 자산 ${won(w.fs?.totalAssets)}${w.uncached ? ' · ⚠ 계산값 없음' : ''}`;
      return `공시목록 ${w.notes?.length ?? '—'}줄 · 기본 검증 ${w.checks ? `${c.strict.ok}/${c.strict.total}${c.wip.total ? ` · 작업 중 ${c.wip.issues.length}줄` : ''}` : '—'}${w.uncached ? ' · ⚠ 계산값 없음' : ''}`;
    }
    const d = s.parsed as PaDsdResult;
    return `${d.docName || 'DSD'} · 주석 ${d.notes.length}개`;
  };

  return (
    <div className="card">
      <b style={{ color: 'var(--navy)' }}>판 이력</b>
      {canWrite && (
        <div style={{ margin: '6px 0', padding: 8, border: '1px dashed var(--rule)', borderRadius: 6 }}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void choose(f); }}>
          <div style={{ fontSize: 'var(--fs-1)' }}>
            판 올리기 — 정산표 엔진(.xlsx, <b>엑셀에서 한 번 저장한 파일</b>) 또는 DSD(.dsd)를 끌어 놓거나{' '}
            <button className="btn-sm" onClick={() => ref.current?.click()}>파일 고르기</button>
            <input ref={ref} type="file" accept=".xlsx,.dsd" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void choose(f); }} />
          </div>
          {readErr && <div style={{ color: '#DC2626', fontSize: 'var(--fs-1)' }}>{readErr}</div>}
          {pick && (
            <div style={{ marginTop: 6, fontSize: 'var(--fs-1)', display: 'grid', gap: 4 }}>
              <div><b>{pick.file.name}</b> — {summary(pick)}</div>
              {pick.kind === 'wtb' && (pick.parsed as PaWtbResult).uncached && <div style={{ color: '#B45309' }}>⚠ 계산값이 비어 있습니다 — 엑셀에서 한 번 열어 저장한 뒤 올리면 숫자 · 검증이 보입니다. 이대로 올려도 주석 목록은 보입니다.</div>}
              {pick.kind === 'wtb' && (
                <label>자료 기준 <input value={asOf} onChange={(e) => setAsOf(e.target.value)} placeholder="예: 11월 말 시산표 반영" style={{ width: 260 }} />
                  <span style={{ color: 'var(--ink-3)' }}> — 숫자가 몇 월 자료까지인지. 회사 화면 「결산 기준일」 카드에 보입니다.</span></label>
              )}
              <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="한 줄 메모(선택)" />
              <label><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /> 회사 공개 — 회사 담당자도 이 판을 보고 파일을 내려받습니다(감사인 제출용 DSD · 주석 기초자료 엑셀)</label>
              <div>
                <button className="btn-p" disabled={busy} onClick={() => void run(async () => { const parsed = pick.kind === 'wtb' && asOf.trim() ? { ...(pick.parsed as PaWtbResult), dataAsOf: asOf.trim() } : pick.parsed;
                  await uploadPaSnapshot(roomKey, pick.kind, pick.file, parsed, memo, pub); setPick(null); setMemo(''); setPub(false); setAsOf(''); }, '판을 올렸습니다.')}>올리기</button>{' '}
                <button className="btn-sm" onClick={() => setPick(null)}>취소</button>
              </div>
            </div>
          )}
        </div>
      )}
      {snaps.length === 0 && <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>아직 판이 없습니다.</div>}
      {snaps.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 4 }}>
          <thead><tr><th style={th}>올린 때</th><th style={th}>종류</th><th style={th}>파일</th><th style={th}>읽은 것</th><th style={th}>메모</th>{staff && <th style={th}>회사 공개</th>}{canWrite && <th style={th} />}</tr></thead>
          <tbody>
            {snaps.map((s) => (
              <tr key={s.id}>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{when(s.at)}<div style={{ color: 'var(--ink-3)' }}>{s.byName ?? ''}</div></td>
                <td style={td}>{s.kind === 'wtb' ? '정산표' : 'DSD'}</td>
                <td style={td}><a href="#" onClick={(e) => { e.preventDefault(); void run(() => downloadPaSnapshot(s)); }}>{s.name}</a></td>
                <td style={{ ...td, color: 'var(--ink-2)' }}>
                  {summary(s)}
                  {s.kind === 'wtb' && (editAsOf?.id === s.id ? (
                    <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
                      <input autoFocus value={editAsOf.text} onChange={(e) => setEditAsOf({ id: s.id, text: e.target.value })} placeholder="예: 11월 말 시산표 반영" style={{ width: 200 }} />
                      <button className="btn-p" disabled={busy} onClick={() => void run(async () => { await setPaSnapshotAsOf(s, editAsOf.text); setEditAsOf(null); }, '자료 기준을 적었습니다.')}>저장</button>
                      <button className="btn-sm" onClick={() => setEditAsOf(null)}>취소</button>
                    </div>
                  ) : (
                    <div style={{ fontSize: 'var(--fs-0, 11px)' }}>
                      {(s.parsed as PaWtbResult).dataAsOf ? <>자료: {(s.parsed as PaWtbResult).dataAsOf}</> : canWrite && <span style={{ color: '#B45309' }}>자료 기준 없음</span>}
                      {canWrite && <button className="btn-sm" style={{ marginLeft: 6 }} onClick={() => setEditAsOf({ id: s.id, text: (s.parsed as PaWtbResult).dataAsOf ?? '' })}>{(s.parsed as PaWtbResult).dataAsOf ? '고치기' : '적기'}</button>}
                    </div>
                  ))}
                </td>
                <td style={td}>{s.memo}</td>
                {staff && (
                  <td style={td}>
                    <input type="checkbox" checked={s.isPublic} disabled={!canWrite || busy}
                      onChange={() => void run(() => setPaSnapshotPublic(s.id, !s.isPublic), s.isPublic ? '회사 공개를 거뒀습니다.' : '회사에 공개했습니다.')} />
                  </td>
                )}
                {canWrite && <td style={td}><button className="btn-sm" disabled={busy} onClick={() => { if (confirm(`「${s.name}」 판을 지울까요?`)) void run(() => deletePaSnapshot(s), '판을 지웠습니다.'); }}>지우기</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
