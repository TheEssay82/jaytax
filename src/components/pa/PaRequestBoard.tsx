// 결산지원 방 ① 요청자료 — 한 줄 = 요청 한 건(설계 §3). 인덕 화면과 회사 화면이 같은 표를 쓴다.
//   회사: 파일 올리기 · 메모 · 「해당 없음」. 파일을 올리면 상태가 「제출」이 된다(서버 트리거).
//   인덕: 엑셀로 목록 올리기 · 「확인」 · 「보완요청」(사유는 대화에) · 닫기 · 내부 메모.
// 「필요한 이유」는 꼭 보인다 — 왜 필요한지 모르면 회신이 늦다. 내부 메모는 회사 화면에 칸이 아예 없다.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { readWorkbook } from '../../lib/xlsxRead';
import { paRequestParse, paRequestMerge, paSummary, paOverdue, type PaParseResult, type PaStatus } from '../../lib/paRequest';
import {
  listPaRequests, importPaRequests, setPaStatus, setPaClosed, savePaMemo, markPaNa, addPaMsg,
  uploadPaFile, deletePaFile, downloadPaFile, readPaPackage, type PaRequest, type PaRoom,
} from '../../lib/paApi';

export const STATUS_COLOR: Record<PaStatus, { bg: string; fg: string }> = {
  요청: { bg: '#F1F5F9', fg: '#475569' },
  제출: { bg: '#DBEAFE', fg: '#1D4ED8' },
  확인: { bg: '#DCFCE7', fg: '#15803D' },
  보완요청: { bg: '#FEF3C7', fg: '#B45309' },
  해당없음: { bg: '#F3F4F6', fg: '#9CA3AF' },
};
const td: React.CSSProperties = { padding: '6px 8px', borderBottom: '1px solid var(--rule)', fontSize: 'var(--fs-1)', verticalAlign: 'top' };
const th: React.CSSProperties = { ...td, background: '#F1F5F9', fontWeight: 700, textAlign: 'left', whiteSpace: 'nowrap' };
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const when = (s: string) => { const d = new Date(s); const p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const mb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

const won = (n: number | null) => (n == null ? '—' : n < 0 ? `(${Math.abs(Math.round(n)).toLocaleString()})` : Math.round(n).toLocaleString());
/** 패키지 파일 한 줄 요약 — 기간 · 차대 일치 · 당기순이익. */
export function PkgBrief({ p }: { p: NonNullable<PaRequest['files'][number]['parsed']> }) {
  if (p.balanced == null) return <span style={{ color: 'var(--ink-3)' }} title={p.unread.join(' · ')}>양식 다름 — 파일만 받음</span>;
  return (
    <span style={{ color: 'var(--ink-2)' }}>
      {p.periodTo ? `~${p.periodTo} · ` : ''}
      <b style={{ color: p.balanced ? '#15803D' : '#DC2626' }}>{p.balanced ? '차대 일치' : '차대 불일치'}</b>
      {' '}· 자산 {won(p.assets)} · 순이익 {won(p.netIncome)}{p.uncached ? ' · ⚠ 계산값 없음' : ''}
    </span>
  );
}

export function Badge({ s }: { s: PaStatus }) {
  const c = STATUS_COLOR[s];
  return <span style={{ background: c.bg, color: c.fg, borderRadius: 10, padding: '1px 8px', fontWeight: 700, whiteSpace: 'nowrap' }}>{s === '해당없음' ? '해당 없음' : s}</span>;
}

export default function PaRequestBoard({ room, staff, reloadSignal = 0 }: { room: PaRoom; staff: boolean; reloadSignal?: number }) {
  const { profileName, readonly } = useAuth();
  const canWrite = staff ? !readonly : room.status === '진행' && !readonly;
  const [rows, setRows] = useState<PaRequest[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PaParseResult | null>(null);
  const xlsRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try { setRows((await listPaRequests(room.key)).filter((r) => r.kind === 'req')); setErr(null); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setRows([]); }
  }, [room.key]);
  useEffect(() => { setRows(null); setOpenId(null); void load(); }, [load, reloadSignal]);

  const run = async (f: () => Promise<void>, done?: string) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await f(); if (done) setMsg(done); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const sum = useMemo(() => paSummary(rows ?? [], today()), [rows]);
  const shown = (rows ?? []).filter((r) => showClosed || !r.closed);
  const closedCount = (rows ?? []).filter((r) => r.closed).length;
  // 회사가 지금 할 일 — 닫히지 않은 「요청」 · 「보완요청」. 보완요청이 먼저(2026-12-26).
  const todo = (rows ?? []).filter((r) => !r.closed && (r.status === '요청' || r.status === '보완요청'))
    .sort((a, b) => Number(b.status === '보완요청') - Number(a.status === '보완요청') || a.no - b.no);

  async function pickExcel(file: File) {
    setErr(null); setMsg(null);
    try {
      const r = paRequestParse(readWorkbook(new Uint8Array(await file.arrayBuffer())));
      if (!r.rows.length) throw new Error('읽은 요청이 한 건도 없습니다.');
      setPreview(r);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  const plan = useMemo(() => (preview && rows ? paRequestMerge(rows.map((r) => ({ id: r.id, no: r.no, closed: r.closed })), preview.rows) : null), [preview, rows]);

  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <b style={{ color: 'var(--navy)' }}>① 요청자료</b>
        {rows && (
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-2)' }}>
            전체 <b>{sum.total}</b>건 · 제출 <b style={{ color: STATUS_COLOR.제출.fg }}>{sum.submitted}</b> · 확인 <b style={{ color: STATUS_COLOR.확인.fg }}>{sum.confirmed}</b>
            {' '}· 보완요청 <b style={{ color: STATUS_COLOR.보완요청.fg }}>{sum.supplement}</b>
            {sum.na > 0 && <> · 해당 없음 {sum.na}</>}
            {' '}· 기한 지남 <b style={{ color: sum.overdue ? '#DC2626' : undefined }}>{sum.overdue}</b>
          </span>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>
          {closedCount > 0 && (
            <label style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>
              <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> 닫힌 건 {closedCount}
            </label>
          )}
          {staff && canWrite && (
            <>
              <button className="btn-sm" disabled={busy} onClick={() => xlsRef.current?.click()}>📥 요청자료 엑셀 올리기</button>
              <input ref={xlsRef} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pickExcel(f); }} />
            </>
          )}
        </span>
      </div>

      {preview && plan && (
        <div style={{ background: '#FFFBEB', border: '1px solid #FCD34D', borderRadius: 6, padding: 10, marginBottom: 10, fontSize: 'var(--fs-1)' }}>
          <div>
            시트 「{preview.sheet}」 {preview.headerRow}행 머리 — 요청 <b>{preview.rows.length}</b>건을 읽었습니다.
            {' '}새로 넣기 <b>{plan.inserts.length}</b> · 문구·기한 고치기 <b>{plan.updates.length}</b>
            {plan.updates.some((u) => u.reopen) && <> (다시 열기 {plan.updates.filter((u) => u.reopen).length})</>}
            {' '}· 엑셀에서 빠져 닫기 <b>{plan.closes.length}</b>
          </div>
          <div style={{ color: 'var(--ink-3)', marginTop: 2 }}>상태 · 파일 · 대화는 그대로 둡니다. 엑셀의 「수령여부」는 읽지 않고, 「비고」는 내부 메모로만 들어갑니다.</div>
          {preview.warnings.map((w) => <div key={w} style={{ color: '#B45309' }}>⚠ {w}</div>)}
          <div style={{ marginTop: 6, display: 'flex', gap: 6 }}>
            <button className="btn-p" disabled={busy} onClick={() => void run(async () => {
              const r = await importPaRequests(room.key, preview.rows);
              setPreview(null);
              setMsg(`반영했습니다 — 새로 ${r.added} · 고침 ${r.updated} · 닫음 ${r.closed}${r.reopened ? ` · 다시 엶 ${r.reopened}` : ''}`);
            })}>반영</button>
            <button className="btn-sm" disabled={busy} onClick={() => setPreview(null)}>취소</button>
          </div>
        </div>
      )}

      {err && <div style={{ color: '#DC2626', fontSize: 'var(--fs-1)', marginBottom: 6 }}>{err}</div>}
      {msg && <div style={{ color: '#15803D', fontSize: 'var(--fs-1)', marginBottom: 6 }}>{msg}</div>}
      {!canWrite && !staff && <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)', marginBottom: 6 }}>이 방은 닫혀 있어 보기만 됩니다.</div>}

      {rows && rows.length > 0 && (staff ? (
        <div style={{ fontSize: 'var(--fs-1)', color: todo.length ? 'var(--ink-3)' : '#B45309', marginBottom: 6 }}>
          회사 화면의 「지금 하실 일」: <b>{todo.length}</b>건{todo.length === 0 && ' — 회사에는 할 일이 없다고 보입니다. 받아야 할 자료가 있으면 요청을 넣어 주세요.'}
        </div>
      ) : (
        <div style={{ marginBottom: 10, padding: '8px 12px', borderRadius: 6, fontSize: 'var(--fs-1)',
          background: todo.length ? '#EFF6FF' : '#F0FDF4', border: `1px solid ${todo.length ? '#BFDBFE' : '#BBF7D0'}` }}>
          {todo.length === 0 ? (
            <>✅ <b>지금 회사가 하실 일은 없습니다.</b> 요청드린 자료는 모두 받았습니다. 새 요청이 생기면 알림 메일로 알려 드립니다.</>
          ) : (
            <>
              <b>📌 지금 회사가 하실 일 {todo.length}건</b> <span style={{ color: 'var(--ink-3)' }}>— 누르면 그 건이 열립니다</span>
              <div style={{ display: 'grid', gap: 2, marginTop: 4 }}>
                {todo.map((r) => (
                  <a key={r.id} href="#" onClick={(e) => { e.preventDefault(); setOpenId(r.id); }} style={{ color: 'inherit' }}>
                    <Badge s={r.status} /> {r.no}. {r.content.length > 60 ? `${r.content.slice(0, 60)}…` : r.content}
                    {r.dueText && <span style={{ color: paOverdue(r, today()) ? '#DC2626' : 'var(--ink-3)' }}> · 기한 {r.dueText}</span>}
                  </a>
                ))}
              </div>
            </>
          )}
        </div>
      ))}

      {rows === null ? <div style={{ color: 'var(--ink-3)' }}>불러오는 중…</div>
        : shown.length === 0 ? <div style={{ color: 'var(--ink-3)', padding: 12 }}>{staff ? '아직 요청자료가 없습니다. 요청자료 엑셀을 올려 주세요.' : '아직 요청자료가 없습니다.'}</div>
          : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={th}>No</th><th style={th}>구분</th><th style={{ ...th, minWidth: 260 }}>요청 내용</th>
                    <th style={{ ...th, minWidth: 200 }}>필요한 이유</th><th style={th}>기한</th><th style={th}>상태</th>
                    <th style={th}>파일</th><th style={th}>대화</th>{staff && <th style={th}>내부 메모</th>}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const open = openId === r.id;
                    const late = paOverdue(r, today());
                    return (
                      <Fragment key={r.id}>
                        <tr onClick={() => setOpenId(open ? null : r.id)}
                          style={{ cursor: 'pointer', background: open ? '#F8FAFC' : undefined, opacity: r.closed ? 0.5 : 1 }}>
                          <td style={{ ...td, fontWeight: 700 }}>{r.no}</td>
                          <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.category}</td>
                          <td style={td}>
                            {r.content}
                            {r.target && <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-0, 11px)' }}>요청 대상: {r.target}</div>}
                          </td>
                          <td style={{ ...td, color: 'var(--ink-2)' }}>{r.reason}</td>
                          <td style={{ ...td, whiteSpace: 'nowrap', color: late ? '#DC2626' : undefined, fontWeight: late ? 700 : undefined }}>{r.dueText}{late && ' (지남)'}</td>
                          <td style={td}>
                            <Badge s={r.status} />{r.closed && <div style={{ color: 'var(--ink-3)' }}>닫힘</div>}
                            {r.files.length > 0 && r.files.every((f) => f.bySide === '인덕') && (
                              <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-0, 11px)', whiteSpace: 'nowrap' }} title="메일 등으로 받은 자료를 인덕이 이 방에 대신 올렸습니다">인덕이 대신 올림</div>
                            )}
                          </td>
                          <td style={{ ...td, textAlign: 'center' }}>{r.files.length || ''}</td>
                          <td style={{ ...td, textAlign: 'center' }}>{r.msgs.length || ''}</td>
                          {staff && <td style={{ ...td, color: 'var(--ink-3)', maxWidth: 200 }}>{r.memo ? `${r.memo.slice(0, 30)}${r.memo.length > 30 ? '…' : ''}` : ''}</td>}
                        </tr>
                        {open && (
                          <tr><td colSpan={staff ? 9 : 8} style={{ ...td, background: '#F8FAFC' }}>
                            <RequestDetail r={r} room={room} staff={staff} ro={readonly} canWrite={canWrite && !r.closed} busy={busy} run={run} profileName={profileName} />
                          </td></tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
    </div>
  );
}

export function RequestDetail({ r, room, staff, ro, canWrite, busy, run, profileName }: {
  r: PaRequest; room: PaRoom; staff: boolean; ro: boolean; canWrite: boolean; busy: boolean; profileName: string;
  run: (f: () => Promise<void>, done?: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [suppl, setSuppl] = useState<string | null>(null);
  const [memo, setMemo] = useState(r.memo);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setMemo(r.memo); }, [r.memo]);

  const upload = (files: FileList) => {
    const list = [...files];
    void run(async () => { for (const f of list) await uploadPaFile(room.key, r.id, f, r.kind === 'pkg' ? await readPaPackage(f) : null); }, `${list.length}개 파일을 올렸습니다.`);
  };
  const canDelete = (f: PaRequest['files'][number]) => (staff ? !ro : canWrite && f.bySide === '회사' && r.status !== '확인');

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 1fr) minmax(260px, 1fr)', gap: 16 }}>
      <div>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>📎 파일</div>
        {r.files.length === 0 && <div style={{ color: 'var(--ink-3)' }}>아직 올린 파일이 없습니다.</div>}
        {r.files.map((f) => (
          <div key={f.id} style={{ display: 'flex', gap: 6, alignItems: 'baseline', padding: '2px 0' }}>
            <a href="#" onClick={(e) => { e.preventDefault(); void run(() => downloadPaFile(f)); }}>{f.name}</a>
            <span style={{ color: 'var(--ink-3)' }}>{mb(f.size)} · {f.byName ?? ''}({f.bySide}) · {when(f.at)}</span>
            {f.parsed && <PkgBrief p={f.parsed} />}
            {canDelete(f) && (
              <button className="btn-sm" style={{ marginLeft: 'auto' }} disabled={busy}
                onClick={() => { if (confirm(`「${f.name}」을 지울까요?`)) void run(() => deletePaFile(f), '파일을 지웠습니다.'); }}>지우기</button>
            )}
          </div>
        ))}
        {canWrite && (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) upload(e.dataTransfer.files); }}
            style={{ marginTop: 8, border: '1px dashed var(--rule)', borderRadius: 6, padding: 10, textAlign: 'center', color: 'var(--ink-3)' }}>
            파일을 여기로 끌어 놓거나{' '}
            <button className="btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}>파일 고르기</button>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { const fl = e.target.files; if (fl?.length) upload(fl); e.target.value = ''; }} />
            <div style={{ fontSize: 'var(--fs-0, 11px)', marginTop: 4 }}>한 파일 50MB 까지 · 여러 개 가능{!staff && ' · 올리면 「제출」이 됩니다'}</div>
          </div>
        )}

        <div style={{ marginTop: 12, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {!staff && canWrite && (r.status === '요청' || r.status === '보완요청') && (
            <button className="btn-sm" disabled={busy} onClick={() => { if (confirm('이 요청은 해당 사항이 없다고 표시할까요?')) void run(() => markPaNa(r.id, true), '「해당 없음」으로 표시했습니다.'); }}>해당 없음</button>
          )}
          {canWrite && r.status === '해당없음' && (
            <button className="btn-sm" disabled={busy} onClick={() => void run(() => markPaNa(r.id, false), '「요청」으로 되돌렸습니다.')}>해당 없음 거두기</button>
          )}
          {staff && canWrite && r.status !== '확인' && (
            <button className="btn-p" disabled={busy} onClick={() => void run(() => setPaStatus(r.id, '확인', profileName), '「확인」(수령 완료)으로 바꿨습니다.')}>✔ 확인(수령 완료)</button>
          )}
          {staff && canWrite && r.status !== '보완요청' && suppl === null && (
            <button className="btn-sm" disabled={busy} onClick={() => setSuppl('')}>보완요청</button>
          )}
          {staff && canWrite && (r.status === '확인' || r.status === '제출') && (
            <button className="btn-sm" disabled={busy} onClick={() => void run(() => setPaStatus(r.id, '요청', profileName), '「요청」으로 되돌렸습니다.')}>요청으로 되돌리기</button>
          )}
          {staff && !ro && (
            <button className="btn-sm" disabled={busy} onClick={() => void run(() => setPaClosed(r.id, !r.closed), r.closed ? '다시 열었습니다.' : '닫았습니다.')}>{r.closed ? '다시 열기' : '건 닫기'}</button>
          )}
        </div>
        {suppl !== null && (
          <div style={{ marginTop: 8 }}>
            <textarea value={suppl} onChange={(e) => setSuppl(e.target.value)} rows={2} placeholder="보완이 필요한 까닭 — 회사에 대화로 보입니다" style={{ width: '100%' }} />
            <button className="btn-p" disabled={busy || !suppl.trim()} onClick={() => void run(async () => { await setPaStatus(r.id, '보완요청', profileName, suppl); setSuppl(null); }, '보완요청을 보냈습니다.')}>보완요청 보내기</button>{' '}
            <button className="btn-sm" onClick={() => setSuppl(null)}>취소</button>
          </div>
        )}
        {r.statusBy && <div style={{ marginTop: 6, color: 'var(--ink-3)', fontSize: 'var(--fs-0, 11px)' }}>상태 바꾼 사람: {r.statusBy}{r.statusAt ? ` · ${when(r.statusAt)}` : ''}</div>}

        {staff && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontWeight: 700 }}>🔒 내부 메모 <span style={{ fontWeight: 400, color: 'var(--ink-3)' }}>— 인덕만 봅니다{r.kind === 'req' ? '(엑셀 「비고」)' : ''}</span></div>
            <textarea value={memo} onChange={(e) => setMemo(e.target.value)} rows={3} style={{ width: '100%' }} disabled={ro} />
            {memo !== r.memo && <button className="btn-sm" disabled={busy} onClick={() => void run(() => savePaMemo(room.key, r.id, memo), '내부 메모를 저장했습니다.')}>메모 저장</button>}
          </div>
        )}
      </div>

      <div>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>💬 대화</div>
        <div style={{ maxHeight: 260, overflowY: 'auto' }}>
          {r.msgs.length === 0 && <div style={{ color: 'var(--ink-3)' }}>아직 대화가 없습니다.</div>}
          {r.msgs.map((m) => (
            <div key={m.id} style={{ margin: '4px 0', padding: '4px 8px', borderRadius: 6, background: m.bySide === '인덕' ? '#EEF2FF' : '#FFFFFF', border: '1px solid var(--rule)' }}>
              <div style={{ fontSize: 'var(--fs-0, 11px)', color: 'var(--ink-3)' }}>{m.bySide === '인덕' ? '인덕' : room.name} · {m.byName ?? ''} · {when(m.at)}</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
            </div>
          ))}
        </div>
        {canWrite && (
          <div style={{ marginTop: 6 }}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={staff ? '회사에 보이는 메모 · 질문' : '질문이나 설명을 남겨 주세요'} style={{ width: '100%' }} />
            <button className="btn-sm" disabled={busy || !text.trim()} onClick={() => void run(async () => { await addPaMsg(r.id, text); setText(''); })}>남기기</button>
          </div>
        )}
      </div>
    </div>
  );
}
