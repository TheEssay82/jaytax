// 일반조서 판 도장 — 판을 만들 때 워크북 안(사용자 지정 문서 속성 docProps/custom.xml)에 「어느 작업 건의 몇 판」인지 적어 둔다.
//
// 사용자 2026-12-05(팀원 UI 점검 ①): v4 를 엑셀로 고치는 사이 v5(계획단계 맞추기 등)가 생겼는데 고친 v4 를 올리면
// v5 에서 바뀐 것이 말없이 빠진다. 엑셀은 저장할 때 사용자 지정 속성을 그대로 두므로(파일 › 정보 › 속성 › 고급 › 사용자 지정),
// 올리는 파일의 도장을 읽으면 「v4 에서 받은 파일」임을 알 수 있다. 도장이 없는 옛 파일은 경고하지 않는다.
import { strFromU8, strToU8 } from 'fflate';
import { unzip, zip } from './xlsxTransplant';

export const STAMP_NAME = 'JAYTAX_GWP';
const FMTID = '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}';
const CT = 'application/vnd.openxmlformats-officedocument.custom-properties+xml';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties';

export interface Stamp { engagementId: string; version: number }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 도장 읽기 — 없거나 모양이 다르면 null. */
export function readStamp(bytes: Uint8Array): Stamp | null {
  let files: Record<string, Uint8Array>;
  try { files = unzip(bytes); } catch { return null; }
  const x = files['docProps/custom.xml'];
  if (!x) return null;
  const xml = strFromU8(x);
  const m = new RegExp(`<property[^>]*name="${STAMP_NAME}"[^>]*>\\s*<vt:lpwstr>([^<]*)</vt:lpwstr>`).exec(xml);
  const v = m && /^(.+):v(\d+)$/.exec(m[1]);
  return v ? { engagementId: v[1], version: Number(v[2]) } : null;
}

/** 도장 찍기 — 있던 도장은 바꾸고, 다른 사용자 지정 속성은 그대로 둔다. */
export function stampFiles(files: Record<string, Uint8Array>, s: Stamp): void {
  const value = `<vt:lpwstr>${esc(`${s.engagementId}:v${s.version}`)}</vt:lpwstr>`;
  const prop = (pid: number) => `<property fmtid="${FMTID}" pid="${pid}" name="${STAMP_NAME}">${value}</property>`;
  const cur = files['docProps/custom.xml'];
  if (cur) {
    let xml = strFromU8(cur);
    const re = new RegExp(`(<property[^>]*name="${STAMP_NAME}"[^>]*>)[\\s\\S]*?(</property>)`);
    if (re.test(xml)) {
      xml = xml.replace(re, `$1${value}$2`);
    } else {
      const pids = [...xml.matchAll(/pid="(\d+)"/g)].map((m) => Number(m[1]));
      const next = Math.max(1, ...pids) + 1;
      xml = /<\/Properties>/.test(xml)
        ? xml.replace('</Properties>', `${prop(next)}</Properties>`)
        : xml.replace(/<Properties([^>]*)\/>/, `<Properties$1>${prop(next)}</Properties>`);
    }
    files['docProps/custom.xml'] = strToU8(xml);
    return;
  }
  files['docProps/custom.xml'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
    + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" '
    + 'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' + prop(2) + '</Properties>');
  const ct = files['[Content_Types].xml'];
  if (ct) {
    const xml = strFromU8(ct);
    if (!/PartName="\/docProps\/custom\.xml"/.test(xml)) {
      files['[Content_Types].xml'] = strToU8(xml.replace('</Types>', `<Override PartName="/docProps/custom.xml" ContentType="${CT}"/></Types>`));
    }
  }
  const rels = files['_rels/.rels'];
  if (rels) {
    const xml = strFromU8(rels);
    if (!xml.includes(REL)) {
      const ids = [...xml.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]));
      const id = `rId${Math.max(0, ...ids) + 1}`;
      files['_rels/.rels'] = strToU8(xml.replace('</Relationships>', `<Relationship Id="${id}" Type="${REL}" Target="docProps/custom.xml"/></Relationships>`));
    }
  }
}

/** 바이트에 도장 — 엑셀(ZIP)이 아니면 그대로 돌려준다. */
export function stampBook(bytes: Uint8Array, s: Stamp): Uint8Array {
  let files: Record<string, Uint8Array>;
  try { files = unzip(bytes); } catch { return bytes; }
  stampFiles(files, s);
  return zip(files);
}

/** 내려받는 파일 이름에 판 번호 — 「…_1차확정.xlsx」 → 「…_1차확정_v5.xlsx」(이미 붙은 _v○ 는 바꾼다). */
export function versionedName(name: string, version: number): string {
  const m = /^(.*?)(?:_v\d+)?(\.xlsx)$/i.exec(name);
  return m ? `${m[1]}_v${version}${m[2]}` : `${name}_v${version}`;
}

/** 올리는 파일이 옛 판에서 받은 것인가 — 경고 문구(없으면 null). */
export function staleWarning(stamp: Stamp | null, engagementId: string, latest: { version: number } | null,
  books: { version: number; memo: string | null; kind: string }[]): string | null {
  if (!stamp || !latest) return null;
  if (stamp.engagementId !== engagementId) {
    return `이 파일은 다른 작업 건(다른 해 또는 다른 회사)의 v${stamp.version}에서 내려받은 파일입니다.\n이 회사·이 해 조서가 맞는지 확인하세요.`;
  }
  if (stamp.version >= latest.version) return null;
  const after = books.filter((b) => b.version > stamp.version).sort((a, b) => a.version - b.version)
    .map((b) => `  · v${b.version} ${b.kind}${b.memo ? ` — ${b.memo.slice(0, 60)}` : ''}`);
  return `이 파일은 v${stamp.version}에서 내려받은 것인데, 지금 판은 v${latest.version}입니다.\n`
    + `그 뒤에 생긴 판:\n${after.join('\n')}\n\n`
    + `이대로 올리면 위 판에서 바뀐 내용이 빠집니다. 보통은 [판 기록]에서 v${latest.version}을 내려받아 거기에 고쳐야 합니다.\n그래도 올릴까요?`;
}
