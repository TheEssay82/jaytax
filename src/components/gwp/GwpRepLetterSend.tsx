// 경영자확인서 → 📮 문서발송 요청(사용자 2026-12-07). 카드에서 받는 분·방법만 고르면
// 확인서 묶음(본문·금융기관 명세·재무제표 PDF 등)을 첨부로 붙여 발송 요청 한 건을 만든다.
// 처리(발송일·등기번호)는 문서발송 메뉴에서 — 여기서는 그 상태를 읽어 보여만 준다.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { listDocClients, defaultPhone, type DocClient } from '../../lib/docClientsApi';
import {
  createSendRequests, uploadSendFile, addAttachmentRecords, listSendRequests, epostTrackingUrl, isCanceled,
  WORK_TYPES, DEADLINES, DOC_REQUESTERS, type SendRequest,
} from '../../lib/docSendApi';
import { pickTitle } from '../../lib/honorific';

export const REP_SEND_KIND = '경영자확인서';
export type SendFile = { name: string; bytes: Uint8Array; type: string };

const small = { fontSize: 'var(--fs-1)', color: 'var(--ink-3)' } as const;
const err = (e: unknown, d: string) => (e instanceof Error ? e.message : d);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const retired = (ct: { contactName: string; position: string; honorific: string; note: string }) =>
  /퇴사|퇴직/.test(`${ct.contactName} ${ct.position} ${ct.honorific} ${ct.note}`);

/** 이 확인서의 발송 요청 이름 — 같은 해 요청을 다시 찾는 열쇠이기도 하다 */
export const repDocName = (fy: number, draft: boolean) => `경영자확인서 FY${String(fy % 100).padStart(2, '0')}${draft ? ' (초안)' : ''}`;

export default function GwpRepLetterSend({ fy, entityId, company, final, canWrite, gather, onSent, setMsg, setErr }: {
  fy: number; entityId: string; company: string;
  /** 완성본이 있는가 — 없으면 초안을 보낸다 */ final: boolean;
  canWrite: boolean;
  /** 보낼 파일 묶음(카드의 📦 묶음 ZIP 과 같은 것) */ gather: () => Promise<SendFile[]>;
  /** 요청을 만든 뒤 — 진행 현황의 경영자확인서 칸을 「발송」으로 */ onSent: () => Promise<void> | void;
  setMsg: (s: string) => void; setErr: (s: string) => void;
}) {
  const { profileName } = useAuth();
  const [open, setOpen] = useState(false);
  const [clients, setClients] = useState<DocClient[] | null>(null);
  const [reqs, setReqs] = useState<SendRequest[]>([]);
  const [contactId, setContactId] = useState('');
  const [workType, setWorkType] = useState<string>('우체국');
  const [deadline, setDeadline] = useState<string>('보통');
  const [copies, setCopies] = useState(1);
  const [requester, setRequester] = useState<string>((DOC_REQUESTERS as readonly string[]).includes(profileName) ? profileName : '');
  const [etc, setEtc] = useState('회사 대표이사 날인 후 회신 요청 — 회신용 봉투 동봉');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [cs, rs] = await Promise.all([listDocClients(), listSendRequests()]);
    const mine = cs.filter((c) => c.entityId === entityId);
    setClients(mine);
    const ids = new Set(mine.map((c) => c.id));
    const key = repDocName(fy, false);
    setReqs(rs.filter((r) => r.clientId && ids.has(r.clientId) && r.sendKind === REP_SEND_KIND && r.docName.startsWith(key)));
  }, [fy, entityId]);
  useEffect(() => { void load().catch((e) => setErr(err(e, '문서발송 요청을 읽지 못했습니다.'))); }, [load, setErr]);
  useEffect(() => { if (!requester && (DOC_REQUESTERS as readonly string[]).includes(profileName)) setRequester(profileName); }, [profileName, requester]);

  // 퇴사한 담당자는 뒤로 — 기본은 주소 있는 현직 담당자
  const contacts = useMemo(() => (clients ?? []).flatMap((c) => c.contacts.map((ct) => ({ c, ct, gone: retired(ct) })))
    .sort((a, b) => Number(a.gone) - Number(b.gone)), [clients]);
  useEffect(() => {
    if (!contactId && contacts.length) setContactId((contacts.find((x) => !x.gone && x.ct.address) ?? contacts.find((x) => !x.gone) ?? contacts[0]).ct.id);
  }, [contacts, contactId]);
  const pick = contacts.find((x) => x.ct.id === contactId) ?? null;
  const live = reqs.filter((r) => !isCanceled(r.status));

  async function send() {
    if (!pick) { setErr('받는 분이 없습니다 — 거래처관리에서 이 회사 담당자를 먼저 등록해 주세요.'); return; }
    if (!requester) { setErr('의뢰인을 골라 주세요.'); return; }
    if (workType !== '회계사책상' && !pick.ct.address.trim()) { setErr(`${pick.ct.contactName} 님 주소가 없습니다 — 거래처관리에서 주소를 넣거나 「회계사책상」으로 보내 주세요.`); return; }
    setBusy(true);
    try {
      const files = await gather();
      const batchId = crypto.randomUUID();
      const metas = [];
      for (const f of files) metas.push(await uploadSendFile(batchId, new File([f.bytes as Uint8Array<ArrayBuffer>], f.name, { type: f.type })));
      await createSendRequests({
        requestDate: today(), requester, workType, sendKind: REP_SEND_KIND, docName: repDocName(fy, !final),
        copies, sealRequired: false, deadline, etcRequest: etc.trim(),
      }, [{
        clientId: pick.c.id, contactId: pick.ct.id, companyName: pick.c.companyName || company,
        recipientName: pick.ct.contactName, recipientTitle: pickTitle(pick.ct.position, pick.ct.honorific),
        address: pick.ct.address, phone: defaultPhone(pick.ct),
      }], batchId);
      await addAttachmentRecords(batchId, metas);
      await onSent();
      await load();
      setMsg(`📮 문서발송 요청을 만들었습니다 — ${pick.ct.contactName} 님 · ${workType} · 첨부 ${files.length}개${final ? '' : ' (초안)'}. 처리는 문서발송 메뉴에서.`);
      setOpen(false);
    } catch (e) { setErr(err(e, '발송 요청을 만들지 못했습니다.')); } finally { setBusy(false); }
  }

  const cell = { padding: '3px 8px', fontSize: 'var(--fs-1)' } as const;
  return (
    <div style={{ marginTop: 10, border: '1px solid var(--line)', borderRadius: 6 }}>
      <button type="button" onClick={() => setOpen((v) => !v)} style={{ width: '100%', textAlign: 'left', background: 'var(--surface-2)', border: 0, padding: '6px 10px', cursor: 'pointer', fontSize: 'var(--fs-2)' }}>
        {open ? '▾' : '▸'} <b>📮 문서발송 요청</b>
        <span style={{ ...small, marginLeft: 8 }}>
          {live.length ? `요청 ${live.length}건 — 최근 ${live[0].status}${live[0].sentDate ? ` ${live[0].sentDate}` : ''}` : '아직 요청 없음 — 회사에 날인받을 확인서를 우편·퀵으로'}
        </span>
      </button>
      {(open || reqs.length > 0) && (
        <div style={{ padding: 8 }}>
          {reqs.length > 0 && (
            <table className="tbl" style={{ marginBottom: open ? 8 : 0 }}>
              <thead><tr style={{ background: 'var(--surface-2)' }}><th>의뢰일</th><th>문서</th><th>받는 분</th><th>방법</th><th>상태</th><th>발송일</th><th>등기번호</th></tr></thead>
              <tbody>
                {reqs.map((r) => (
                  <tr key={r.id} style={{ opacity: isCanceled(r.status) ? 0.5 : 1 }}>
                    <td style={cell}>{r.requestDate}</td>
                    <td style={cell}>{r.docName}</td>
                    <td style={cell}>{r.recipientName} {r.recipientTitle}</td>
                    <td style={cell}>{r.workType}</td>
                    <td style={{ ...cell, fontWeight: 700, color: r.status === '발송완료' || r.status === '재발송완료' ? 'var(--good)' : r.status === '반송' ? 'var(--bad)' : undefined }}>{r.status}{r.statusNote ? <span style={{ ...small, fontWeight: 400 }}> · {r.statusNote}</span> : null}</td>
                    <td style={cell}>{r.sentDate ?? '—'}</td>
                    <td style={cell}>{r.trackingNo ? <a href={epostTrackingUrl(r.trackingNo)} target="_blank" rel="noreferrer">{r.trackingNo}</a> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {open && (
            clients === null ? <div style={small}>거래처 담당자 읽는 중…</div>
              : !contacts.length ? <div style={{ color: 'var(--bad)', fontSize: 'var(--fs-1)' }}>거래처관리에 이 회사 담당자가 없습니다 — 담당자(주소 포함)를 등록하면 여기서 고를 수 있습니다.</div>
                : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', alignItems: 'center', fontSize: 'var(--fs-1)' }}>
                    <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>받는 분
                      <select value={contactId} onChange={(e) => setContactId(e.target.value)} style={{ width: 'auto' }}>
                        {contacts.map(({ ct }) => <option key={ct.id} value={ct.id}>{ct.contactName} {pickTitle(ct.position, ct.honorific)}{ct.address ? '' : ' (주소 없음)'}</option>)}
                      </select>
                    </label>
                    <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>방법
                      <select value={workType} onChange={(e) => setWorkType(e.target.value)} style={{ width: 'auto' }}>{WORK_TYPES.map((w) => <option key={w}>{w}</option>)}</select>
                    </label>
                    <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>기한
                      <select value={deadline} onChange={(e) => setDeadline(e.target.value)} style={{ width: 'auto' }}>{DEADLINES.map((w) => <option key={w}>{w}</option>)}</select>
                    </label>
                    <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>부수
                      <input type="number" min={1} max={10} value={copies} onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))} style={{ width: 50 }} />
                    </label>
                    <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>의뢰인
                      <select value={requester} onChange={(e) => setRequester(e.target.value)} style={{ width: 'auto' }}>
                        <option value="">고르기</option>{DOC_REQUESTERS.map((w) => <option key={w}>{w}</option>)}
                      </select>
                    </label>
                    <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', flexBasis: '100%' }}>기타 요청
                      <input value={etc} onChange={(e) => setEtc(e.target.value)} style={{ flex: 1, fontSize: 'var(--fs-1)' }} />
                    </label>
                    {pick && <span style={{ ...small, flexBasis: '100%' }}>{pick.c.companyName} · {pick.ct.address || '주소 없음'}{defaultPhone(pick.ct) ? ` · ${defaultPhone(pick.ct)}` : ''}</span>}
                    <span style={{ ...small, flexBasis: '100%' }}>
                      첨부: 확인서 {final ? '완성본' : <b style={{ color: 'var(--warn, #b45309)' }}>초안(완성본 전)</b>} · 거래 금융기관 명세 · 올려 둔 재무제표 PDF·특수관계자·수정사항집계표 — 📦 묶음 ZIP 과 같은 파일을 낱개로 붙입니다.
                    </span>
                    <button type="button" className="btn" disabled={busy || !canWrite} onClick={() => void send()} title={canWrite ? '' : '읽기 전용 계정은 요청을 만들 수 없습니다'}>
                      {busy ? '요청 만드는 중…' : `📮 ${final ? '완성본' : '초안'} 발송 요청`}
                    </button>
                  </div>
                )
          )}
        </div>
      )}
    </div>
  );
}
