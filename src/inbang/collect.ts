// [인당] 결의서 보내기 — IBCENTER 화면 안에서 도는 수집 코드(설계 docs/지출결의서/설계.md 4장, 1-b).
//
// 부르는 법: JAYTAX ① 내 결의서에서 받은 책갈피 단추가
//   window.__INBANG = { k: 올리기 열쇠, o: JAYTAX 주소 } 를 넣고 이 파일(/inbang/collect.js)을 불러온다.
// 하는 일: 결재완료 목록(상신일 최근 3개월) → 지출결의서만 → 건마다 출력본·결재이력·첨부를 읽어 ev-ingest 로 올린다.
// 지키는 것:
//   · ERP 는 **주소 읽기(GET)만** 한다. 화면 단추(반려요청·상신취소 등)는 절대 누르지 않는다.
//   · 비밀번호·쿠키를 읽거나 저장하지 않는다. 같은 사이트 주소를 로그인된 채 읽을 뿐이다.
//   · 요청 사이에 쉬어 ERP 에 부담을 주지 않는다.
//   · 신청자가 단추 주인과 다르면(남의 계정으로 로그인) 서버가 거부하고, 여기서 바로 멈춘다.
// 빌드: vite.collect.config.ts → dist/inbang/collect.js (npm run build 에 포함).
import {
  evParseReport, evParseApproval, evParseDoneList, evAttachList, evDecodeFileName, evCollectRange, evListAll,
  type EvDocPayload, type EvListItem,
} from '../lib/evParse';

declare global { interface Window { __INBANG?: { k?: string; o?: string }; __inbangRunning?: boolean } }

const FN = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ev-ingest`;
const ERP_HOST = 'induk.ibcenter.kr';
const GAP_MS = 250;
const MAX_FILE = 20 * 1024 * 1024;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const todayKst = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });

class Stop extends Error {}

// ── 진행 상자 ─────────────────────────────────────────
function panel() {
  const box = document.createElement('div');
  box.id = 'inbang-collect';
  box.setAttribute('style', [
    'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483647', 'width:360px', 'max-height:70vh', 'overflow:auto',
    'background:#fff', 'color:#111', 'border:2px solid #2563EB', 'border-radius:10px', 'box-shadow:0 8px 30px rgba(0,0,0,.25)',
    'font:13px/1.55 "Malgun Gothic","Apple SD Gothic Neo",sans-serif', 'padding:12px 14px',
  ].join(';'));
  box.innerHTML = `<div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
      <b style="font-size:14px">[인당] 결의서 보내기</b>
      <button data-x style="margin-left:auto;border:none;background:none;font-size:16px;cursor:pointer" title="닫기">✕</button>
    </div>
    <div data-status style="font-weight:700"></div>
    <div data-bar style="height:6px;background:#E5E7EB;border-radius:3px;margin:6px 0;overflow:hidden"><div style="height:100%;width:0;background:#2563EB;transition:width .2s"></div></div>
    <div data-log style="font-size:12px;color:#374151;white-space:pre-wrap"></div>
    <div data-done style="margin-top:8px"></div>`;
  document.body.appendChild(box);
  const q = (s: string) => box.querySelector(s) as HTMLElement;
  let closed = false;
  q('[data-x]').addEventListener('click', () => { closed = true; box.remove(); });
  return {
    get closed() { return closed; },
    status: (t: string) => { q('[data-status]').textContent = t; },
    progress: (i: number, n: number) => { (q('[data-bar]').firstElementChild as HTMLElement).style.width = `${n ? Math.round((i / n) * 100) : 0}%`; },
    log: (t: string) => { const l = q('[data-log]'); l.textContent = `${l.textContent}${t}\n`; l.scrollTop = l.scrollHeight; },
    done: (html: string) => { q('[data-done]').innerHTML = html; },
  };
}

// ── ERP 읽기 ─────────────────────────────────────────
async function erpText(path: string): Promise<string> {
  await sleep(GAP_MS);
  const r = await fetch(path, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(`ERP 응답 ${r.status}`);
  const t = await r.text();
  if (/loginaction\.jsp/i.test(t)) throw new Stop('ERP 로그인이 풀렸습니다. 다시 로그인한 뒤 단추를 눌러 주세요.');
  return t;
}
const dom = (h: string) => new DOMParser().parseFromString(h, 'text/html');

async function listDone(from: string, to: string): Promise<EvListItem[]> {
  const h = await erpText(`/apps/workflow/wfdoc4ownerlist.jsp?pageaction=done&FromDate=${from}&TODate=${to}`);
  return evParseDoneList(dom(h), h);
}

async function readDoc(it: EvListItem): Promise<EvDocPayload> {
  const rep = evParseReport(dom(await erpText(`/apps/fi/expenditure/print4wf/exreport4wf_dispatch.jsp?exjunpyoNo=${encodeURIComponent(it.exjunpyoNo)}&ObjectDocNo=${encodeURIComponent(it.objectDocNo)}&scope=wfprint&printmode=wfprint`)));
  const approval = evParseApproval(dom(await erpText(`/api/workflow/popup_wfdocview_print_wci_bond.jsp?WFDocNo=${encodeURIComponent(it.wfNo)}`)));
  const attachments = evAttachList(await erpText(`/apps/common/popup_view_all_junpyodocument.jsp?ObjectDocNo=${encodeURIComponent(it.objectDocNo)}&DocType=EXJUNPYO`));
  return { wfNo: it.wfNo, exjunpyoNo: it.exjunpyoNo, objectDocNo: it.objectDocNo, submittedOn: it.submittedOn, ...rep, approval, attachments };
}

function b64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

// ── JAYTAX 올리기 ────────────────────────────────────
function makeCall(key: string) {
  return async (body: Record<string, unknown>) => {
    const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', 'x-inbang-key': key }, body: JSON.stringify(body) });
    let j: Record<string, unknown> = {};
    try { j = await r.json(); } catch { /* 빈 응답 */ }
    if (r.status === 401 || r.status === 403) throw new Stop(String(j.error ?? '권한이 없습니다'));
    if (!r.ok) throw new Error(String(j.error ?? `JAYTAX 응답 ${r.status}`));
    return j;
  };
}

async function run() {
  const cfg = window.__INBANG ?? {};
  if (location.hostname !== ERP_HOST) { alert('IBCENTER(induk.ibcenter.kr)에 로그인한 화면에서 눌러 주세요.'); return; }
  if (!cfg.k) { alert('단추에 올리기 열쇠가 없습니다. JAYTAX 「① 내 결의서」에서 단추를 다시 받아 주세요.'); return; }
  if (window.__inbangRunning) return;
  window.__inbangRunning = true;
  document.getElementById('inbang-collect')?.remove();

  const ui = panel();
  const call = makeCall(cfg.k);
  const jaytax = cfg.o && /^https:\/\//.test(cfg.o) ? cfg.o : 'https://www.jaytax.co.kr';
  const { from, to } = evCollectRange(todayKst());
  const n = { new: 0, changed: 0, same: 0, attach: 0, fail: 0 };
  const failed: string[] = [];
  let runId: string | null = null;

  try {
    ui.status('JAYTAX 확인 중…');
    const st = await call({ action: 'start', rangeFrom: from, rangeTo: to, source: '단추' });
    runId = String(st.runId);
    ui.log(`단추 주인: ${String(st.member)}`);

    ui.status(`결재완료 목록 읽는 중 (상신일 ${from} ~ ${to})`);
    const { items, full } = await evListAll(from, to, listDone);
    const docs = items.filter((x) => x.docType === 'EXJUNPYO' && x.exjunpyoNo);
    ui.log(`결재완료 ${items.length}건 중 지출결의서 ${docs.length}건`);
    if (full.length) ui.log(`⚠ 하루 25건이 넘는 날이 있어 일부를 못 읽었을 수 있습니다: ${full.join(', ')}`);

    for (let i = 0; i < docs.length; i++) {
      if (ui.closed) throw new Stop('닫기를 눌러 멈췄습니다');
      const it = docs[i];
      ui.status(`${i + 1} / ${docs.length} · ${it.wfNo}`);
      ui.progress(i, docs.length);
      try {
        const doc = await readDoc(it);
        const res = await call({ action: 'doc', runId, doc });
        const status = String(res.status);
        if (status === 'new') n.new++; else if (status === 'changed') n.changed++; else n.same++;
        if (status !== 'same') ui.log(`${status === 'new' ? '새로' : `바뀜(${String(res.version)}판)`} ${it.wfNo} ${doc.header.title}`);
        for (const id of (res.needAttach as string[]) ?? []) {
          await sleep(GAP_MS);
          const r = await fetch(`/base/common/download.jsp?FOR=JunpyoDocument&id=${encodeURIComponent(id)}&nthNo=&docNo=`, { credentials: 'same-origin' });
          if (!r.ok) { ui.log(`  첨부 ${id} 받기 실패(${r.status})`); continue; }
          const buf = await r.arrayBuffer();
          const name = evDecodeFileName(r.headers.get('content-disposition')) || doc.attachments.find((a) => a.erpFileId === id)?.name || id;
          if (buf.byteLength > MAX_FILE) { ui.log(`  첨부 「${name}」 20MB 넘어 건너뜀`); continue; }
          await call({ action: 'attach', runId, docId: res.docId, erpFileId: id, fileName: name, mime: r.headers.get('content-type') ?? '', base64: b64(buf) });
          n.attach++;
        }
      } catch (e) {
        if (e instanceof Stop) throw e;
        n.fail++; failed.push(it.wfNo);
        ui.log(`✖ ${it.wfNo} — ${(e as Error).message}`);
      }
    }
    ui.progress(1, 1);
    await call({ action: 'finish', runId, status: n.fail ? '실패' : '성공', error: failed.length ? `읽기 실패: ${failed.join(', ')}` : '' });
    ui.status(n.fail ? `끝 — ${n.fail}건은 읽지 못했습니다` : '끝 — 모두 보냈습니다');
    ui.done(`<div>새로 <b>${n.new}</b> · 바뀜 <b>${n.changed}</b> · 그대로 ${n.same} · 첨부 ${n.attach}${n.fail ? ` · <span style="color:#B91C1C">실패 ${n.fail}</span>` : ''}</div>
      <a href="${jaytax}/?tab=ev-archive" target="_blank" rel="noopener" style="display:inline-block;margin-top:6px;color:#2563EB;font-weight:700">JAYTAX 에서 보기 →</a>`);
  } catch (e) {
    const msg = (e as Error).message;
    ui.status(e instanceof Stop ? '멈췄습니다' : '오류로 멈췄습니다');
    ui.log(`✖ ${msg}`);
    if (runId) { try { await call({ action: 'finish', runId, status: e instanceof Stop ? '중단' : '실패', error: msg }); } catch { /* 기록 실패는 무시 */ } }
  } finally {
    window.__inbangRunning = false;
  }
}

void run();
