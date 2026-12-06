// ⑤ 계획조서 진행 — 담당이사 회사마다 2000번대까지의 필수 조서 작성과 Audit Lobby 업로드를 한 표로(사용자 2026-12-02).
// Audit Lobby 진행(옛 이름 「품질관리실 진행」, 사용자 2026-12-06 「그냥 AUDIT LOBBY 용 회사 진행상황」) — 외감·상장만.
// 회사 목록 = 담당이사별 확인 파일 「감사필수절차수행및조서화확인_담당이사명.xlsx」의 그 담당이사 줄. 같은 양식에 결과를 채워 내려받는다.
import { useEffect, useMemo, useState } from 'react';
import { listProgress } from '../../lib/gwpStageApi';
import { useAuth } from '../../context/AuthContext';
import {
  uploadQcFile, listQcFiles, listQcRows, setQcRowEngagement, setQcRowOverride, latestCatalogs, listBasis, listLobby, setLobbyUploaded, fillQcFile, listEngLite,
  type QcFile, type QcRowRec, type LobbyRec, type EngLite,
} from '../../lib/gwpQcApi';
import { judge, exportText, codesIn, yearEndSummary, type Cell, type QcColumn } from '../../lib/gwpQc';
import type { Catalog } from '../../lib/gwpCatalog';

const COLUMNS: QcColumn[] = [
  ['2110-2', '감사위험재평가'], ['2110-1', '감사전략계획서'], ['2100A', '사업·법규 이해'], ['2700A', '중요성'], ['2120A', '분석적절차'],
  ['2301, 2302', '감사위험 평가'], ['2511,2512,2513,2530,2531,2531A', '통제환경'], ['2520, 2532, 2533', '정보시스템'], ['3150', '통제 운영효과성'],
].map(([t, label], k) => ({ col: 7 + k, label, codes: codesIn(t), text: t }));

const TONE: Record<Cell['mark'], { bg: string; ink: string; t: string }> = {
  O: { bg: 'var(--good-bg)', ink: 'var(--good)', t: 'O' },
  해당없음: { bg: '#EEF2FF', ink: '#3730A3', t: 'N/A' },
  작성완료: { bg: '#FEF9C3', ink: '#854D0E', t: '작성' },
  작성중: { bg: '#FFEDD5', ink: '#9A3412', t: '중' },
  없음: { bg: 'var(--bad-bg)', ink: 'var(--bad)', t: '없음' },
  '자료 없음': { bg: '#F3F4F6', ink: 'var(--ink-4)', t: '—' },
};
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

export default function GwpQcBoard({ canWrite }: { canWrite: boolean }) {
  const [fy, setFy] = useState(2026);
  const [files, setFiles] = useState<QcFile[]>([]);
  const [partner, setPartner] = useState('조현규');
  const [rows, setRows] = useState<QcRowRec[]>([]);
  const [cats, setCats] = useState<Map<string, { version: number; catalog: Catalog; fileName: string }>>(new Map());
  const [basis, setBasis] = useState<Map<string, string>>(new Map());
  const [lobby, setLobby] = useState<LobbyRec[]>([]);
  const [prog, setProg] = useState<Map<string, { confirmed: number[] }>>(new Map());
  const [engs, setEngs] = useState<EngLite[]>([]);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { profileName } = useAuth();
  // 내 담당만(사용자 2026-12-05) — 확인 파일의 「책임」 회계사가 나인 줄. null = 아직 안 고름(내 줄이 있으면 켬).
  const [mineOnly, setMineOnly] = useState<boolean | null>(null);
  // 판 — 중간단계(1차 계획·2000번대·Audit Lobby 1차) | 기말단계(판 전체·3차 확정·Audit Lobby 3차). 사용자 2026-12-06.
  const [phase, setPhase] = useState<'mid' | 'end'>('mid');
  const file = files.find((f) => f.partner === partner) ?? null;

  async function load() {
    setErr(null);
    try {
      const fs = await listQcFiles(fy);
      setFiles(fs);
      const f = fs.find((x) => x.partner === partner) ?? fs[0] ?? null;
      if (f && f.partner !== partner) setPartner(f.partner);
      const rs = f ? await listQcRows(f.id) : [];
      setRows(rs);
      const ids = rs.map((r) => r.engagementId).filter((x): x is string => !!x);
      const [c, b, l, p, e] = await Promise.all([latestCatalogs(ids), listBasis(ids), listLobby(ids), listProgress(), listEngLite(fy)]);
      setCats(c); setBasis(b); setLobby(l); setProg(p as Map<string, { confirmed: number[] }>); setEngs(e.filter((x) => x.scope === '별도'));
    } catch (x) { setErr(x instanceof Error ? x.message : '불러오지 못했습니다.'); }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [fy, partner]);

  const lobbyOf = (id: string | null, stage: 1 | 3 = 1) => (id ? lobby.find((l) => l.engagementId === id && l.stage === stage) ?? null : null);
  const table = useMemo(() => rows.map((r) => {
    const c = r.engagementId ? cats.get(r.engagementId) ?? null : null;
    const lb = lobbyOf(r.engagementId);
    const cells = COLUMNS.map((col) => judge(col, c?.catalog ?? null, !!lb?.uploadedOn, r.overrides));
    return { r, c, lb, cells, done: cells.every((x) => x.mark === 'O' || x.mark === '해당없음') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows, cats, lobby]);
  // 기말단계 — 기말에는 판 전체가 새로 올라가므로 조서별 칸 대신 판 하나를 센다. 완료 = 3차 확정 + Audit Lobby 3차 올림.
  const endTable = useMemo(() => rows.map((r) => {
    const c = r.engagementId ? cats.get(r.engagementId) ?? null : null;
    const lb = lobbyOf(r.engagementId, 3);
    const conf = !!r.engagementId && !!prog.get(r.engagementId)?.confirmed.includes(3);
    const left = !r.engagementId ? ['JAYTAX 작업 건'] : [conf ? '' : '3차 확정', lb?.uploadedOn ? '' : 'Lobby 올림'].filter(Boolean);
    return { r, c, lb, conf, sum: yearEndSummary(c?.catalog ?? null), left, done: left.length === 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows, cats, lobby, prog]);
  const cur: { r: QcRowRec; done: boolean }[] = phase === 'mid' ? table : endTable;
  const doneN = cur.filter((t) => t.done).length;
  const mineOf = <T extends { r: QcRowRec }>(xs: T[]) => xs.filter((t) => !!profileName && t.r.cpa === profileName);
  const mine = mineOf(cur);
  const mineOn = (mineOnly ?? mine.length > 0) && mine.length > 0;
  const shown = mineOn ? mineOf(table) : table;               // 화면만 거른다 — 「결과 채워 내려받기」는 늘 담당이사 전체 줄
  const shownEnd = mineOn ? mineOf(endTable) : endTable;

  async function onUpload(f: File | undefined) {
    if (!f) return;
    setBusy('up'); setErr(null);
    try { await uploadQcFile(fy, partner, f); await load(); setMsg(`${f.name} — 담당이사 ${partner} 회사 목록을 올렸습니다.`); }
    catch (x) { setErr(x instanceof Error ? x.message : '올리지 못했습니다.'); } finally { setBusy(''); }
  }
  async function onExport() {
    if (!file) return;
    setBusy('ex'); setErr(null);
    try {
      const cells = new Map(table.map((t) => [t.r.rowNo, t.cells.map((c, k) => ({ col: COLUMNS[k].col, text: exportText(c) }))]));
      const bytes = await fillQcFile(file, cells);
      const name = file.fileName.replace(/담당이사명/, partner).replace(/\.xlsx$/i, '') + `_${today().replace(/-/g, '')}.xlsx`;
      const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMsg(`${name} — 「O」(작성+Audit Lobby 업로드)·「해당없음」만 적었습니다. 나머지 칸과 비고는 확인해 채운 뒤 제출하세요.`);
    } catch (x) { setErr(x instanceof Error ? x.message : '내려받지 못했습니다.'); } finally { setBusy(''); }
  }
  async function toggleUp(id: string, on: boolean, date?: string, stage: 1 | 3 = 1) {
    setBusy(`lb:${id}`); setErr(null);
    try { await setLobbyUploaded(id, stage, on ? date ?? today() : null); setLobby(await listLobby(rows.map((r) => r.engagementId).filter((x): x is string => !!x))); }
    catch (x) { setErr(x instanceof Error ? x.message : '저장하지 못했습니다.'); } finally { setBusy(''); }
  }
  /** 「없음」 칸을 눌러 별도 파일(docx)로 갈음 — 다시 누르면 해제. */
  async function toggleAlt(r: QcRowRec, col: QcColumn, cell: Cell) {
    if (!canWrite || col.codes.length !== 1) return;
    const code = col.codes[0];
    const on = r.overrides[code] === 'docx';
    if (!on && cell.mark !== '없음') return;
    if (!confirm(on ? `${r.clientName} ${code} — 별도 파일(docx) 갈음을 해제할까요?` : `${r.clientName} ${code} 를 별도 파일(docx)로 Audit Lobby 에 올렸나요?
워크북 시트 대신 별도 파일로 갈음한 것으로 봅니다.`)) return;
    try { await setQcRowOverride(r, code, on ? null : 'docx'); await load(); } catch (x) { setErr(x instanceof Error ? x.message : '저장하지 못했습니다.'); }
  }
  async function match(rowId: string, id: string) {
    try { await setQcRowEngagement(rowId, id || null); await load(); } catch (x) { setErr(x instanceof Error ? x.message : '저장하지 못했습니다.'); }
  }

  return (
    <div className="card">
      <div className="chdr" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span>Audit Lobby 진행</span>
        <span style={{ display: 'inline-flex', border: '1px solid var(--navy)', borderRadius: 999, overflow: 'hidden' }}>
          {([['mid', '중간단계 · 계획조서'], ['end', '기말단계 · 판 전체']] as const).map(([v, t]) => (
            <button key={v} onClick={() => setPhase(v)} style={{
              cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--fs-1)', border: 0, padding: '3px 12px',
              background: phase === v ? 'var(--navy)' : '#fff', color: phase === v ? '#fff' : 'var(--ink-2)', fontWeight: phase === v ? 700 : 400,
            }}>{t}</button>
          ))}
        </span>
        <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>
          {phase === 'mid'
            ? <>— 외감·상장 회사의 2000번대 필수 조서 작성 + Audit Lobby 업로드(FY{fy} 기한 {fy + 1}-01-20)</>
            : <>— 기말에는 일반조서 판 전체를 손봐 다시 올립니다: 3차 기말 완료 확정 + Audit Lobby 3차 업로드</>}
        </span>
      </div>
      {err && <div className="alert-w">{err}</div>}
      {msg && <div className="alert-s" style={{ fontSize: 'var(--fs-2)' }}>{msg}</div>}
      <div className="sbar">
        <select value={fy} onChange={(e) => setFy(Number(e.target.value))}>{[2026, 2027].map((y) => <option key={y} value={y}>FY{y}</option>)}</select>
        <select value={partner} onChange={(e) => setPartner(e.target.value)}>
          {[...new Set([partner, ...files.map((f) => f.partner)])].map((p) => <option key={p}>{p}</option>)}
        </select>
        {file && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>{file.fileName} · {file.createdAt.slice(0, 10)}</span>}
        {mine.length > 0 && (
          <span style={{ display: 'inline-flex', border: '1px solid var(--navy)', borderRadius: 999, overflow: 'hidden' }} title="내 담당 = 확인 파일의 「책임」 칸이 나인 회사">
            {([[true, `👤 내 담당 ${mine.length}`], [false, `모두 ${cur.length}`]] as const).map(([v, t]) => (
              <button key={String(v)} onClick={() => setMineOnly(v)} style={{
                cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--fs-1)', border: 0, padding: '2px 11px',
                background: mineOn === v ? 'var(--navy)' : '#fff', color: mineOn === v ? '#fff' : 'var(--ink-2)', fontWeight: mineOn === v ? 700 : 400,
              }}>{t}</button>
            ))}
          </span>
        )}
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--navy)', fontWeight: 700 }}>
          {mineOn ? <>내 담당 완료 {mine.filter((t) => t.done).length} / {mine.length} <span style={{ fontWeight: 400, color: 'var(--ink-3)' }}>(전체 {doneN} / {rows.length})</span></> : <>완료 {doneN} / {rows.length}</>}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {canWrite && (
            <label className="btn-sm" style={{ cursor: 'pointer' }} title="메일로 받은 「감사필수절차수행및조서화확인_담당이사명.xlsx」">
              {busy === 'up' ? '올리는 중…' : '확인 파일 올리기'}
              <input type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { void onUpload(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          )}
          {phase === 'mid' && <button className="btn-sm btn-p" disabled={!file || !!busy} onClick={() => void onExport()}>{busy === 'ex' ? '채우는 중…' : '⬇ 결과 채워 내려받기'}</button>}
        </span>
      </div>
      {!file ? (
        <div style={{ padding: 16, color: 'var(--ink-3)' }}>메일로 받은 확인 파일(감사필수절차수행및조서화확인)을 「확인 파일 올리기」로 올리면 담당이사 <b>{partner}</b>의 회사가 여기 줄로 나옵니다.</div>
      ) : phase === 'end' ? (
        <div className="tbl-wide">
          <table className="tbl" style={{ fontSize: 'var(--fs-1)' }}>
            <thead><tr style={{ background: 'var(--surface-2)' }}>
              <th>거래처</th><th style={{ width: 60 }}>책임</th><th style={{ width: 70 }}>조서 기준</th><th style={{ width: 90 }}>판 · 단계</th>
              <th style={{ width: 70, textAlign: 'center' }}>조서 시트</th>
              <th style={{ width: 280, textAlign: 'center' }} title="시트 탭 색 — 초록 확인·새로 넣을 것 없음 · 노랑 수정함 · 빨강 손 안 댐 · 없음=탭 색 없음 · 기타=그 밖의 색">탭 색<div style={{ fontWeight: 400, fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>초록 확인 · 노랑 수정 · 빨강 손 안 댐</div></th>
              <th style={{ width: 80, textAlign: 'center' }} title="조서목록 작성일이 찍힌 시트">작성일</th>
              <th style={{ width: 80, textAlign: 'center' }}>3차 확정</th>
              <th style={{ width: 150 }}>Audit Lobby(기말)</th>
            </tr></thead>
            <tbody>
              {shownEnd.map(({ r, c, lb, conf, sum, left, done }) => (
                <tr key={r.id} className={done ? 'qc-done' : undefined}>
                  <td>
                    <b>{r.clientName}</b> <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-0)' }}>{r.detail}</span>
                    {done ? <span className="qc-badge qc-badge-done">✓ 완료</span> : <span className="qc-badge qc-badge-left">남은 {left.join(' · ')}</span>}
                  </td>
                  <td>{r.cpa}</td>
                  <td style={{ fontSize: 'var(--fs-0)' }}>{r.engagementId ? (basis.get(r.engagementId) ?? '세팅 전').replace('감사기준', '').replace('회계기준', '') : '—'}</td>
                  <td style={{ fontSize: 'var(--fs-0)' }}>{c ? `v${c.version}` : '—'}{r.engagementId ? ' ' + [1, 2, 3].map((n) => prog.get(r.engagementId!)?.confirmed.includes(n) ? `${n}차✓` : '').filter(Boolean).join(' ') : ''}</td>
                  <td style={{ textAlign: 'center' }}>{sum ? sum.papers : '—'}</td>
                  <td style={{ textAlign: 'center' }}>
                    {sum ? (
                      <span style={{ display: 'inline-flex', gap: 4 }}>
                        <span className="qc-tone" style={{ background: 'var(--good-bg)', color: 'var(--good)' }} title="초록 — 확인·새로 넣을 것 없음">초 {sum.green}</span>
                        <span className="qc-tone" style={{ background: '#FEF9C3', color: '#854D0E' }} title="노랑 — 수정함">노 {sum.yellow}</span>
                        <span className="qc-tone" style={{ background: sum.red ? 'var(--bad-bg)' : '#F3F4F6', color: sum.red ? 'var(--bad)' : 'var(--ink-4)' }} title="빨강 — 손 안 댐">빨 {sum.red}</span>
                        {sum.none > 0 && <span className="qc-tone" style={{ background: '#F3F4F6', color: '#4B5563', border: '1px dashed #9CA3AF' }} title="탭 색 없음 — 아직 색을 칠하지 않은 시트">없음 {sum.none}</span>}
                        {sum.other > 0 && <span className="qc-tone" style={{ background: '#EEF2FF', color: '#4338CA' }} title="그 밖의 색(하늘색·테마색 등) — 초록·노랑·빨강이 아닌 색">기타 {sum.other}</span>}
                      </span>
                    ) : <span style={{ color: 'var(--ink-4)' }}>—</span>}
                  </td>
                  <td style={{ textAlign: 'center', fontSize: 'var(--fs-0)' }}>{sum ? `${sum.dated} / ${sum.papers}` : '—'}</td>
                  <td style={{ textAlign: 'center' }}>{r.engagementId ? (conf ? <b style={{ color: 'var(--good)' }}>✓</b> : <span style={{ color: 'var(--ink-4)' }}>—</span>) : '—'}</td>
                  <td style={{ fontSize: 'var(--fs-0)' }}>
                    {lb?.downloadedVersion && <div style={{ color: 'var(--ink-3)' }}>내려받음 v{lb.downloadedVersion} · {lb.downloadedAt?.slice(5, 10)}</div>}
                    {r.engagementId ? (
                      <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        <input type="checkbox" checked={!!lb?.uploadedOn} disabled={!canWrite || busy === `lb:${r.engagementId}`}
                          onChange={(e) => void toggleUp(r.engagementId!, e.target.checked, undefined, 3)} />
                        {lb?.uploadedOn ? <input type="date" value={lb.uploadedOn} disabled={!canWrite} style={{ fontSize: 'var(--fs-0)' }}
                          onChange={(e) => void toggleUp(r.engagementId!, true, e.target.value, 3)} /> : '올림 완료'}
                      </label>
                    ) : <span style={{ color: 'var(--ink-4)' }}>JAYTAX 밖</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', marginTop: 6, lineHeight: 1.7 }}>
            기말에는 중간에 올린 조서도 고칠 곳이 많아 <b>판 전체</b>를 다시 올립니다. 그래서 조서별 칸 대신 최신 판 하나를 셉니다 —
            조서 시트(보이는 것) · 탭 색(빨강·색 없음이 0 이 될 때까지) · 조서목록 작성일 · 3차 기말 완료 확정 · Audit Lobby 3차 「올림 완료」.
            <b style={{ color: 'var(--good)' }}> ✓ 완료</b> = 3차 확정 + Audit Lobby 올림. 회사 목록은 중간단계 확인 파일 그대로입니다.
          </div>
        </div>
      ) : (
        <div className="tbl-wide">
          <table className="tbl" style={{ fontSize: 'var(--fs-1)' }}>
            <thead><tr style={{ background: 'var(--surface-2)' }}>
              <th>거래처</th><th style={{ width: 60 }}>책임</th><th style={{ width: 70 }}>조서 기준</th><th style={{ width: 70 }}>판 · 1차</th>
              {COLUMNS.map((c) => <th key={c.col} style={{ width: 58, textAlign: 'center' }} title={c.text}>{c.codes[0]}<div style={{ fontWeight: 400, fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>{c.label}</div></th>)}
              <th style={{ width: 150 }}>Audit Lobby(계획)</th>
            </tr></thead>
            <tbody>
              {shown.map(({ r, c, lb, cells, done }) => (
                // 완료 줄은 한눈에 갈리게 — 칸마다 초록을 칠하고(줄에만 칠하면 표의 마우스 올림 흰색에 덮인다)
                // 왼쪽 초록 띠·「✓ 완료」를 붙인다. 아직인 줄은 흰 바탕에 남은 칸 수(사용자 2026-12-06 「배경색이 분명하지 않다」).
                <tr key={r.id} className={done ? 'qc-done' : undefined}>
                  <td>
                    <b>{r.clientName}</b> <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-0)' }}>{r.detail}</span>
                    {done
                      ? <span className="qc-badge qc-badge-done">✓ 완료</span>
                      : <span className="qc-badge qc-badge-left">남은 {cells.filter((x) => x.mark !== 'O' && x.mark !== '해당없음').length}칸</span>}
                    {!r.engagementId && canWrite && (
                      <div><select style={{ fontSize: 'var(--fs-0)' }} value="" onChange={(e) => void match(r.id, e.target.value)}>
                        <option value="">JAYTAX 작업 건 고르기…</option>
                        {engs.map((e) => <option key={e.id} value={e.id}>{e.entityName}</option>)}
                      </select></div>
                    )}
                  </td>
                  <td>{r.cpa}</td>
                  <td style={{ fontSize: 'var(--fs-0)' }}>{r.engagementId ? (basis.get(r.engagementId) ?? '세팅 전').replace('감사기준', '').replace('회계기준', '') : '—'}</td>
                  <td style={{ fontSize: 'var(--fs-0)' }}>{c ? `v${c.version}` : '—'}{r.engagementId && prog.get(r.engagementId)?.confirmed.includes(1) ? ' · 1차✓' : ''}</td>
                  {cells.map((x, k) => (
                    <td key={k} style={{ textAlign: 'center', cursor: canWrite && COLUMNS[k].codes.length === 1 && (x.mark === '없음' || r.overrides[COLUMNS[k].codes[0]]) ? 'pointer' : undefined }}
                      title={(x.note || x.mark) + (canWrite && COLUMNS[k].codes.length === 1 && x.mark === '없음' ? ' — 눌러서 별도 파일(docx)로 갈음' : '')}
                      onClick={() => void toggleAlt(r, COLUMNS[k], x)}>
                      <span style={{ display: 'inline-block', minWidth: 34, padding: '1px 4px', borderRadius: 6, background: TONE[x.mark].bg, color: TONE[x.mark].ink, fontWeight: 700, fontSize: 'var(--fs-0)' }}>{TONE[x.mark].t}</span>
                    </td>
                  ))}
                  <td style={{ fontSize: 'var(--fs-0)' }}>
                    {lb?.downloadedVersion && <div style={{ color: 'var(--ink-3)' }}>내려받음 v{lb.downloadedVersion} · {lb.downloadedAt?.slice(5, 10)}</div>}
                    {r.engagementId ? (
                      <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        <input type="checkbox" checked={!!lb?.uploadedOn} disabled={!canWrite || busy === `lb:${r.engagementId}`}
                          onChange={(e) => void toggleUp(r.engagementId!, e.target.checked)} />
                        {lb?.uploadedOn ? <input type="date" value={lb.uploadedOn} disabled={!canWrite} style={{ fontSize: 'var(--fs-0)' }}
                          onChange={(e) => void toggleUp(r.engagementId!, true, e.target.value)} /> : '올림 완료'}
                      </label>
                    ) : <span style={{ color: 'var(--ink-4)' }}>JAYTAX 밖</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', marginTop: 6, lineHeight: 1.7 }}>
            <b style={{ color: 'var(--good)' }}>O</b> = 최신 판에 시트가 있고 조서목록 작성일이 찍혔으며 Audit Lobby 「올림 완료」 ·
            <b style={{ color: '#854D0E' }}> 작성</b> = 작성은 됐으나 업로드 전 · <b style={{ color: '#9A3412' }}>중</b> = 시트는 있으나 작성일 없음 ·
            <b style={{ color: 'var(--bad)' }}> 없음</b> = 시트 없음 · <b style={{ color: '#3730A3' }}>N/A</b> = 3150 통제 의존 안 함 · — = JAYTAX 판 없음.
            칸에 마우스를 올리면 사유가 보입니다. 「내려받음」은 「📤 Audit Lobby 올리기」로 계획(1000·2000) 파일을 받으면 저절로 남습니다.
            <br />임의·PAPER(PEF·SPC) 감사는 Audit Lobby 에 올리지 않아 여기 없습니다 — 회사별 조서에서 단계마다 확정하고, 기말감사 뒤 3차에서 IBCENTER 심리요청에 첨부합니다.
          </div>
        </div>
      )}
    </div>
  );
}
