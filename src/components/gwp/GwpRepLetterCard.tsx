// 경영자확인서 묶음 — 일반조서 › 최종본(사용자 2026-12-06 「3번 경영자확인서 묶음」). 외감·임의·PAPER 공통.
//   본문      = 그 회사 작년 확인서(docx)를 틀로 날짜만 한 해 옮김(repLetter.ts) — 회사 고유 문단은 그대로, 확인할 곳을 알려 준다
//   금융기관  = 📨 조회서 메뉴의 조회처로 만든다
//   특수관계자 · 수정사항집계표 · 재무제표(주석) = 올려 둔다(작년 것은 참고로 내려받기)
// 확인서 일자 = 감사보고서일(= 심리완료일, 📊 감사 진행 현황), 감사계약서 날짜는 여기서 적어 같은 줄에 남긴다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { zipSync } from 'fflate';
import DateParts from '../common/DateParts';
import type { AuditKind } from '../../lib/auditKind';
import { reportDateOf, type ProgressRec } from '../../lib/auditProgress';
import { getProgressRec, saveProgress } from '../../lib/auditProgressApi';
import { REP_KINDS, repFileName, extOf, type RepKind, type RollResult } from '../../lib/repLetter';
import { bankItems, buildBankXlsx, buildLetter, listRepFiles, repBytes, uploadRepFile, type RepFile } from '../../lib/repLetterApi';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function save(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const md = (d: string | null) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');

export default function GwpRepLetterCard({ fy, entityId, company, kind, std, closing, canWrite, setMsg, setErr }: {
  fy: number; entityId: string; company: string; kind: AuditKind;
  /** 파일 이름에 넣는 회계기준 — 「일반기업회계기준」 · 「K-IFRS」 */ std: string;
  /** 결산일 YYYY-MM-DD — 비면 12-31 */ closing: string | null;
  canWrite: boolean; setMsg: (s: string) => void; setErr: (s: string) => void;
}) {
  const [files, setFiles] = useState<RepFile[]>([]);
  const [prog, setProg] = useState<{ rec: ProgressRec; saved: boolean } | null>(null);
  const [bankN, setBankN] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [roll, setRoll] = useState<RollResult | null>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const pickFor = useRef<{ kind: RepKind; fy: number } | null>(null);

  const load = useCallback(async () => {
    const [f, p, b] = await Promise.all([listRepFiles(fy, entityId), getProgressRec(fy, entityId, kind), bankItems(fy, entityId)]);
    setFiles(f); setProg(p); setBankN(b.length);
  }, [fy, entityId, kind]);
  useEffect(() => { void load().catch((e) => setErr(e instanceof Error ? e.message : '불러오지 못했습니다.')); }, [load, setErr]);

  const latest = (k: RepKind, y: number) => files.find((f) => f.kind === k && f.fy === y) ?? null;
  const tplLetter = latest('letter', fy - 1);
  const rec = prog?.rec ?? null;
  const letterDate = rec ? reportDateOf(rec) : null;
  const cm = closing ? { m: Number(closing.slice(5, 7)), d: Number(closing.slice(8, 10)) } : undefined;
  const nameOf = (k: RepKind, ext: string) => repFileName(k, company, fy, std, ext);

  async function patch(p: Partial<ProgressRec>) {
    if (!prog) return;
    const next = { ...prog.rec, ...p };
    setProg({ rec: next, saved: true });
    try {
      await saveProgress(fy, entityId, prog.saved ? p : next);   // 처음 저장이면 이어받은 담당까지 함께
    } catch (e) {
      setProg(prog);
      setErr(e instanceof Error ? e.message : '저장하지 못했습니다.');
    }
  }

  function askUpload(k: RepKind, y: number) {
    pickFor.current = { kind: k, fy: y };
    pickRef.current?.click();
  }
  async function onPick(f: File | undefined) {
    const to = pickFor.current;
    if (!f || !to) return;
    if (to.kind === 'letter' && !/\.docx$/i.test(f.name)) { setErr('확인서는 docx 로 올려 주세요(Word 에서 「다른 이름으로 저장 → Word 문서」).'); return; }
    setBusy(`up-${to.kind}`);
    try {
      await uploadRepFile(to.fy, entityId, to.kind, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), type: f.type });
      await load();
      setMsg(`${f.name} 을 FY${to.fy} ${REP_KINDS.find((x) => x.kind === to.kind)?.label} 로 올렸습니다.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '올리지 못했습니다.'); } finally { setBusy(null); }
  }

  /** 묶음에 넣을 한 종류 — 올해 올린 것이 있으면 그것, 없으면 만들 수 있는 것은 만든다 */
  async function piece(k: RepKind): Promise<{ name: string; bytes: Uint8Array; made: boolean } | null> {
    const up = latest(k, fy);
    if (up) return { name: nameOf(k, extOf(up.fileName)), bytes: await repBytes(up), made: false };
    if (k === 'letter') {
      if (!tplLetter) return null;
      const r = await buildLetter(tplLetter, { fy, closing: cm, letterDate, contractDate: rec?.contractDate ?? null });
      setRoll(r);
      return { name: nameOf('letter', 'docx'), bytes: r.bytes, made: true };
    }
    if (k === 'bank') {
      const rows = await bankItems(fy, entityId);
      if (!rows.length) return null;
      return { name: nameOf('bank', 'xlsx'), bytes: await buildBankXlsx(company, rows), made: true };
    }
    return null;
  }

  async function downloadOne(k: RepKind) {
    setBusy(`dl-${k}`);
    try {
      const p = await piece(k);
      if (!p) throw new Error(k === 'letter' ? `틀이 될 작년(FY${fy - 1}) 확인서가 없습니다 — 먼저 올려 주세요.` : k === 'bank' ? '📨 조회서 메뉴에 올해 조회처가 없습니다.' : '올린 파일이 없습니다.');
      save(p.bytes, p.name, k === 'letter' ? DOCX : k === 'bank' ? XLSX : 'application/octet-stream');
      setMsg(`${p.name} 을 ${p.made ? '만들어 ' : ''}내려받았습니다.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '내려받지 못했습니다.'); } finally { setBusy(null); }
  }

  async function downloadAll() {
    setBusy('zip');
    try {
      const got: { name: string; bytes: Uint8Array }[] = [];
      const miss: string[] = [];
      for (const k of REP_KINDS) {
        const p = await piece(k.kind);
        if (p) got.push(p); else miss.push(k.label);
      }
      if (!got.length) throw new Error('묶을 파일이 없습니다.');
      const folder = `경영자확인서_${company.replace(/[\\/:*?"<>|]/g, '')}_FY${String(fy % 100).padStart(2, '0')}`;
      save(zipSync(Object.fromEntries(got.map((g) => [`${folder}/${g.name}`, g.bytes])), { level: 6 }), `${folder}.zip`, 'application/zip');
      setMsg(`묶음 ${got.length}개를 내려받았습니다.${miss.length ? ` 빠진 것: ${miss.join(' · ')}` : ''}`);
    } catch (e) { setErr(e instanceof Error ? e.message : '내려받지 못했습니다.'); } finally { setBusy(null); }
  }

  async function downloadPrev(f: RepFile) {
    try { save(await repBytes(f), f.fileName, 'application/octet-stream'); } catch (e) { setErr(e instanceof Error ? e.message : '내려받지 못했습니다.'); }
  }

  const cell = { padding: '6px 8px', verticalAlign: 'top' as const };
  return (
    <div className="card">
      <div className="chdr">✉️ 경영자확인서 묶음
        <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>본문 · 금융기관 · 특수관계자 · 수정사항집계표 · 재무제표 — 외감·임의·PAPER 공통</span>
      </div>
      <input ref={pickRef} type="file" style={{ display: 'none' }} onChange={(e) => { void onPick(e.target.files?.[0]); e.target.value = ''; }} />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', alignItems: 'center', fontSize: 'var(--fs-2)', marginBottom: 8 }}>
        <span>확인서 일자 <b>{letterDate ?? '—'}</b>
          <span style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}> = 감사보고서일(심리완료일) · 📊 감사 진행 현황{letterDate ? '' : '에 적으면 들어갑니다(비면 「년 월 일」 빈칸)'}</span>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>감사계약서 날짜
          {canWrite && prog
            ? <DateParts value={rec?.contractDate ?? ''} onChange={(v) => { if (v && v !== rec?.contractDate) void patch({ contractDate: v }); }} style={{ fontSize: 'var(--fs-1)' }} />
            : <b>{rec?.contractDate ?? '—'}</b>}
          {canWrite && rec?.contractDate && <button type="button" className="btn-sm" title="날짜 지우기" onClick={() => void patch({ contractDate: null })} style={{ padding: '0 5px', fontSize: 'var(--fs-0)' }}>×</button>}
          {!rec?.contractDate && <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-1)' }}>비면 작년 날짜 그대로</span>}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>발송
          <select value={rec?.repLetter ?? ''} disabled={!canWrite || !prog} onChange={(e) => void patch({ repLetter: (e.target.value || null) as ProgressRec['repLetter'] })}
            style={{ width: 'auto', fontSize: 'var(--fs-1)', color: rec?.repLetter === '수령완료' ? 'var(--good)' : undefined }}>
            <option value="">전</option><option value="발송">발송</option><option value="수령완료">수령완료</option>
          </select>
        </span>
      </div>

      <div className="tbl-wide">
        <table className="tbl">
          <thead>
            <tr style={{ background: 'var(--surface-2)' }}>
              <th style={{ width: 170 }}>별첨</th><th>올해(FY{fy})</th><th style={{ width: 260 }}>작년(FY{fy - 1})</th><th style={{ width: 210 }}></th>
            </tr>
          </thead>
          <tbody>
            {REP_KINDS.map(({ kind: k, label }) => {
              const cur = latest(k, fy);
              const prev = latest(k, fy - 1);
              const auto = k === 'letter' ? (tplLetter ? '작년 확인서로 만듭니다' : null) : k === 'bank' ? (bankN ? `조회서 메뉴 ${bankN}곳으로 만듭니다` : null) : null;
              return (
                <tr key={k}>
                  <td style={cell}><b>{label}</b></td>
                  <td style={cell}>
                    {cur ? <span style={{ color: 'var(--good)' }}>✓ {cur.fileName} <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-0)' }}>· {cur.createdAt.slice(0, 10)} 올림</span></span>
                      : auto ? <span style={{ color: 'var(--ink-2)' }}>{auto}</span>
                        : <span style={{ color: 'var(--warn, var(--ink-3))' }}>{k === 'letter' ? `틀 없음 — 작년(FY${fy - 1}) 확인서 docx 를 올려 주세요` : k === 'bank' ? '조회서 메뉴에 올해 조회처가 없습니다' : '아직 없음'}</span>}
                  </td>
                  <td style={cell}>
                    {prev ? <button type="button" onClick={() => void downloadPrev(prev)} title="작년 것 내려받기(참고)" style={{ fontSize: 'var(--fs-1)', textAlign: 'left', background: 'none', border: 0, padding: 0, color: 'var(--accent, #1b64be)', textDecoration: 'underline', cursor: 'pointer' }}>{prev.fileName}</button>
                      : <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-1)' }}>없음</span>}
                    {canWrite && (k === 'letter' || !prev) && (
                      <button type="button" className="btn-sm" disabled={!!busy} onClick={() => askUpload(k, fy - 1)} style={{ marginLeft: 6 }}>{prev ? '바꾸기' : '작년 것 올리기'}</button>
                    )}
                  </td>
                  <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                    {(cur || auto) && <button type="button" className="btn-sm" disabled={!!busy} onClick={() => void downloadOne(k)}>{busy === `dl-${k}` ? '…' : cur ? '내려받기' : '만들어 받기'}</button>}{' '}
                    {canWrite && <button type="button" className="btn-sm" disabled={!!busy} onClick={() => askUpload(k, fy)} title={k === 'letter' ? '손본 올해 확인서 — 내년의 틀이 됩니다' : undefined}>{busy === `up-${k}` ? '…' : cur ? '다시 올리기' : '올리기'}</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void downloadAll()}>{busy === 'zip' ? '묶는 중…' : '📦 묶음 ZIP 받기'}</button>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>올해 올린 파일이 있으면 그것을, 없으면 만들 수 있는 것(본문·금융기관)은 만들어 넣습니다. 손본 본문은 「올리기」 — 내년의 틀이 됩니다.</span>
      </div>

      {roll && (
        <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 6, background: 'var(--surface-2)', fontSize: 'var(--fs-1)', lineHeight: 1.7 }}>
          <div><b>본문에서 바꾼 것</b> — {roll.changes.map((c) => `${c.what}: ${c.from.replace(/\s+/g, ' ')} → ${c.to}`).join(' · ') || '없음'}</div>
          {roll.checks.length > 0 && (
            <div style={{ color: 'var(--warn, var(--bad))' }}><b>열어서 확인할 곳</b>
              <ul style={{ margin: '2px 0 0 18px', padding: 0 }}>{roll.checks.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </div>
          )}
          <div style={{ color: 'var(--ink-3)' }}>회사 고유 문단(종속기업·회계변경·미반영 수정사항 등)은 작년 문장 그대로입니다. {letterDate ? `확인서 일자 ${md(letterDate)}` : '확인서 일자는 빈칸'}.</div>
        </div>
      )}
    </div>
  );
}
