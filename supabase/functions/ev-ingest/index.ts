// Supabase Edge Function: [인당] 지출결의서 보관함 — 결재완료 지출결의서를 받아 저장한다(설계 docs/지출결의서/설계.md, 1-a).
//
// 부르는 쪽: IBCENTER 화면 안에서 도는 수집 단추(1-b). 브라우저가 ERP 를 읽어 JSON 으로 보낸다.
// 인증: 머리 x-inbang-key(대상자 본인 전용 올리기 열쇠). DB 엔 sha256 해시만 있다.
//       열쇠는 **올리기만** 한다 — 이 함수는 저장 결과 건수 말고 아무 자료도 돌려주지 않는다.
// 동작(action):
//   start  {rangeFrom, rangeTo}                → {runId}
//   doc    {runId, doc: EvDocPayload}          → {status: new|changed|same, docId, needAttach: [erpFileId]}
//   attach {runId, docId, erpFileId, fileName, mime, base64}  → {ok}
//   finish {runId, status, error?}             → {ok}
// 지키는 것:
//   · 신청자 이름이 열쇠 주인과 다르면 거부(다른 사람 계정으로 로그인한 채 누른 경우).
//   · 결재 이력에 처리 일시가 하나도 없으면(결재완료가 아니면) 거부.
//   · 카드번호·계좌번호는 여기서 한 번 더 가린다(브라우저에서 가렸어도).
//   · 첨부는 비공개 버킷 expense-evidence/{member_id}/{wf_no}/{erp_file_id}.{확장자}.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOW_ORIGINS = ['https://induk.ibcenter.kr', 'https://www.jaytax.co.kr', 'https://jaytax.co.kr', 'http://localhost:5173'];
const corsFor = (req: Request) => {
  const o = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ALLOW_ORIGINS.includes(o) ? o : ALLOW_ORIGINS[0],
    'Access-Control-Allow-Headers': 'content-type, x-inbang-key',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
};

const MAX_FILE = 20 * 1024 * 1024;

const maskCard = (s: string) => s.replace(/\d(?:[ -]?\d){12,18}/g, (m) => `****-${m.replace(/\D/g, '').slice(-4)}`);
const maskAcct = (s: string) => s.replace(/\d(?:-?\d){7,}/g, (m) => /^\d{4}-\d{2}-\d{2}$/.test(m) ? m : `****${m.replace(/\D/g, '').slice(-4)}`);
const str = (v: unknown, max = 500) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const ts = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v) ? v : null);
const reNo = /^\d{2}-\d{4}-\d{4}$/;

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const h = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function cleanDoc(d: any) {
  const h = d?.header ?? {};
  const header = {
    title: str(h.title, 300), planDate: date(h.planDate), amount: num(h.amount), memo: str(h.memo, 1000),
    tradeType: str(h.tradeType, 100), card: maskCard(str(h.card, 100)), dept: str(h.dept, 100), writer: str(h.writer, 50),
  };
  const lines = (Array.isArray(d?.lines) ? d.lines : []).slice(0, 500).map((l: any) => ({
    line_no: Math.trunc(num(l.lineNo)), spend_date: date(l.spendDate), vendor: str(l.vendor, 200),
    description: str(l.description, 1000), inv_slip: str(l.invSlip, 50), supply: num(l.supply), vat: num(l.vat),
    adjust: num(l.adjust), total: num(l.total), debit_account: str(l.debitAccount, 100),
    credit_account: str(l.creditAccount, 100), project: str(l.project, 100),
    account_info: maskAcct(maskCard(str(l.accountInfo, 300))),
  }));
  const approval = (Array.isArray(d?.approval) ? d.approval : []).slice(0, 50).map((a: any) => ({
    seq: Math.trunc(num(a.seq)), kind: str(a.kind, 30), name: str(a.name, 50), dept: str(a.dept, 50),
    status: str(a.status, 30), at: ts(a.at),
  }));
  const attachments = (Array.isArray(d?.attachments) ? d.attachments : []).slice(0, 100)
    .map((a: any) => ({ erpFileId: str(a.erpFileId, 20), name: str(a.name, 300) }))
    .filter((a: any) => /^\d+$/.test(a.erpFileId));
  return {
    wfNo: str(d?.wfNo, 20), exjunpyoNo: str(d?.exjunpyoNo, 20), objectDocNo: str(d?.objectDocNo, 40),
    submittedOn: date(d?.submittedOn), header, lines, approval, attachments,
  };
}

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST 만 받습니다' }, 405);

  const key = req.headers.get('x-inbang-key') ?? '';
  if (key.length < 20) return json({ error: '올리기 열쇠가 없습니다' }, 401);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: member } = await db.from('inbang_member').select('id, name, active')
    .eq('upload_key_hash', await sha256Hex(key)).maybeSingle();
  if (!member || !member.active) return json({ error: '올리기 열쇠가 맞지 않습니다. JAYTAX 에서 단추를 다시 받아 주세요.' }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: '내용을 읽지 못했습니다' }, 400); }
  const action = str(body?.action, 10);

  // 실행 기록은 그 사람 것만 다룬다.
  const ownRun = async (runId: unknown) => {
    if (typeof runId !== 'string') return null;
    const { data } = await db.from('ev_collect_run').select('id, n_new, n_changed, n_same, n_attach')
      .eq('id', runId).eq('member_id', member.id).maybeSingle();
    return data;
  };

  if (action === 'start') {
    const { data, error } = await db.from('ev_collect_run').insert({
      member_id: member.id, source: str(body.source, 10) || '단추', range_from: date(body.rangeFrom), range_to: date(body.rangeTo),
    }).select('id').single();
    if (error) return json({ error: '수집을 시작하지 못했습니다' }, 500);
    return json({ runId: data.id, member: member.name });
  }

  if (action === 'finish') {
    const run = await ownRun(body.runId);
    if (!run) return json({ error: '수집 기록이 없습니다' }, 404);
    const st = ['성공', '실패', '중단'].includes(body.status) ? body.status : '성공';
    await db.from('ev_collect_run').update({ status: st, error: str(body.error, 1000) || null, finished_at: new Date().toISOString() }).eq('id', run.id);
    return json({ ok: true });
  }

  if (action === 'doc') {
    const run = await ownRun(body.runId);
    if (!run) return json({ error: '수집 기록이 없습니다' }, 404);
    const d = cleanDoc(body.doc);
    if (!reNo.test(d.wfNo) || !reNo.test(d.exjunpyoNo) || !d.objectDocNo) return json({ error: '결의서 번호가 이상합니다' }, 400);
    if (d.header.writer !== member.name) return json({ error: `신청자(${d.header.writer || '?'})가 단추 주인(${member.name})과 다릅니다. 본인 계정으로 로그인했는지 확인해 주세요.` }, 403);
    const approvedAt = [...d.approval].reverse().find((a: any) => a.at)?.at ?? null;
    if (!approvedAt) return json({ error: '결재완료 문서가 아닙니다' }, 400);
    if (!d.lines.length) return json({ error: '결의서 줄을 읽지 못했습니다' }, 400);

    const hash = await sha256Hex(JSON.stringify({ h: d.header, l: d.lines }));
    const { data: old } = await db.from('ev_doc').select('id, member_id, latest_version').eq('wf_no', d.wfNo).maybeSingle();
    if (old && old.member_id !== member.id) return json({ error: '다른 사람 결의서입니다' }, 403);

    let docId = old?.id as string | undefined;
    let status: 'new' | 'changed' | 'same' = 'new';
    let version = 1;
    if (old) {
      const { data: last } = await db.from('ev_doc_version').select('content_hash')
        .eq('doc_id', old.id).eq('version', old.latest_version).maybeSingle();
      status = last?.content_hash === hash ? 'same' : 'changed';
      version = old.latest_version + (status === 'changed' ? 1 : 0);
    }
    const docRow = {
      member_id: member.id, wf_no: d.wfNo, exjunpyo_no: d.exjunpyoNo, object_doc_no: d.objectDocNo,
      title: d.header.title, amount: d.header.amount, submitted_on: d.submittedOn, approved_at: approvedAt,
      latest_version: version, last_seen_at: new Date().toISOString(),
    };
    if (!old) {
      const { data, error } = await db.from('ev_doc').insert(docRow).select('id').single();
      if (error) return json({ error: '결의서를 저장하지 못했습니다' }, 500);
      docId = data.id;
    }
    if (status !== 'same') {
      const { data: ver, error: ve } = await db.from('ev_doc_version').insert({
        doc_id: docId, version, content_hash: hash, header: d.header, approval_log: d.approval, run_id: run.id,
      }).select('id').single();
      if (ve) {
        if (!old) await db.from('ev_doc').delete().eq('id', docId);
        return json({ error: '버전을 저장하지 못했습니다' }, 500);
      }
      const { error: le } = await db.from('ev_line').insert(d.lines.map((l: any) => ({ ...l, version_id: ver.id })));
      if (le) {
        await db.from('ev_doc_version').delete().eq('id', ver.id);
        if (!old) await db.from('ev_doc').delete().eq('id', docId);
        return json({ error: '결의서 줄을 저장하지 못했습니다' }, 500);
      }
    }
    // 이미 있던 결의서는 새 버전이 다 들어간 뒤에 최신 번호를 옮긴다.
    if (old) await db.from('ev_doc').update(docRow).eq('id', old.id);
    const col = status === 'new' ? 'n_new' : status === 'changed' ? 'n_changed' : 'n_same';
    await db.from('ev_collect_run').update({ [col]: (run as any)[col] + 1 }).eq('id', run.id);

    const { data: have } = await db.from('ev_attachment').select('erp_file_id').eq('doc_id', docId);
    const haveSet = new Set((have ?? []).map((a: any) => a.erp_file_id));
    const needAttach = d.attachments.map((a: any) => a.erpFileId).filter((id: string) => !haveSet.has(id));
    return json({ status, docId, version, needAttach });
  }

  if (action === 'attach') {
    const run = await ownRun(body.runId);
    if (!run) return json({ error: '수집 기록이 없습니다' }, 404);
    const docId = str(body.docId, 40);
    const { data: doc } = await db.from('ev_doc').select('id, wf_no, member_id').eq('id', docId).maybeSingle();
    if (!doc || doc.member_id !== member.id) return json({ error: '결의서가 없습니다' }, 404);
    const erpFileId = str(body.erpFileId, 20);
    if (!/^\d+$/.test(erpFileId)) return json({ error: '첨부 번호가 이상합니다' }, 400);
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(str(body.base64, 30_000_000)), (c) => c.charCodeAt(0)); } catch { return json({ error: '첨부를 읽지 못했습니다' }, 400); }
    if (!bytes.length || bytes.length > MAX_FILE) return json({ error: '첨부 크기가 맞지 않습니다(20MB 까지)' }, 400);
    const fileName = str(body.fileName, 300) || `${erpFileId}`;
    const mime = str(body.mime, 100).split(';')[0].trim() || 'application/octet-stream';
    const ext = (fileName.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] ?? mime.split('/')[1] ?? 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
    const path = `${member.id}/${doc.wf_no}/${erpFileId}.${ext || 'bin'}`;
    const { error: ue } = await db.storage.from('expense-evidence').upload(path, bytes, { contentType: mime, upsert: true });
    if (ue) return json({ error: '첨부를 저장하지 못했습니다' }, 500);
    const { error: ae } = await db.from('ev_attachment').upsert({
      doc_id: doc.id, erp_file_id: erpFileId, file_name: fileName, mime, size: bytes.length,
      sha256: await sha256Hex(bytes), storage_path: path,
    }, { onConflict: 'doc_id,erp_file_id' });
    if (ae) return json({ error: '첨부 기록을 저장하지 못했습니다' }, 500);
    await db.from('ev_collect_run').update({ n_attach: run.n_attach + 1 }).eq('id', run.id);
    return json({ ok: true });
  }

  return json({ error: '알 수 없는 동작입니다' }, 400);
});
