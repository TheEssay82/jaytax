/**
 * 인덕 ERP 수집 파일 → JAYTAX 자동 올리기
 *
 *   npx tsx scripts/erp/upload.ts --month 2026-11           두 팀 모두 올린다
 *   npx tsx scripts/erp/upload.ts --month 2026-11 --dry     DB 와 비교만 하고 쓰지 않는다
 *   npx tsx scripts/erp/upload.ts --month 2026-11 --team taxteam
 *   npx tsx scripts/erp/upload.ts --month 2026-11 --fresh   새 달처럼(이번 달 결정 무시) 이어받기만 시험 — 비교만
 *
 * fetch.mjs 가 받은 4종 가운데 셋을 앱과 **같은 코드로** 읽어 같은 표에 넣는다.
 *   · 부서별원장   → 💰 수금·미수금 › 📥 원장 마감        (parseLedgerFile → attachPlaces → saveReceipts)
 *   · 미수금대장   → 💰 수금·미수금 › 🕰️ 미수금대장       (parseArLedger → attachEntities → inheritPrior → saveArItems)
 *   · 거래전표     → 📥 ERP 발행내역 대사                 (parseErpSlipFile → saveSlips)
 *   · 미수금현황   → 올리지 않고 검산에만 쓴다(원장 기말과 같은지)
 *
 * 앱 화면으로 올릴 때와 다른 점 — **사람이 해 둔 결정을 지운 채 덮어쓰지 않는다.**
 *  · 같은 달을 다시 올려도 그 달에 손으로 붙인 사업장·「제외」는 남긴다(앱은 통째로 갈아끼운다).
 *  · 원장 입금: 이전 달에 「제외」한 거래처코드는 이번 달에도 제외한다(미수금대장 arInherit 과 같은 생각).
 *  · 거래전표: 이미 올린 것과 전표가 같으면 다시 쓰지 않는다(「대사 끝」 표시가 풀리지 않게).
 *
 * DB 는 .env.local 의 SUPABASE_SECRET_KEY(서비스 키)로 쓴다. 그래서 「올린 사람」 칸은 비어 남는다.
 * 비밀번호·키는 화면에 찍지 않는다.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ── 환경 — 앱 모듈을 불러오기 **전에** 채워야 src/lib/supabase.ts 가 서비스 키로 만든다 ──
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
for (const line of fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
if (!process.env.SUPABASE_SECRET_KEY) throw new Error('.env.local 에 SUPABASE_SECRET_KEY 가 없습니다.');
process.env.VITE_SUPABASE_ANON_KEY = process.env.SUPABASE_SECRET_KEY;

const argv = process.argv.slice(2);
const arg = (k: string, d: string | null = null) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const has = (k: string) => argv.includes(`--${k}`);
const DRY = has('dry') || has('fresh');
// --fresh: 이번 달 결정을 못 본 척(새 달처럼) — 이어받기만으로 얼마나 붙는지 보는 시험용, 늘 비교만
const FRESH = has('fresh');

function prevMonth() {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
const ym = arg('month') || prevMonth();
if (!/^\d{4}-\d{2}$/.test(ym)) throw new Error(`--month 는 2026-11 꼴로 주세요 (받은 값: ${ym})`);
const tag = ym.replace('-', '');

// fetch.mjs 의 저장 폴더와 같은 자리
const IS_MAC = process.platform === 'darwin';
const DROPBOX = IS_MAC ? path.join(os.homedir(), 'Library', 'CloudStorage', 'Dropbox') : 'D:/Dropbox';
const BIZ = path.join(DROPBOX, '4.영업관리', '5520_사업부관리');
const TEAMS = [
  { team: 'taxteam', label: '기장팀', dept: '기장24팀', dir: path.join(BIZ, '기장사업부', '기장24팀ERP데이터') },
  { team: '감사team', label: '감사팀', dept: '감사팀', dir: path.join(BIZ, '2본부5팀') },
];
const only = arg('team');
const targets = TEAMS.filter((t) => !only || t.team === only || (only === 'audit' && t.team === '감사team'));

const won = (n: number) => Math.round(n).toLocaleString('ko-KR');
const asFile = (p: string) => new File([fs.readFileSync(p)], path.basename(p));

async function main() {
  const { supabase } = await import('../../src/lib/supabase');
  const { listBizEntities } = await import('../../src/lib/bizRegistryApi');
  const { parseLedgerFile, attachPlaces, saveReceipts } = await import('../../src/lib/receiptApi');
  const { parseArLedger, attachEntities, saveArItems, listPriorArLinks } = await import('../../src/lib/arLedgerApi');
  const { inheritPrior } = await import('../../src/lib/arInherit');
  const { parseErpSlipFile, saveSlips, matchSlips } = await import('../../src/lib/erpReconcileApi');
  const { listInvoiceRequests } = await import('../../src/lib/invoiceRequestApi');
  const XLSX = await import('xlsx');

  console.log('');
  console.log(`JAYTAX 자동 올리기 — ${ym}${DRY ? ' (비교만, DB 안 씀)' : ''}`);
  const entities = await listBizEntities();
  const problems: string[] = [];

  for (const t of targets) {
    const f = (kind: string) => path.join(t.dir, `${tag}_${t.dept}_${kind}.xls`);
    console.log('');
    console.log(`===== ${t.label} =====`);

    // ── 1. 부서별원장 → 입금 ──────────────────────────────────────────
    let ledgerClosing: number | null = null;
    if (!fs.existsSync(f('원장'))) { problems.push(`${t.label} 원장 파일 없음`); console.log(`  ✗ 원장 파일 없음 ${f('원장')}`); }
    else {
      const read = await parseLedgerFile(asFile(f('원장')), ym, t.team);
      ledgerClosing = read.closing;
      let rows = attachPlaces(read.rows, entities);
      // 같은 달에 사람이 해 둔 결정(사업장·제외) — 전표번호+줄로 찾는다
      const { data: cur, error: e1 } = await supabase.from('biz_receipt')
        .select('slip_no, line_no, place_id, entity_id, excluded, exclude_note').eq('ym', ym).eq('team', t.team);
      if (e1) throw new Error(e1.message);
      const same = new Map((FRESH ? [] : cur ?? []).map((r) => [`${r.slip_no}#${r.line_no}`, r]));
      // 이전 달에 제외한 거래처코드
      const { data: prev, error: e2 } = await supabase.from('biz_receipt')
        .select('client_code, excluded, exclude_note, ym').eq('team', t.team).lt('ym', ym)
        .not('client_code', 'is', null).order('ym', { ascending: false }).limit(5000);
      if (e2) throw new Error(e2.message);
      const lastByCode = new Map<string, { excluded: boolean; note: string | null }>();
      for (const p of prev ?? []) if (!lastByCode.has(p.client_code)) lastByCode.set(p.client_code, { excluded: !!p.excluded, note: p.exclude_note });
      let keptSame = 0, inheritedEx = 0;
      rows = rows.map((r) => {
        const s = same.get(`${r.slipNo}#${r.lineNo}`);
        if (s && (s.excluded || (s.place_id && s.place_id !== r.placeId))) {
          keptSame++;
          return { ...r, placeId: s.place_id ?? r.placeId, entityId: s.entity_id ?? r.entityId, excluded: !!s.excluded, excludeNote: s.exclude_note ?? undefined };
        }
        const last = !r.placeId && r.clientCode ? lastByCode.get(r.clientCode) : undefined;
        if (last?.excluded) { inheritedEx++; return { ...r, excluded: true, excludeNote: last.note ?? undefined }; }
        return r;
      });
      const linked = rows.filter((r) => r.placeId).length, excl = rows.filter((r) => !r.placeId && r.excluded).length;
      const open = rows.filter((r) => !r.placeId && !r.excluded);
      console.log(`  원장   입금 ${rows.length}건 ${won(read.creditTotal)} · 이월 ${won(read.opening)} + 발행 ${won(read.debitTotal)} − 입금 ${won(read.creditTotal)} = 기말 ${won(read.closing)}`);
      console.log(`         사업장 연결 ${linked} · 제외 ${excl}(이번 달 결정 유지 ${keptSame}, 이전 달 제외 이어받음 ${inheritedEx}) · 남은 것 ${open.length}`);
      for (const r of open) console.log(`         ? ${r.paidDate} ${r.clientName} ${won(r.amount)}`);
      if (open.length) problems.push(`${t.label} 원장 입금 ${open.length}건 거래처 미연결`);
      if (DRY) {
        const inDb = new Map((cur ?? []).map((x) => [`${x.slip_no}#${x.line_no}`, x]));
        const diff = rows.filter((r) => { const s = inDb.get(`${r.slipNo}#${r.lineNo}`); return !s || (s.place_id ?? null) !== (r.placeId ?? null) || !!s.excluded !== !!r.excluded; });
        console.log(`         [비교] DB ${cur?.length ?? 0}건 · 다른 줄 ${diff.length}${(cur?.length ?? 0) !== rows.length ? ' · 건수 다름' : ''}`);
      } else {
        await saveReceipts(ym, t.team, rows, path.basename(f('원장')), read);
        for (const r of rows.filter((x) => x.excluded)) {
          const { error } = await supabase.from('biz_receipt').update({ excluded: true, exclude_note: r.excludeNote ?? null })
            .eq('ym', ym).eq('team', t.team).eq('slip_no', r.slipNo).eq('line_no', r.lineNo);
          if (error) throw new Error(error.message);
        }
        console.log('  ✓ 원장 저장');
      }
    }

    // ── 2. 미수금대장 ─────────────────────────────────────────────────
    let arBalance: number | null = null;
    if (!fs.existsSync(f('미수금대장'))) { problems.push(`${t.label} 미수금대장 파일 없음`); console.log('  ✗ 미수금대장 파일 없음'); }
    else {
      const read = await parseArLedger(asFile(f('미수금대장')), ym, t.team);
      arBalance = read.balanceTotal;
      // 같은 달의 결정을 「가장 최근 달」로 앞세워 inheritPrior 에 함께 넣는다
      const { data: cur, error } = await supabase.from('biz_ar_item')
        .select('ym, client_name, entity_id, place_id, excluded').eq('ym', ym).eq('team', t.team)
        .or('entity_id.not.is.null,excluded.eq.true');
      if (error) throw new Error(error.message);
      const sameMonth = (FRESH ? [] : cur ?? []).map((r) => ({ ym: r.ym, clientName: r.client_name || '', entityId: r.entity_id, placeId: r.place_id, excluded: !!r.excluded }));
      const got = inheritPrior(attachEntities(read.rows, entities), [...sameMonth, ...await listPriorArLinks(ym, t.team)]);
      const rows = got.rows;
      const open = rows.filter((r) => !r.placeId && !r.excluded);
      console.log(`  대장   ${rows.length}줄 · 잔액 ${won(read.balanceTotal)} · 연결 ${rows.filter((r) => r.placeId).length} · 제외 ${rows.filter((r) => !r.placeId && r.excluded).length} · 이어받음 연결 ${got.linked}·제외 ${got.excluded} · 남은 것 ${open.length}`);
      for (const r of open) console.log(`         ? ${r.clientName} 잔액 ${won(r.balance)}`);
      if (open.length) problems.push(`${t.label} 미수금대장 ${open.length}줄 거래처 미연결`);
      if (DRY) {
        const { data: all } = await supabase.from('biz_ar_item').select('client_name, invoice_no, place_id, excluded').eq('ym', ym).eq('team', t.team);
        const key = (n: string, i: string) => `${n.trim()}#${i}`;
        const db = new Map((all ?? []).map((r) => [key(r.client_name, r.invoice_no), r]));
        const diff = rows.filter((r) => { const s = db.get(key(r.clientName, r.invoiceNo)); return !s || (s.place_id ?? null) !== (r.placeId ?? null) || !!s.excluded !== !!r.excluded; });
        console.log(`         [비교] DB ${all?.length ?? 0}줄 · 다른 줄 ${diff.length}`);
        for (const r of diff.slice(0, 10)) console.log(`           ≠ ${r.clientName} ${r.invoiceNo}`);
      } else {
        await saveArItems(ym, t.team, rows, path.basename(f('미수금대장')), read);
        console.log('  ✓ 미수금대장 저장');
      }
    }

    // ── 3. 미수금현황 — 검산만 ──────────────────────────────────────────
    if (fs.existsSync(f('미수금현황'))) {
      const wb = XLSX.read(fs.readFileSync(f('미수금현황')));
      const raw = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      const sumRow = raw.find((r) => /^합\s*계/.test(String(r[0] ?? '').trim()));
      const nums = (sumRow ?? []).map((c) => Number(String(c).replace(/[^0-9.-]/g, ''))).filter((n) => Number.isFinite(n) && n !== 0);
      const status = nums.length ? nums[nums.length - 1] : null;
      if (status != null) {
        const okL = ledgerClosing != null && Math.abs(ledgerClosing - status) < 1;
        const okA = arBalance != null && Math.abs(arBalance - status) < 1;
        console.log(`  검산   미수금현황 ${won(status)} · 원장 기말 ${okL ? '✓' : '✗ ' + (ledgerClosing == null ? '-' : won(ledgerClosing))} · 대장 잔액 ${okA ? '✓' : '✗ ' + (arBalance == null ? '-' : won(arBalance))}`);
        if (!okL) problems.push(`${t.label} 원장 기말이 미수금현황과 다름`);
        if (!okA && arBalance != null) problems.push(`${t.label} 미수금대장 잔액이 미수금현황과 ${won(arBalance - status)} 다름(ERP 대장이 입금을 계산서에 안 붙였을 수 있음)`);
      }
    }

    // ── 4. 거래전표 → 발행 대사 ─────────────────────────────────────────
    if (!fs.existsSync(f('거래전표'))) { problems.push(`${t.label} 거래전표 파일 없음`); console.log('  ✗ 거래전표 파일 없음'); continue; }
    const sl = await parseErpSlipFile(asFile(f('거래전표')), ym);
    if (sl.team && sl.team !== t.team) throw new Error(`${path.basename(f('거래전표'))} 는 ${sl.team} 자료로 보입니다 — 폴더를 확인해 주세요.`);
    const supply = sl.rows.reduce((s, r) => s + r.supplyAmount, 0);
    const { data: prevSlips } = await supabase.from('biz_erp_slip').select('slip_no, supply_amount').eq('ym', ym).eq('team', t.team);
    const sameSlips = (prevSlips?.length ?? 0) === sl.rows.length
      && new Set((prevSlips ?? []).map((r) => `${r.slip_no}#${Number(r.supply_amount)}`)).size === sl.rows.length
      && sl.rows.every((r) => (prevSlips ?? []).some((p) => p.slip_no === r.slipNo && Number(p.supply_amount) === r.supplyAmount));
    console.log(`  전표   매출 ${sl.rows.length}건 공급가 ${won(supply)}${sameSlips ? ' · 이미 올린 것과 같음' : ''}`);
    if (!DRY && !sameSlips) { await saveSlips(ym, t.team, sl.rows, path.basename(f('거래전표'))); console.log('  ✓ 거래전표 저장'); }

    const reqs = await listInvoiceRequests(ym, t.team);
    const m = matchSlips(sl.rows, reqs, entities);
    const erpOnlyOurs = m.erpOnly.filter((r) => r.known);
    console.log(`  대사   맞음 ${m.matched.length}곳 · 금액 다름 ${m.amountDiff.length} · 우리에만 ${m.ourOnly.length} · ERP에만(우리 거래처) ${erpOnlyOurs.length} · ERP에만(그 밖) ${m.erpOnly.length - erpOnlyOurs.length} · (−)수정 ${m.corrections.length}`);
    for (const r of m.amountDiff) console.log(`         ⚠️ 금액 다름 ${r.ourName || r.clientName} ERP ${won(r.erpAmount)} / 우리 ${won(r.ourAmount)}`);
    for (const r of m.ourOnly) console.log(`         ❗ 우리에만 ${r.ourName} ${won(r.ourAmount)}`);
    for (const r of erpOnlyOurs) console.log(`         ❓ ERP에만 ${r.ourName || r.clientName} ${won(r.erpAmount)}`);
    for (const s of m.corrections) console.log(`         ➖ 수정 ${s.slipNo} ${s.clientName} ${won(s.supplyAmount)}`);
    if (m.amountDiff.length || m.ourOnly.length || erpOnlyOurs.length || m.corrections.length) problems.push(`${t.label} 발행 대사 확인할 것 있음`);
  }

  console.log('');
  if (problems.length) {
    console.log('확인할 것:');
    for (const p of problems) console.log(`  · ${p}`);
  } else console.log('확인할 것 없음.');
  console.log(DRY ? '(비교만 했습니다 — DB 는 그대로입니다)' : '앱에서 💰 수금·미수금 · 📥 ERP 발행내역 대사 화면으로 결과를 볼 수 있습니다.');
}

main().catch((e) => { console.error('실패:', e instanceof Error ? e.message : e); process.exit(1); });
