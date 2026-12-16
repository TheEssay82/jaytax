/**
 * 확정계약 4자 대사 — ERP(IBCENTER 확정계약) · JAYTAX 매출계약 · 청구관리_FY · 업무정산서 [소득예측]
 *
 *   node scripts/erp/contracts_recon.mjs --month 2026-12            대사표를 만들고 「확인할 것」을 찍는다
 *   node scripts/erp/contracts_recon.mjs --month 2026-12 --report   + JAYTAX 🔔 알림(대표님)
 *
 * 원천
 *  · ERP   = fetch.mjs(audit 프로필)가 받은 <2본부5팀>/확정계약/{YYYYMM}_{기수}기_{audit|otheraudit|tax|consulting}.xls
 *            그 달 파일이 없으면 가장 최근 것을 쓴다(파일 이름을 찍어 준다).
 *  · JAYTAX = biz_sales_contract(감사팀, 그 정산연도 + 정산연도 없는 일회성 중 기간이 겹치는 것)
 *  · 엑셀   = 1_공유폴더/거래처관리등_FY{yy}.xlsx [청구관리_FY{yy}] · 4.영업관리/5600.경비관리/업무정산서_총괄_V… [소득예측]
 *            (엑셀은 저장된 계산값을 읽는다 — 읽기만, 고치지 않는다)
 *
 * 규칙(사용자 결정)
 *  · 계약금액·존재 여부는 ERP 가 정본이다. 엑셀에만 있는 계약은 JAYTAX 에 등록하지 않는다(추진 중일 수 있다).
 *  · ERP 는 담당이사 조현규 건만(다른 회계사 건이 섞여 있다). 세무조정 목록엔 담당 칸이 없어 JAYTAX 거래처인 것만.
 *  · 해지된 ERP 계약은 따로 적는다.
 *  · 이름 바꿔 읽기·묶음·알고 있는 차이는 <확정계약>/contracts_recon.notes.json 에서 고친다(코드 말고 그 파일을).
 *
 *   node scripts/erp/contracts_recon.mjs --month 2026-12 --submit   + JAYTAX 미등록 ERP 계약을 쏭비서 결재함에 올린다
 *
 * 이 스크립트는 **아무것도 직접 고치지 않는다.** 대사표(엑셀)와 「확인할 것」 목록을 만들고,
 * --submit 이면 「JAYTAX 미등록」 가운데 거래처가 JAYTAX 에 있는 것만 결재로 올린다(대표님이 결재함에서 승인해야 등록).
 *   · 매출유형은 ERP 용역수행·방법론·보고서 이름으로 추정한다 — 결재함에서 보고 틀리면 반려.
 *   · 같은 ERP 계약서번호로 올린 결재가 있으면(대기·승인·반려 무엇이든) 다시 올리지 않는다.
 *   · .env.local 의 SSONG_KEY(쏭비서 열쇠, 라벨 macmini-recon)가 있어야 한다. 없으면 건너뛴다.
 * 결과 = <2본부5팀>/확정계약/{YYYYMM}_계약대사.xlsx
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import XLSX from 'xlsx';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const argv = process.argv.slice(2);
const arg = (k, d = null) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(`--${k}`);

function prevMonth() {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
const ym = arg('month') || prevMonth();
if (!/^\d{4}-\d{2}$/.test(ym)) throw new Error(`--month 는 2026-12 꼴로 (받은 값: ${ym})`);
const [Y, M] = ym.split('-').map(Number);
const FY = M >= 7 ? Y : Y - 1;            // 정산연도(시작 연도)
const GISU = FY - 1995;                   // 2026 → 31기
const YY = String(FY % 100).padStart(2, '0');
const FY_START = `${FY}-07-01`;
const FY_END = `${FY + 1}-06-30`;
const tag = ym.replace('-', '');

const IS_MAC = process.platform === 'darwin';
const DROPBOX = IS_MAC ? path.join(os.homedir(), 'Library', 'CloudStorage', 'Dropbox') : 'D:/Dropbox';
const CT_DIR = path.join(DROPBOX, '4.영업관리', '5520_사업부관리', '2본부5팀', '확정계약');
const BILLING_XLSX = path.join(DROPBOX, '1_공유폴더', `거래처관리등_FY${YY}.xlsx`);
const SETTLE_XLSX = path.join(DROPBOX, '4.영업관리', '5600.경비관리', `업무정산서_총괄_V${FY}0701~${FY + 1}0630.xlsx`);
// 사람 결정 목록(거래처 이름이 들어 있어 저장소가 아니라 드롭박스에 둔다). 없으면 빈 목록.
const NOTES_FILE = path.join(CT_DIR, 'contracts_recon.notes.json');
const NOTES = fs.existsSync(NOTES_FILE) ? JSON.parse(fs.readFileSync(NOTES_FILE, 'utf8')) : { partner: '조현규' };

const won = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');
const num = (v) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '')) || 0);

// ── 이름 맞추기 ──
const STRIP = [/\(구[,:][^)]*\)/g, /주식회사|유한회사|사모투자합자회사|사모투자|합자회사|농업회사법인|\(주\)|㈜|\(유\)|\(합\)|\(재\)/g, /[\s.,·\-()]/g];
function norm0(name) { let s = String(name ?? '').trim(); for (const re of STRIP) s = s.replace(re, ''); return s.replace(/AI/g, '에이아이'); }
const ALIAS = new Map(Object.entries(NOTES.alias ?? {}).map(([k, v]) => [norm0(k), norm0(v)]));
const GROUP = new Map((NOTES.groups ?? []).flatMap((g) => g.members.map((m) => [norm0(m), g.name])));
/** 같은 거래처를 같은 열쇠로 — 법인 꼴 떼고, 바꿔 읽기(alias), 묶음(groups) */
function norm(name) {
  const s = ALIAS.get(norm0(name)) ?? norm0(name);
  return GROUP.get(s) ?? s;
}
/** 계약 단위 짝 맞추기용 — 묶음은 풀고 본다 */
const normOne = (name) => ALIAS.get(norm0(name)) ?? norm0(name);

// ── ERP ──
function latestFile(kind) {
  if (!fs.existsSync(CT_DIR)) return null;
  const want = `${tag}_${GISU}기_${kind}.xls`;
  if (fs.existsSync(path.join(CT_DIR, want))) return path.join(CT_DIR, want);
  const cands = fs.readdirSync(CT_DIR).filter((f) => f.endsWith(`_${GISU}기_${kind}.xls`)).sort();
  return cands.length ? path.join(CT_DIR, cands.at(-1)) : null;
}
function readErp(kind) {
  const f = latestFile(kind);
  if (!f) return { file: null, rows: [] };
  const book = XLSX.readFile(f);
  const ws = book.Sheets[book.SheetNames[0]];
  const a = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  const hr = a.findIndex((r) => r.some((v) => String(v).includes('계약서번호')));
  const h = a[hr].map((v) => String(v).replace(/\s+/g, ''));
  const col = (k) => { const e = h.findIndex((x) => x === k); return e >= 0 ? e : h.findIndex((x) => x.includes(k)); };
  const c = { method: col('용역수행'), how: col('용역수행방법론'), report: col('보고서의명칭'), date: col('실제계약일자'), no: col('계약서번호'), code: col('거래처코드'), name: col('거래처명'), partner: col('담당이사'), cpa: col('책임회계사'), amt: col('계약금액'), cancel: col('해지일자'), desc: col('내역') };
  const rows = [];
  for (const r of a.slice(hr + 1)) {
    const no = String(r[c.no] ?? '').trim();
    if (!/^\d{2}-\d{4}-\d{4}$/.test(no)) continue;
    rows.push({ kind, no, code: String(r[c.code] ?? '').trim(), name: String(r[c.name] ?? '').trim(), partner: c.partner >= 0 ? String(r[c.partner]).trim() : '', cpa: c.cpa >= 0 ? String(r[c.cpa]).trim() : '', amount: num(r[c.amt]), cancel: c.cancel >= 0 ? String(r[c.cancel]).trim() : '', desc: c.desc >= 0 ? String(r[c.desc]).trim() : '',
      method: c.method >= 0 && c.method !== c.how ? String(r[c.method]).trim() : '', how: c.how >= 0 ? String(r[c.how]).trim() : '', report: c.report >= 0 ? String(r[c.report]).trim() : '' });
  }
  return { file: path.basename(f), rows };
}

// ── JAYTAX(서비스 키, .env.local) ──
function env() {
  const out = {};
  for (const line of fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  if (!out.VITE_SUPABASE_URL || !out.SUPABASE_SECRET_KEY) throw new Error('.env.local 에 VITE_SUPABASE_URL·SUPABASE_SECRET_KEY 가 있어야 합니다.');
  return out;
}
async function rest(method, pathq, body) {
  const e = env();
  const r = await fetch(`${e.VITE_SUPABASE_URL}/rest/v1/${pathq}`, {
    method,
    headers: { apikey: e.SUPABASE_SECRET_KEY, Authorization: `Bearer ${e.SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`${method} ${pathq.split('?')[0]} → ${r.status} ${await r.text()}`);
  return method === 'GET' ? r.json() : null;
}
async function readJaytax() {
  const sel = 'id,entity_id,contract_code,amount,cpa,note,category_etc_name,fiscal_year,start_date,end_date,entity:biz_entity(name,biz_place(erp_client_code))';
  const rows = await rest('GET', `biz_sales_contract?team=neq.taxteam&or=(fiscal_year.eq.${FY},and(fiscal_year.is.null,end_date.gte.${FY_START},start_date.lte.${FY_END}))&select=${sel}`);
  return rows.map((r) => ({
    entityId: r.entity_id, code: r.contract_code, amount: num(r.amount), cpa: r.cpa ?? '', note: r.note ?? '', name: r.entity?.name ?? '',
    erpCodes: (r.entity?.biz_place ?? []).map((p) => p.erp_client_code).filter(Boolean),
    desc: r.category_etc_name || r.contract_code.split('-')[3],
  }));
}

// ── 엑셀 ──
function readBilling() {
  if (!fs.existsSync(BILLING_XLSX)) return { file: null, rows: [], total: null };
  const wb = XLSX.readFile(BILLING_XLSX);
  const ws = wb.Sheets[`청구관리_FY${YY}`];
  if (!ws) return { file: path.basename(BILLING_XLSX), rows: [], total: null };
  const a = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  const rows = []; let total = null;
  for (let i = 4; i < a.length; i++) {
    const [name, kind, amt] = a[i];
    const n = String(name).trim();
    if (n.replace(/\s/g, '') === '합계') { total = num(amt); break; }
    if (!n || n.startsWith('<') || n.replace(/\s/g, '') === '소계') continue;
    rows.push({ row: i + 1, name: n, desc: String(kind).trim(), amount: num(amt) });
  }
  return { file: path.basename(BILLING_XLSX), rows, total };
}
function readForecast() {
  if (!fs.existsSync(SETTLE_XLSX)) return { file: null, rows: [] };
  const ws = XLSX.readFile(SETTLE_XLSX).Sheets['소득예측'];
  if (!ws) return { file: path.basename(SETTLE_XLSX), rows: [] };
  const a = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  const rows = [];
  for (let i = 0; i < a.length; i++) {
    const r = a[i];
    if (typeof r[0] !== 'number' || !String(r[2]).trim()) continue;   // No 가 숫자인 계약 줄만
    if (/대사|요약/.test(String(r[0]))) continue;
    rows.push({ row: i + 1, name: String(r[2]).trim(), desc: String(r[3]).trim(), amount: num(r[5]), share: num(r[6]) });
  }
  return { file: path.basename(SETTLE_XLSX), rows };
}

// ── 대사 ──
const known = (key) => (NOTES.known ?? []).find((k) => norm(k.name) === key);
const isIgnored = (name) => (NOTES.ignore ?? []).some((k) => norm(k.name) === norm(name));


// ── 쏭비서 결재 올리기(--submit) ──
const CPAS = new Set(['정우철', '김준성', '조현규']);
/** ERP 계약 한 줄 → 매출유형 추정 */
function guessCategory(r) {
  const t = `${r.desc} ${r.method} ${r.how} ${r.report}`;
  if (r.kind === 'audit' || r.kind === 'otheraudit') return { code: 'AUD.AUDIT' };
  if (r.kind === 'tax') return { code: /소득세/.test(t) ? 'AUD.SVC.FILING.INCOME' : 'AUD.SVC.FILING.CORP' };
  if (/세무조정/.test(r.desc) || /^7\./.test(r.method)) return { code: 'AUD.SVC.FILING.CORP' };
  if (/^5\./.test(r.method)) return { code: 'AUD.SVC.CON.ICFR_BUILD' };
  if (/^6\./.test(r.method)) return { code: 'AUD.SVC.CON.CLOSE' };
  if (/^1\./.test(r.method)) return { code: 'AUD.SVC.DUE.FDD' };
  if (/AUP|합의된|업무감사|비용검토/.test(t)) return { code: 'AUD.SVC.DUE.AUP' };
  if (/1118|IFRS|ifrs/.test(t)) return { code: 'AUD.SVC.CON.STD' };
  if (/^[34]\./.test(r.method) || /평가/.test(t)) {
    if (/상증/.test(t)) return { code: 'AUD.SVC.VAL.INHERIT' };
    if (/옵션|BW|PSU|파생/.test(t)) return { code: 'AUD.SVC.VAL.DERIVATIVE' };
    if (/기업가치|DCF|미래현금/.test(t)) return { code: 'AUD.SVC.VAL.ENTERPRISE' };
    return { code: 'AUD.SVC.VAL.ETC', etc: r.how || r.report || '가치평가' };
  }
  if (/^8\./.test(r.method) || /경영자문/.test(r.desc)) return { code: 'AUD.SVC.CON.ADVISORY' };
  return { code: 'AUD.SVC.CON.ETC', etc: r.report || r.how || '기타용역' };
}
async function submitMissing(missing, jay) {
  const e = env();
  if (!e.SSONG_KEY) { console.log('  · 결재 올리기 건너뜀 — .env.local 에 SSONG_KEY 가 없습니다.'); return []; }
  const prior = await rest('GET', 'ssong_requests?kind=eq.sales_contract&select=payload,reason&order=submitted_at.desc&limit=500');
  const seen = (no) => prior.some((q) => JSON.stringify(q.payload ?? {}).includes(no) || String(q.reason ?? '').includes(no));
  const done = [];
  for (const r of missing) {
    if (seen(r.no)) { console.log(`  · 이미 결재 올린 적 있음 — ${r.name} (ERP ${r.no})`); continue; }
    const j = jay.find((x) => x.erpCodes.includes(r.code) || normOne(x.name) === normOne(r.name));
    if (!j) { console.log(`  · JAYTAX 거래처 없음 — 거래처부터 등록: ${r.name} (ERP 거래처 ${r.code})`); continue; }
    const cat = guessCategory(r);
    const md = /^(\d{2})-(\d{2})(\d{2})-/.exec(r.no);
    const signed = md ? `20${md[1]}-${md[2]}-${md[3]}` : null;
    const start = signed && signed > FY_START ? signed : FY_START;
    const cpa = r.partner && !r.cpa ? null : (CPAS.has(r.cpa) ? r.cpa : (/지정/.test(r.desc) ? '법인(지정)' : '정우철'));
    const payload = {
      entityId: j.entityId, placeId: null, team: '감사team', categoryCode: cat.code, categoryEtcName: cat.etc ?? null,
      occurrenceUnit: '법인', billingUnit: '법인', billingCycle: cat.code === 'AUD.AUDIT' ? '연' : '건', amount: r.amount,
      includesVat: false, includesWht: false, advisoryType: null, fiscalYear: FY, cpa: cpa ?? undefined,
      staffNames: r.cpa && !CPAS.has(r.cpa) ? [r.cpa] : undefined, contractDate: signed, startDate: start, endDate: FY_END,
      billingMonth: null, confirmed: true,
      note: `ERP ${r.no} ${[r.desc, r.how, r.report].filter(Boolean).join(' · ')} — 월 마감 계약 대사(${ym})에서 올림. 청구 일정은 등록 뒤 정할 것`.slice(0, 500),
    };
    const title = `${j.name} · ${cat.code.replace('AUD.', '')} · ${won(r.amount)}원`;
    const reason = `ERP 확정계약 ${r.no}(${r.kind}) ${r.name} ${won(r.amount)}원, 책임 ${r.cpa || '-'} — JAYTAX 에 없음. 매출유형은 ERP 「${r.method || r.desc}」로 추정했으니 틀리면 반려해 주세요.`;
    const res = await fetch(`${e.VITE_SUPABASE_URL}/rest/v1/rpc/ssong_submit`, {
      method: 'POST',
      headers: { apikey: e.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${e.VITE_SUPABASE_ANON_KEY}`, 'x-ssong-key': e.SSONG_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_kind: 'sales_contract', p_title: title, p_payload: payload, p_reason: reason }),
    });
    if (!res.ok) { console.log(`  ✗ 결재 실패 — ${r.name}: ${res.status} ${(await res.text()).slice(0, 200)}`); continue; }
    console.log(`  ✓ 결재 올림 — ${title}`);
    done.push(title);
  }
  return done;
}

async function main() {
  const erpAll = ['audit', 'otheraudit', 'tax', 'consulting'].map(readErp);
  const files = erpAll.map((e) => e.file).filter(Boolean);
  const jay = await readJaytax();
  const jayNames = new Set(jay.map((j) => normOne(j.name)));
  const jayCodes = new Set(jay.flatMap((j) => j.erpCodes));

  // ERP 우리 건: 담당이사 조현규, 세무조정은 JAYTAX 거래처인 것
  const erp = []; const cancelled = []; let others = 0;
  for (const e of erpAll) for (const r of e.rows) {
    const ours = r.partner ? r.partner === NOTES.partner : (jayCodes.has(r.code) || jayNames.has(normOne(r.name)));
    if (!ours) { others++; continue; }
    if (r.cancel) { cancelled.push(r); continue; }
    erp.push(r);
  }

  // 1) 계약 단위: ERP ↔ JAYTAX
  const used = new Set(); const pairs = [];
  const take = (pred) => { const j = jay.find((x, i) => !used.has(i) && pred(x)); if (j) used.add(jay.indexOf(j)); return j; };
  for (const r of erp) {
    const sameClient = (j) => j.erpCodes.includes(r.code) || normOne(j.name) === normOne(r.name);
    const j = take((x) => x.note.includes(r.no)) ?? take((x) => sameClient(x) && x.amount === r.amount) ?? take(sameClient);
    pairs.push({ r, j, status: !j ? 'JAYTAX 미등록' : j.amount !== r.amount ? '금액 다름' : '일치' });
  }
  const jayOnly = jay.filter((_, i) => !used.has(i)).filter((j) => !isIgnored(j.name));

  // 2) 거래처 단위: 네 곳 합계(엑셀은 계약 줄 이름이 제각각이라 거래처로 모아 본다)
  const billing = readBilling(); const fc = readForecast();
  const by = new Map();
  const add = (name, src, amt) => {
    if (isIgnored(name)) return;
    const k = norm(name); if (!k) return;
    if (!by.has(k)) by.set(k, { key: k, label: name, erp: 0, jay: 0, bill: 0, fc: 0, seen: new Set() });
    const o = by.get(k); o[src] += amt; o.seen.add(src);
  };
  for (const r of erp) add(r.name, 'erp', r.amount);
  for (const j of jay) add(j.name, 'jay', j.amount);
  for (const b of billing.rows) add(b.name, 'bill', b.amount);
  for (const f of fc.rows) add(f.name, 'fc', f.amount);
  const clients = [...by.values()].map((o) => {
    const base = o.seen.has('erp') ? o.erp : null;
    const notes = [];
    if (base !== null && o.jay !== base) notes.push(`JAYTAX ${won(o.jay)} ≠ ERP ${won(base)}`);
    if (base === null && o.jay) notes.push('ERP 계약 없음(JAYTAX 에만)');
    if (o.fc !== (base ?? o.bill)) notes.push(`소득예측 ${won(o.fc)} ≠ ${base !== null ? 'ERP' : '청구관리'} ${won(base ?? o.bill)}`);
    if (base !== null && o.bill !== base) notes.push(`청구관리 ${won(o.bill)} ≠ ERP(참고)`);
    const k = known(o.key);
    return { ...o, status: notes.length ? (k ? '알고 있음' : '확인') : '일치', notes: notes.join(' · '), known: k?.why ?? '' };
  }).sort((a, b) => (a.status === b.status ? a.key.localeCompare(b.key, 'ko') : a.status === '확인' ? -1 : 1));

  // ── 대사표 엑셀 ──
  const wb = XLSX.utils.book_new();
  const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
  const summary = [
    [`확정계약 대사 — ${ym} 기준 · ${GISU}기(${FY_START} ~ ${FY_END})`], [],
    ['원천', '파일·조건', '건수', '금액'],
    ['ERP(담당이사 ' + NOTES.partner + ')', files.join(', ') || '없음', erp.length, sum(erp, (r) => r.amount)],
    ['JAYTAX 매출계약', `감사팀 · FY${FY} + 일회성`, jay.length, sum(jay, (j) => j.amount)],
    ['청구관리', `${billing.file ?? '없음'} [청구관리_FY${YY}]`, billing.rows.length, billing.total ?? sum(billing.rows, (b) => b.amount)],
    ['소득예측', `${fc.file ?? '없음'} [소득예측]`, fc.rows.length, sum(fc.rows, (f) => f.amount)],
    [], ['ERP ↔ JAYTAX', '', '건수'],
    ...['일치', '금액 다름', 'JAYTAX 미등록'].map((s) => ['', s, pairs.filter((p) => p.status === s).length]),
    ['', 'JAYTAX 에만(ERP 없음)', jayOnly.length],
    ['', 'ERP 해지', cancelled.length], ['', 'ERP 다른 회계사 건(뺌)', others],
    [], ['거래처별 확인', '', clients.filter((c) => c.status === '확인').length],
    [], ['이 표는 아무것도 고치지 않는다. JAYTAX 는 ERP 숫자에 맞추고(쏭비서 결재 또는 직접), 엑셀은 사람이 확인한 뒤 고친다.'],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), '요약');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['상태', 'ERP 계약서번호', 'ERP 종류', 'ERP 거래처', 'ERP 책임', 'ERP 금액', 'JAYTAX 계약코드', 'JAYTAX 거래처', 'JAYTAX 금액', 'JAYTAX 메모'],
    ...pairs.map(({ r, j, status }) => [status, r.no, r.kind, r.name, r.cpa, r.amount, j?.code ?? '', j?.name ?? '', j?.amount ?? '', j?.note?.slice(0, 120) ?? '']),
    ...jayOnly.map((j) => ['JAYTAX 에만', '', '', '', '', '', j.code, j.name, j.amount, (known(norm(j.name))?.why ? `[알고 있음] ${known(norm(j.name)).why} · ` : '') + j.note.slice(0, 120)]),
    ...cancelled.map((r) => ['ERP 해지', r.no, r.kind, r.name, r.cpa, r.amount, '', '', '', `해지일 ${r.cancel}`]),
  ]), 'ERP↔JAYTAX');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['상태', '거래처(묶음)', 'ERP', 'JAYTAX', '청구관리', '소득예측', '차이', '알고 있는 사유'],
    ...clients.map((c) => [c.status, c.key, c.seen.has('erp') ? c.erp : '', c.jay || '', c.bill || '', c.fc || '', c.notes, c.known]),
  ]), '거래처별');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['원천', '행', '거래처', '내역', '금액', '정우철 배부액'],
    ...billing.rows.map((b) => ['청구관리', b.row, b.name, b.desc, b.amount, '']),
    ...fc.rows.map((f) => ['소득예측', f.row, f.name, f.desc, f.amount, f.share]),
  ]), '엑셀 원문');
  fs.mkdirSync(CT_DIR, { recursive: true });
  const out = path.join(CT_DIR, `${tag}_계약대사.xlsx`);
  XLSX.writeFile(wb, out);

  // ── 확인할 것 ──
  const todo = [];
  for (const p of pairs.filter((p) => p.status !== '일치')) todo.push(`${p.status}: ${p.r.name} ${p.r.desc || p.r.kind} ${won(p.r.amount)} (ERP ${p.r.no})${p.j ? ` — JAYTAX ${won(p.j.amount)} ${p.j.code}` : ''}`);
  for (const j of jayOnly) if (!known(norm(j.name))) todo.push(`ERP 에 없음: ${j.name} ${j.desc} ${won(j.amount)} (JAYTAX ${j.code})`);
  for (const c of clients.filter((c) => c.status === '확인')) todo.push(`거래처 ${c.key}: ${c.notes}`);
  console.log('');
  console.log(`확정계약 대사 — ${ym} · ${GISU}기`);
  console.log(`  ERP 파일: ${files.join(', ') || '없음 — fetch.mjs --profile audit 로 먼저 받으세요'}`);
  console.log(`  ERP 우리 건 ${erp.length}건 ${won(sum(erp, (r) => r.amount))} · JAYTAX ${jay.length}건 ${won(sum(jay, (j) => j.amount))} · 청구관리 합계 ${won(billing.total)}`);
  console.log(`  대사표: ${out}`);
  console.log(todo.length ? `\n  확인할 것 ${todo.length}건` : '\n  확인할 것 없음 ✓');
  for (const t of todo) console.log(`   · ${t}`);
  console.log('');

  let submitted = [];
  if (has('submit')) submitted = await submitMissing(pairs.filter((p) => p.status === 'JAYTAX 미등록').map((p) => p.r), jay);

  if (has('report')) {
    const title = todo.length ? `확정계약 대사 — ${ym} · 확인할 것 ${todo.length}건` : `확정계약 대사 — ${ym} · 모두 일치`;
    const body = (todo.slice(0, 12).join('\n') || 'ERP·JAYTAX·청구관리·소득예측이 맞습니다.') + (todo.length > 12 ? `\n… 외 ${todo.length - 12}건` : '') + (submitted.length ? `\n쏭비서 결재 ${submitted.length}건 올림 — ⚙ 관리 › 쏭비서 결재함에서 승인` : '') + `\n대사표: 2본부5팀/확정계약/${path.basename(out)}`;
    const bosses = await rest('GET', 'profiles?role=eq.superuser&select=id');
    for (const b of bosses) await rest('POST', 'notifications', { user_id: b.id, kind: 'erp_month_close', title, body, tab: 'receivable' });
    console.log('  JAYTAX 알림을 남겼습니다.');
  }
}

main().catch((e) => { console.error('실패:', e.message); process.exit(1); });
