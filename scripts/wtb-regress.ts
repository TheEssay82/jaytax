// 전 거래처 다시 돌려 보기 — 정산표 이월 규칙을 고친 뒤, 실제 거래처 파일로 한 번에 다시 돌려 망가진 곳이 없는지 본다(사용자 2026-12-18).
//
//   npm run wtb:regress              검사 — 기준(baseline.json)과 다르면 알리고 실패(종료 코드 1)
//   npm run wtb:regress -- --update  지금 결과를 새 기준으로(고친 결과가 맞다고 확인한 뒤에만)
//   npm run wtb:regress -- 라이언로켓  한 거래처만
//
// 거래처 파일(작년 정산표 + 회사 재무제표)은 저장소에 넣지 않는다 — 회사 자료다. 기본 위치는
//   Dropbox/1_공유폴더/클로드_공유/정산표_회귀검사/ (WTB_REGRESS_DIR 로 바꿀 수 있음). 그 안의 manifest.json:
//   [{ company, fy, mode: 'roll'(작년 정산표 → 중간) | 'half'(같은 해 정산표 → 회사제시만) | 'end'(중간 → 기말), closing, prior, sources[], places[] }]
//   places = 회사별로 고른 「이 줄에 더하기」(wtb_account_map) — 화면과 같게 넘긴다.
//
// 거래처마다 보는 것:
//   ① 회사 자료 — 재무상태표 차대(자산 = 부채 + 자본), 읽은 당기순이익
//   ② 만든 정산표가 올해(fy)로 읽히는지(📑 주석·DSD 관리가 막는 그 검사)
//   ③ 검증표(wtbChecks) — WBS 차대, 회사 BS·PL 과 합계, 이익잉여금 = 당기순이익
//   ④ 받을 줄이 없는 회사 계정(넣을 곳을 물을 것)
//   ⑤ 회사제시 칸에 들어간 값 하나하나 — 기준과 달라진 칸
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { readWorkbook } from '../src/lib/xlsxRead';
import { rollWtb, refreshWtb, readLayout, wtbOutline, netIncomeOf, type WtbPlace } from '../src/lib/wtbRoll';
import { readSourceFile, buildTb, autoMcPairs, type SrcSheet } from '../src/lib/wtbSources';
import { wtbChecks } from '../src/lib/wtbCheck';

interface Entry { company: string; fy: number; mode: 'roll' | 'half' | 'end'; closing: string; prior: string; sources: string[]; places?: WtbPlace[] }
interface Snap {
  year: number | null; bsDiff: number | null; ni: number | null;
  failed: string[]; unmatched: string[]; errs: string[];
  cells: Record<string, number>;
}

const dir = process.env.WTB_REGRESS_DIR ?? path.join(os.homedir(), 'Dropbox/1_공유폴더/클로드_공유/정산표_회귀검사');
const args = process.argv.slice(2);
const update = args.includes('--update');
const only = args.filter((a) => !a.startsWith('--'));
const nfc = (s: string) => s.normalize('NFC');
const won = (n: number) => Math.round(n).toLocaleString('ko-KR');

/** 맥 파일 이름은 NFD 일 수 있다 — 이름이 같은 파일을 찾는다. */
function file(company: string, name: string): string {
  const d = fs.readdirSync(dir).find((x) => nfc(x) === nfc(company));
  if (!d) throw new Error(`폴더 없음: ${company}`);
  const f = fs.readdirSync(path.join(dir, d)).find((x) => nfc(x) === nfc(name));
  if (!f) throw new Error(`파일 없음: ${company}/${name}`);
  return path.join(dir, d, f);
}

function runOne(e: Entry): Snap {
  const errs: string[] = [];
  const priorBytes = new Uint8Array(fs.readFileSync(file(e.company, e.prior)));
  const srcs: SrcSheet[] = [];
  for (const s of e.sources) {
    if (/\.xls$/i.test(s)) { errs.push(`${s}: 옛 엑셀(.xls)`); continue; }
    srcs.push(...readSourceFile(s, new Uint8Array(fs.readFileSync(file(e.company, s)))));
  }
  const built = buildTb(srcs);
  errs.push(...built.errs);
  const tb = built.tb;
  // ① 회사 자료 — 화면의 「차대」와 같은 셈(시산표면 시산표 줄, 아니면 재무상태표 줄의 합이 0).
  const bsLines = tb.filter((t) => !t.subtotal && (built.hasTb ? t.src === 'TB' : t.src === 'BS'));
  const bsDiff = bsLines.length ? Math.round(bsLines.reduce((a, t) => a + t.bal, 0)) : null;
  const ni = tb.some((t) => t.section === '손익') ? Math.round(netIncomeOf(tb)) : null;

  const outline = wtbOutline(priorBytes);
  const pair = autoMcPairs(priorBytes, srcs, outline.tables.filter((t) => t.kind === 'MC'));
  const opts = {
    closing: e.closing, yearEnd: `${e.fy}-12-31`, prevEnd: `${e.fy - 1}-12-31`, tb,
    pair: Object.fromEntries(Object.entries(pair).map(([t, k]) => [t, `MC:${k}`])),
    clearAdj: e.mode === 'half', place: e.places ?? [],
  };
  const run = e.mode === 'roll' ? rollWtb : refreshWtb;
  const out = run(priorBytes, opts, unzipSync as never, (f) => zipSync(f as never));
  const book = readWorkbook(out.bytes);
  // ② 올해로 읽히나 — 주석·DSD 관리와 같은 셈(WBS 먼저).
  const lays = book.map((sh) => readLayout(sh)).filter((x) => x != null);
  const year = lays.find((x) => x.kind === 'BS')?.curYear ?? lays[0]?.curYear ?? null;
  // ③ 검증표
  const failed: string[] = [];
  try {
    for (const c of wtbChecks(book, tb, e.fy - 1).checks) if (c.ok === false) failed.push(`${c.group} ${c.label}: 정산표 ${c.ours == null ? '—' : won(c.ours)} ↔ ${c.basis} ${c.theirs == null ? '—' : won(c.theirs)}`);
  } catch (x) { errs.push(`검증표: ${x instanceof Error ? x.message : x}`); }
  const unmatched = out.report.unmatched.filter((u) => !u.subtotal).map((u) => `${u.sheet}:${u.name}`).sort();
  const cells: Record<string, number> = {};
  for (const f of out.report.filled) cells[`${f.sheet}!${f.row} ${f.label}`] = Math.round(f.value);
  return { year, bsDiff, ni, failed, unmatched, errs, cells };
}

function compare(a: Snap, b: Snap): string[] {
  const d: string[] = [];
  if (a.year !== b.year) d.push(`읽힌 해 ${a.year} → ${b.year}`);
  if (a.bsDiff !== b.bsDiff) d.push(`회사 BS 차대 차이 ${a.bsDiff} → ${b.bsDiff}`);
  if (a.ni !== b.ni) d.push(`회사 당기순이익 ${a.ni == null ? '—' : won(a.ni)} → ${b.ni == null ? '—' : won(b.ni)}`);
  for (const x of b.failed) if (!a.failed.includes(x)) d.push(`검증 새로 어긋남 — ${x}`);
  for (const x of a.failed) if (!b.failed.includes(x)) d.push(`검증 이제 맞음 — ${x}`);
  for (const x of b.unmatched) if (!a.unmatched.includes(x)) d.push(`받을 줄 없음(새로) — ${x}`);
  for (const x of a.unmatched) if (!b.unmatched.includes(x)) d.push(`받을 줄 없음(없어짐) — ${x}`);
  const keys = new Set([...Object.keys(a.cells), ...Object.keys(b.cells)]);
  let n = 0;
  for (const k of [...keys].sort()) {
    if (a.cells[k] === b.cells[k]) continue;
    if (n++ < 15) d.push(`칸 ${k}: ${a.cells[k] == null ? '없음' : won(a.cells[k])} → ${b.cells[k] == null ? '없음' : won(b.cells[k])}`);
  }
  if (n > 15) d.push(`… 칸 ${n - 15}곳 더 달라짐`);
  return d;
}

const manifest: Entry[] = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const basePath = path.join(dir, 'baseline.json');
const base: Record<string, Snap> = fs.existsSync(basePath) ? JSON.parse(fs.readFileSync(basePath, 'utf8')) : {};
const next: Record<string, Snap> = { ...base };
let bad = 0;
for (const e of manifest) {
  if (only.length && !only.some((o) => nfc(e.company).includes(nfc(o)))) continue;
  let s: Snap;
  try { s = runOne(e); } catch (x) {
    bad++; console.log(`✖ ${e.company} — 돌리지 못함: ${x instanceof Error ? x.message : x}`); continue;
  }
  next[e.company] = s;
  // 기준과 상관없이 늘 봐야 하는 것 — 올해로 안 읽힘 · 회사 자료 차대가 안 맞음 · 읽기 오류.
  const hard: string[] = [];
  if (s.year !== e.fy) hard.push(`정산표가 ${s.year ?? '?'}년으로 읽힘(올해 ${e.fy})`);
  if (s.bsDiff != null && Math.abs(s.bsDiff) >= 1) hard.push(`회사 재무상태표 차대가 ${won(s.bsDiff)} 어긋나게 읽힘`);
  hard.push(...s.errs);
  const prev = base[e.company];
  const diff = prev && !update ? compare(prev, s) : [];
  const head = `${e.company}(${e.mode === 'roll' ? '중간 이월' : e.mode === 'half' ? '같은 해' : '기말 갱신'} ${e.closing})`;
  const sum = `칸 ${Object.keys(s.cells).length} · 받을 줄 없음 ${s.unmatched.length} · 검증 어긋남 ${s.failed.length}`;
  if (!hard.length && !diff.length) { console.log(`✔ ${head} — ${sum}${prev || update ? '' : ' (기준 없음 — --update 로 남기세요)'}`); continue; }
  if (hard.length || diff.length) bad++;
  console.log(`✖ ${head} — ${sum}`);
  for (const h of hard) console.log(`    ⚠ ${h}`);
  for (const d of diff) console.log(`    · ${d}`);
}
if (update) {
  fs.writeFileSync(basePath, JSON.stringify(next, null, 1));
  console.log(`\n기준을 새로 남겼습니다 — ${basePath}`);
} else if (bad) {
  console.log(`\n${bad}곳이 기준과 다르거나 문제가 있습니다. 고친 결과가 맞으면: npm run wtb:regress -- --update`);
  process.exitCode = 1;
} else console.log('\n전 거래처 기준과 같습니다.');
