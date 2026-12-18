// 기장팀 건별 발행요청 — 월 마감(전월 복사 → 확인 → 등록)과 **따로** 한 건씩 바로 끊는 자리.
//
// 왜 따로 두나(2026-12-18): 시파사 법인세 조정 400만원 한 건을 끊으려고 12월 전체를 미리 전개해야 했다.
// 그러면 아직 정리 안 된 기장료 60건이 청구예정으로 깔리고, 그 한 건은 다음 달로 또 복사됐다.
// 여기서는 청구예정·달 열기·확인요청 알림을 거치지 않고 발행요청으로 바로 등록한다.
// 나중에 그 달을 전개해도 이미 요청된 계약이라 다시 들어오지 않는다.
import { useEffect, useMemo, useState } from 'react';
import { useEscape } from '../../lib/useEscape';
import { todayYmd } from '../../lib/format';
import DateParts from '../common/DateParts';
import { listInvoiceCandidates, createInvoiceRequests, type InvoiceCandidate } from '../../lib/invoiceRequestApi';
import type { BizEntityFull } from '../../lib/bizRegistryApi';
import { TaxEmailPicker, emptyEmailChoice, type EmailChoice } from './TaxEmailPicker';
import { savePlaceTaxEmails, recordEmailUse, joinEmails, splitEmails } from '../../lib/taxEmailApi';

const won = (n: number) => n.toLocaleString('ko-KR');

export function AdhocInvoiceModal({ entities, onClose, onSaved }: {
  entities: BizEntityFull[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  useEscape(onClose);
  const [issueDate, setIssueDate] = useState(todayYmd());
  const ym = issueDate.slice(0, 7);
  const [cands, setCands] = useState<InvoiceCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  /** 이번 건만 다른 금액 — 비워 두면 계약 금액. 계약은 바꾸지 않는다. */
  const [amt, setAmt] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<Record<string, string>>({});
  /**
   * 건마다 수신 이메일 — 폐업·담당 교체로 평소 주소로 못 보내는 일이 건별에서 흔하다(시파사, 2026-12-18).
   * 처음엔 거래처 담당자에서 끌어온 주소로 채우고, 감사팀 메뉴와 같은 고르기 창으로 바꾼다.
   */
  const [emails, setEmails] = useState<Record<string, EmailChoice>>({});
  const [needsDoc, setNeedsDoc] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(ym)) return;
    let live = true;
    setLoading(true); setErr(null);
    listInvoiceCandidates(ym, entities, 'taxteam', { includeOneOff: true })
      // 매달 나가는 기장료는 월 청구예정에서 다룬다 — 여기는 그 밖의 건만.
      .then((c) => {
        if (!live) return;
        const list = c.filter((x) => x.billingCycle !== '월');
        setCands(list); setSel(new Set());
        // 거래처정보에 함부로 남기지 않는다 — 폐업처럼 이번만 다른 주소일 수 있어 기본은 「반영 안 함」.
        setEmails(Object.fromEntries(list.map((x) => [x.key,
          { ...emptyEmailChoice, saveToPlace: false, emails: splitEmails(x.docEmail) }])));
      })
      .catch((e) => { if (live) setErr(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [ym, entities]);

  const shown = useMemo(() => {
    const t = q.trim();
    return t ? cands.filter((c) => `${c.companyName} ${c.placeName} ${c.contractCode} ${c.staff}`.includes(t)) : cands;
  }, [cands, q]);

  const amountOf = (c: InvoiceCandidate) => {
    const raw = amt[c.key];
    if (raw == null || raw.trim() === '') return c.supplyAmount;
    return Number(raw.replace(/[^\d]/g, '')) || 0;
  };
  const picked = cands.filter((c) => sel.has(c.key));
  const total = picked.reduce((s, c) => s + amountOf(c), 0);

  async function save() {
    if (!picked.length) return;
    const zero = picked.filter((c) => amountOf(c) <= 0);
    if (zero.length) { alert(`공급가액이 0원인 건이 있습니다: ${zero.map((c) => c.companyName).join(', ')}`); return; }
    const noMail = picked.filter((c) => !(emails[c.key]?.emails.length));
    if (noMail.length) { alert(`수신 이메일이 비어 있는 건이 있습니다: ${noMail.map((c) => c.companyName).join(', ')}`); return; }
    if (!confirm(`${picked.length}건을 건별 발행요청으로 등록합니다.

· 발행일 ${issueDate} (${ym} 발행요청)
· 공급가액 합계 ${won(total)}원 (VAT 별도)
${picked.map((c) => `· ${c.companyName} → ${joinEmails(emails[c.key].emails)}`).join('\n')}

청구예정·확인요청을 거치지 않습니다. 진행할까요?`)) return;
    setBusy(true);
    try {
      const rows = picked.map((c) => ({
        ...c, supplyAmount: amountOf(c), summary: summary[c.key]?.trim() || c.summary,
        docEmail: joinEmails(emails[c.key].emails), needsInvoiceDoc: !!needsDoc[c.key],
      }));
      const n = await createInvoiceRequests(ym, rows, { team: 'taxteam', issueDate });
      // 이번에 쓴 주소를 이력에 남기고(다음에 후보로 뜬다), 고른 경우에만 거래처정보에 반영한다.
      for (const c of picked) {
        const ch = emails[c.key];
        await recordEmailUse(c.companyName, ch.emails, c.entityId, c.placeId, issueDate);
        if (ch.saveToPlace && c.placeId) await savePlaceTaxEmails(c.placeId, ch.emails, ch.mode);
      }
      onSaved(`✓ 건별 발행요청 ${n}건 등록 (${ym})`);
    } catch (e) { alert('등록 실패: ' + (e instanceof Error ? e.message : e)); }
    finally { setBusy(false); }
  }

  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 60,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
    }}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 1000, width: '100%' }}>
        <div className="chdr" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          🧾 건별 발행요청
          <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>
            월 마감과 따로 바로 끊는 건 — 세무조정·분기·반기·건 계약, 청구월을 놓친 미청구
          </span>
          <button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={onClose}>닫기</button>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8, fontSize: 'var(--fs-2)' }}>
          <span>발행일</span>
          <DateParts value={issueDate} onChange={(v) => setIssueDate(v)} style={{ fontSize: 'var(--fs-2)' }} />
          <span style={{ color: 'var(--ink-3)' }}>→ {ym} 발행요청으로 들어갑니다</span>
          <input placeholder="🔍 거래처·계약코드·담당" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginLeft: 'auto' }} />
        </div>

        {err && <div className="alert-w">{err}</div>}
        {loading ? (
          <div style={{ padding: 20, color: 'var(--ink-3)' }}>불러오는 중…</div>
        ) : shown.length === 0 ? (
          <div className="alert-i" style={{ fontSize: 'var(--fs-2)' }}>
            {ym} 에 건별로 끊을 계약이 없습니다. 매출계약이 등록돼 있는지(금액·기간·청구주기) 확인해 주세요.
            이미 발행요청한 계약은 여기 나오지 않습니다.
          </div>
        ) : (
          <div style={{ maxHeight: '55vh', overflow: 'auto' }}>
            <table className="tbl" style={{ fontSize: 'var(--fs-1)' }}>
              <thead>
                <tr>
                  <th style={{ width: 28 }}>
                    <input type="checkbox"
                      checked={shown.length > 0 && shown.every((c) => sel.has(c.key))}
                      onChange={(e) => setSel(e.target.checked ? new Set(shown.map((c) => c.key)) : new Set())} />
                  </th>
                  <th>거래처</th><th>사업장</th><th>계약코드</th><th>주기</th><th>매출계정</th><th>담당직원</th>
                  <th className="r">계약 금액</th><th className="r" style={{ width: 110 }}>이번 공급가액</th><th style={{ width: 160 }}>적요</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.key}>
                    <td>
                      <input type="checkbox" checked={sel.has(c.key)}
                        onChange={() => setSel((p) => { const n = new Set(p); if (n.has(c.key)) n.delete(c.key); else n.add(c.key); return n; })} />
                    </td>
                    <td style={{ fontWeight: 700, color: 'var(--navy)' }}>
                      {c.companyName}
                      {c.overdueFrom && (
                        <span title={`원래 청구월 ${c.overdueFrom} — 아직 한 번도 청구되지 않았습니다`} style={{
                          marginLeft: 4, fontSize: 'var(--fs-0)', fontWeight: 700, padding: '0 4px', borderRadius: 3,
                          color: '#991B1B', background: '#FEE2E2', border: '1px solid #FCA5A5', whiteSpace: 'nowrap',
                        }}>미청구 {c.overdueFrom.slice(5)}월</span>
                      )}
                      {!c.confirmed && <span style={{ marginLeft: 4, fontSize: 'var(--fs-0)', color: '#92400E' }}>(미확정)</span>}
                    </td>
                    <td>{c.placeName}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: 'var(--fs-0)' }}>{c.contractCode}</td>
                    <td>{c.billingCycle}</td>
                    <td style={{ color: 'var(--ink-2)' }}>{c.erpAccount}</td>
                    <td>{c.staff}</td>
                    <td className="r">{won(c.supplyAmount)}</td>
                    <td className="r">
                      <input value={amt[c.key] ?? ''} placeholder={won(c.supplyAmount)} inputMode="numeric"
                        onChange={(e) => setAmt((p) => ({ ...p, [c.key]: e.target.value }))}
                        style={{ width: 100, textAlign: 'right' }} />
                    </td>
                    <td>
                      <input value={summary[c.key] ?? ''} placeholder="세금계산서 적요(선택)"
                        onChange={(e) => setSummary((p) => ({ ...p, [c.key]: e.target.value }))}
                        style={{ width: 150 }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {picked.length > 0 && (
          <div style={{ marginTop: 10, maxHeight: '35vh', overflow: 'auto' }}>
            <b style={{ fontSize: 'var(--fs-2)', color: 'var(--navy)' }}>📧 세금계산서 수신 — 고른 건마다 확인하세요</b>
            {picked.map((c) => (
              <div key={c.key} style={{ border: '1px solid var(--rule)', borderRadius: 6, padding: '6px 8px', marginTop: 6 }}>
                <div style={{ fontSize: 'var(--fs-2)', fontWeight: 700, color: 'var(--navy)', marginBottom: 4 }}>
                  {c.companyName}{c.placeName && ` · ${c.placeName}`}
                  <span style={{ fontWeight: 400, color: 'var(--ink-3)', marginLeft: 6 }}>
                    평소 주소: {c.docEmail || '없음'}
                  </span>
                </div>
                <TaxEmailPicker entityId={c.entityId || null} placeId={c.placeId} clientName={c.companyName}
                  value={emails[c.key] ?? { ...emptyEmailChoice, saveToPlace: false }}
                  onChange={(v) => setEmails((p) => ({ ...p, [c.key]: v }))} />
                <label style={{ fontSize: 'var(--fs-1)', display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer', marginTop: 4 }}>
                  <input type="checkbox" checked={!!needsDoc[c.key]}
                    onChange={(e) => setNeedsDoc((p) => ({ ...p, [c.key]: e.target.checked }))} />
                  <b>청구서(서면)도 보내야 함</b> — 목록에 표시되어 빠뜨리지 않습니다.
                </label>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, fontSize: 'var(--fs-2)' }}>
          <span>선택 <b>{picked.length}</b>건 · 공급가액 <b>{won(total)}</b>원</span>
          <span style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>
            이번 공급가액은 이 세금계산서에만 쓰입니다 — 매출계약 금액은 바뀌지 않습니다.
          </span>
          <button className="btn-p" style={{ marginLeft: 'auto' }} disabled={busy || !picked.length} onClick={() => void save()}>
            {busy ? '처리 중…' : '발행요청 등록'}
          </button>
        </div>
      </div>
    </div>
  );
}
