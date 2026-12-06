// Audit Lobby 올리기 — 지금 판을 섹션 묶음 파일로 나눠 내려받는다(사용자 2026-12-01).
// 섹션 하나씩 / 계획단계(1000·2000) 묶음 ZIP / 전체 ZIP. 별도 파일(감사전략계획서 docx·8900 아카이브 체크리스트 등)은
// 이 워크북에 없으니 전기 Audit Lobby 폴더를 보고 따로 챙긴다.
import { useEffect, useState, type ReactNode } from 'react';
import { zipSync } from 'fflate';
import { fileBytes, type GwpBook } from '../../lib/gwpApi';
import { LOBBY_SECTIONS, lobbyPart, lobbyPlan, type LobbyKey, type LobbyPart } from '../../lib/gwpLobby';
import { recordLobbyDownload, listLobby, setLobbyUploaded } from '../../lib/gwpQcApi';
import type { StageNo } from '../../lib/gwpStage';
import { versionedName } from '../../lib/gwpStamp';

function save(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

export default function GwpLobbyCard({ book, company, fy, stage, canWrite, onUploaded, setMsg, setErr, coach, ibcenter = false }: {
  /** 임의·PAPER(PEF·SPC) — Audit Lobby 대신 기말 뒤 IBCENTER 심리요청에 판을 첨부(사용자 2026-12-06). 「첨부 완료」는 같은 기록(3차)에 적는다 */ ibcenter?: boolean;
  /** 말풍선(일반조서 단계 안내) — 올림 완료 칸 바로 위에 둔다 */ coach?: ReactNode;
  book: GwpBook;
  company: string;
  fy: number;
  /** 어느 단계 화면인가 — 「올림 완료」를 이 단계에 적는다 */ stage: StageNo;
  canWrite: boolean;
  /** 올림 완료를 적거나 지웠다 — 위 진행줄을 바로 바꾼다 */ onUploaded: (stage: StageNo, on: string | null) => void;
  setMsg: (s: string) => void;
  setErr: (s: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const plan = lobbyPlan(book.catalog.sheets.map((s) => s.name));
  // 「올림 완료」 — 전에는 Audit Lobby 진행(옛 이름 품질관리실 진행) 탭에만 있어 회사 화면이 계속 「올림 전」으로 남았다(팀원 UI 점검 ③, 2026-12-05).
  const [upOn, setUpOn] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    void listLobby([book.engagementId]).then((rs) => { if (!off) setUpOn(rs.find((r) => r.stage === stage)?.uploadedOn ?? null); }).catch(() => undefined);
    return () => { off = true; };
  }, [book.engagementId, stage]);
  async function markUp(on: string | null) {
    setBusy('up');
    try {
      await setLobbyUploaded(book.engagementId, stage, on);
      setUpOn(on);
      onUploaded(stage, on);
      const what = ibcenter ? 'IBCENTER 심리요청 첨부 완료' : 'Audit Lobby 올림 완료';
      setMsg(on ? `${what}(${on})로 적었습니다 — ${stage < 3 ? '다음 단계로 넘어가도 됩니다.' : '감사가 끝나면 최종본을 표시하세요.'}` : `${what}를 지웠습니다.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '저장하지 못했습니다.'); } finally { setBusy(null); }
  }

  async function run(keys: LobbyKey[], zipName?: string) {
    setBusy(zipName ?? keys[0]);
    try {
      const bytes = await fileBytes(book.storagePath);
      const parts = keys.map((k) => lobbyPart(bytes, k)).filter((p): p is LobbyPart => !!p);
      if (!parts.length) throw new Error('나눌 시트가 없습니다.');
      if (zipName) {
        const folder = `AuditLobby_${fy}`;
        save(zipSync(Object.fromEntries(parts.map((p) => [`${folder}/${p.fileName}`, p.bytes])), { level: 0 }), zipName, 'application/zip');
      } else {
        save(parts[0].bytes, parts[0].fileName, XLSX);
      }
      // 계획조서 진행 대시보드의 「내려받음」 — 1000·2000 = 1차(계획), 3000 = 2차, 8000 = 3차(사용자 2026-12-02).
      const stage = keys.includes('8000') ? 3 : keys.includes('3000') ? 2 : 1;
      void recordLobbyDownload(book.engagementId, stage, book.version).catch(() => undefined);
      const frozen = parts.reduce((n, p) => n + p.frozen, 0);
      setMsg(`v${book.version}에서 ${parts.map((p) => `${p.fileName}(${p.sheets.length}장)`).join(' · ')} 을 내려받았습니다.`
        + (frozen ? ` 다른 섹션(조서표지·조서목록)을 보던 머리 칸 ${frozen}곳은 값으로 굳혔습니다.` : ''));
    } catch (e) {
      setErr(e instanceof Error ? e.message : '내려받지 못했습니다.');
    } finally {
      setBusy(null);
    }
  }

  async function downloadWhole() {
    setBusy('whole');
    try {
      save(await fileBytes(book.storagePath), versionedName(book.fileName, book.version), XLSX);
      setMsg(`v${book.version} 판 전체를 내려받았습니다 — IBCENTER 심리요청에 첨부하세요.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '내려받지 못했습니다.'); } finally { setBusy(null); }
  }

  if (ibcenter) return (
    <div style={{ marginTop: 14, padding: 10, border: '1px solid var(--line)', borderRadius: 8, background: 'var(--surface-2)' }}>
      <div style={{ fontWeight: 700, fontSize: 'var(--fs-2)', marginBottom: 4 }}>
        📎 IBCENTER 심리요청 첨부 <span style={{ fontWeight: 400, color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>— 임의·PAPER 감사는 Audit Lobby 에 올리지 않고, 기말감사 뒤 심리요청에 조서를 첨부합니다</span>
      </div>
      <button className="btn-sm btn-p" disabled={!!busy} onClick={() => void downloadWhole()}>
        {busy === 'whole' ? '받는 중…' : `⬇ 지금 판 v${book.version} 받기(엑셀 하나)`}
      </button>
      {coach && <div style={{ marginTop: 8 }}>{coach}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8, padding: '6px 8px', borderRadius: 6,
        background: upOn ? 'var(--good-bg)' : '#fff', border: `1px solid ${upOn ? 'var(--good)' : 'var(--line)'}`, fontSize: 'var(--fs-1)' }}>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: canWrite ? 'pointer' : 'default', fontWeight: 700, color: upOn ? 'var(--good)' : 'var(--ink-2)' }}>
          <input type="checkbox" checked={!!upOn} disabled={!canWrite || !!busy} onChange={(e) => void markUp(e.target.checked ? today() : null)} />
          {upOn ? '✓ IBCENTER 심리요청 첨부 완료' : 'IBCENTER 심리요청에 첨부했으면 체크하세요'}
        </label>
        {upOn && <input type="date" value={upOn} disabled={!canWrite || !!busy} style={{ fontSize: 'var(--fs-0)', width: 'auto' }}
          onChange={(e) => e.target.value && void markUp(e.target.value)} />}
        <span style={{ color: 'var(--ink-3)' }}>— 체크해야 이 단계가 끝난 것으로 봅니다.</span>
      </div>
    </div>
  );

  return (
    <div style={{ marginTop: 14, padding: 10, border: '1px solid var(--line)', borderRadius: 8, background: 'var(--surface-2)' }}>
      <div style={{ fontWeight: 700, fontSize: 'var(--fs-2)', marginBottom: 4 }}>
        📤 Audit Lobby 올리기 <span style={{ fontWeight: 400, color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>— 지금 판 v{book.version}을 섹션 파일로 나눕니다(작년 AuditLobby 폴더와 같은 이름)</span>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {LOBBY_SECTIONS.map((s) => {
          const n = plan.find((p) => p.key === s.key)?.sheets.length ?? 0;
          return (
            <button key={s.key} className="btn-sm" disabled={!!busy || n === 0} onClick={() => void run([s.key])}
              title={`${s.file}.xlsx — ${plan.find((p) => p.key === s.key)?.sheets.join(', ') || '시트 없음'}`}>
              {busy === s.key ? '만드는 중…' : `⬇ ${s.key} ${s.label} (${n})`}
            </button>
          );
        })}
        <span style={{ width: 1, height: 18, background: 'var(--line)' }} />
        <button className="btn-sm btn-p" disabled={!!busy} onClick={() => void run(['1000', '2000'], `AuditLobby_${fy}_계획단계_${company}.zip`)}>
          {busy === `AuditLobby_${fy}_계획단계_${company}.zip` ? '묶는 중…' : '⬇ 계획단계 묶음(1000·2000) ZIP'}
        </button>
        <button className="btn-sm" disabled={!!busy} onClick={() => void run(LOBBY_SECTIONS.map((s) => s.key), `AuditLobby_${fy}_${company}.zip`)}>
          {busy === `AuditLobby_${fy}_${company}.zip` ? '묶는 중…' : '⬇ 전체 묶음 ZIP'}
        </button>
      </div>
      {coach && <div style={{ marginTop: 8 }}>{coach}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8, padding: '6px 8px', borderRadius: 6,
        background: upOn ? 'var(--good-bg)' : '#fff', border: `1px solid ${upOn ? 'var(--good)' : 'var(--line)'}`, fontSize: 'var(--fs-1)' }}>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: canWrite ? 'pointer' : 'default', fontWeight: 700, color: upOn ? 'var(--good)' : 'var(--ink-2)' }}>
          <input type="checkbox" checked={!!upOn} disabled={!canWrite || !!busy} onChange={(e) => void markUp(e.target.checked ? today() : null)} />
          {upOn ? '✓ Audit Lobby 올림 완료' : 'Audit Lobby 에 올렸으면 체크하세요'}
        </label>
        {upOn && <input type="date" value={upOn} disabled={!canWrite || !!busy} style={{ fontSize: 'var(--fs-0)', width: 'auto' }}
          onChange={(e) => e.target.value && void markUp(e.target.value)} />}
        <span style={{ color: 'var(--ink-3)' }}>— 체크해야 이 단계가 끝난 것으로 보고, 다음에 열 때 다음 단계부터 보입니다(Audit Lobby 진행 표에도 반영).</span>
      </div>
      <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', marginTop: 6, lineHeight: 1.6 }}>
        번호 없는 시트는 바로 앞 조서의 섹션에 듭니다(조서표지·조서목록 → 1000). 다른 섹션을 보던 머리 칸(회사명·결산일·작성자·일자)은 값으로 굳힙니다.
        <br />별도 파일은 이 워크북에 없습니다 — 전기 AuditLobby 폴더를 보고 챙기세요: <b>감사전략계획서 docx</b>(명진 등 소규모) · <b>8400 공시사항점검표</b> · <b>8900 아카이브 체크리스트</b>(기말).
      </div>
    </div>
  );
}
