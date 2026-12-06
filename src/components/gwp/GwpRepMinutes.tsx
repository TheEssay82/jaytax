// 경영자확인서 별첨5 「주주총회 및 이사회 의사록 목록」 — 카드에서 적거나 엑셀에서 붙여 넣는다(사용자 2026-12-07).
// 앱 어디에도 의사록 자료가 없어 회사에서 받은 목록을 그대로 옮기는 칸. 해마다 새로(내년으로 넘기지 않는다).
// 글자 칸은 칠 때 화면만, 떠날 때 저장(v3.107.1 초점 문제 교훈).
import { useEffect, useState } from 'react';
import { parseMinutes, normDate, type Minute, type MeetingKind } from '../../lib/repCollateral';

const small = { fontSize: 'var(--fs-1)', color: 'var(--ink-3)' } as const;
const EMPTY: Minute = { kind: '이사회', date: '', title: '', summary: '', pass: '가결' };

export default function GwpRepMinutes({ rows, ro, onSave, fyStart, letterDate }: {
  rows: Minute[]; ro: boolean; onSave: (rows: Minute[]) => void;
  /** 사업연도 개시일 · 서면진술 일자 — 이 사이 회의를 다 적는다(양식 주석) */ fyStart: string; letterDate: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Minute[]>(rows);
  const [paste, setPaste] = useState('');
  useEffect(() => { setDraft(rows); }, [rows]);
  const set = (i: number, p: Partial<Minute>) => setDraft((d) => d.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const commit = (d: Minute[] = draft) => { if (JSON.stringify(d) !== JSON.stringify(rows)) onSave(d); };
  const isOut = (r: Minute) => !!r.date && (r.date < fyStart || (!!letterDate && r.date > letterDate));
  const out = rows.filter(isOut);
  const nG = rows.filter((r) => r.kind === '주주총회').length;
  const cell = { padding: '2px 4px' } as const;
  const inp = (i: number, k: 'title' | 'summary' | 'pass', w: number | string) => (
    <input value={draft[i][k]} readOnly={ro} onChange={(e) => set(i, { [k]: e.target.value })} onBlur={() => commit()} style={{ width: w, fontSize: 'var(--fs-1)' }} />
  );

  return (
    <div style={{ border: '1px solid var(--line)', borderRadius: 6, marginBottom: 8 }}>
      <button type="button" onClick={() => setOpen((v) => !v)} style={{ width: '100%', textAlign: 'left', background: 'var(--surface-2)', border: 0, padding: '6px 10px', cursor: 'pointer', fontSize: 'var(--fs-2)' }}>
        {open ? '▾' : '▸'} <b>별첨5 의사록 목록</b>
        <span style={{ ...small, marginLeft: 8 }}>{rows.length ? `주주총회 ${nG}건 · 이사회 ${rows.length - nG}건${out.length ? ` · 기간 밖 ${out.length}건` : ''}` : `비어 있음 — ${fyStart} ~ 서면진술 일자 회의를 적거나 엑셀에서 붙여 넣습니다`}</span>
      </button>
      {open && (
        <div style={{ padding: 8 }}>
          <div style={{ ...small, marginBottom: 4 }}>사업연도 개시일({fyStart})부터 서면진술 일자({letterDate ?? '감사보고서일'})까지 열린 주주총회·이사회를 모두 적습니다. 한 회의에 안건이 여럿이면 줄을 나눕니다(일자는 같게).</div>
          {draft.length > 0 && (
            <table className="tbl" style={{ marginBottom: 6 }}>
              <thead><tr style={{ background: 'var(--surface-2)' }}><th>구분</th><th>일자</th><th>안건 제목</th><th>내용 요약</th><th>통과 여부</th><th></th></tr></thead>
              <tbody>
                {draft.map((r, i) => (
                  <tr key={i} style={{ background: isOut(r) ? 'var(--warn-bg, #fff7ed)' : undefined }}>
                    <td style={cell}>
                      <select value={r.kind} disabled={ro} onChange={(e) => { const d = draft.map((x, j) => (j === i ? { ...x, kind: e.target.value as MeetingKind } : x)); setDraft(d); commit(d); }} style={{ width: 'auto', fontSize: 'var(--fs-1)' }}>
                        <option>주주총회</option><option>이사회</option>
                      </select>
                    </td>
                    <td style={cell}><input type="date" value={r.date} readOnly={ro} onChange={(e) => set(i, { date: e.target.value })} onBlur={() => commit()} style={{ fontSize: 'var(--fs-1)' }} /></td>
                    <td style={cell}>{inp(i, 'title', 220)}</td>
                    <td style={cell}>{inp(i, 'summary', 260)}</td>
                    <td style={cell}>{inp(i, 'pass', 60)}</td>
                    <td style={cell}>{!ro && <button type="button" className="btn-sm" onClick={() => { const d = draft.filter((_, j) => j !== i); setDraft(d); commit(d); }} style={{ padding: '0 6px' }}>×</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!ro && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'flex-start' }}>
              <button type="button" className="btn-sm" onClick={() => { const last = draft[draft.length - 1]; const d = [...draft, { ...EMPTY, kind: last?.kind ?? '이사회', date: last?.date ?? '' }]; setDraft(d); commit(d); }}>+ 줄</button>
              <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={2} placeholder="엑셀에서 복사해 붙여 넣기 — 구분 · 일자 · 안건 제목 · 내용 요약 · 통과 여부 순(빈 구분·일자는 윗줄 것)"
                style={{ flex: 1, minWidth: 280, fontSize: 'var(--fs-1)' }} />
              <button type="button" className="btn-sm" disabled={!paste.trim()} onClick={() => { const add = parseMinutes(paste); if (!add.length) return; const d = [...draft, ...add]; setDraft(d); commit(d); setPaste(''); }}>붙여 넣은 것 더하기</button>
              {draft.length > 0 && <button type="button" className="btn-sm" onClick={() => { if (window.confirm('의사록 목록을 모두 지울까요?')) { setDraft([]); commit([]); } }}>모두 지우기</button>}
            </div>
          )}
          {out.length > 0 && <div style={{ ...small, color: 'var(--warn, #b45309)', marginTop: 4 }}>기간 밖 일자 {out.map((r) => normDate(r.date)).join(', ')} — 확인해 주세요(그래도 표에는 넣습니다).</div>}
        </div>
      )}
    </div>
  );
}
