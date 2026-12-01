// Template ↔ CSV (mở được bằng Excel): mỗi dòng một template, mỗi khoá deviceConfig một cột `cfg.<khoá>`. Hàm thuần, có test.
// Giá trị: chuỗi thường ghi thẳng; số/bool/null/mảng/object ghi dạng JSON; chuỗi trông như JSON (vd "40") ghi kèm nháy kép để nhập lại không đổi kiểu.
import { TEMPLATE_FORMAT, type Parsed, type TemplateEntry, type TemplateFile } from './templateFile';

const FIXED = ['Loại (value)', 'Loại (tên)', 'Tên template', 'Ghi chú', 'Giao thức', 'Phiên bản giao thức', 'Loại cột'] as const;
const PFX = 'cfg.';

const looksJson = (s: string) => { try { JSON.parse(s); return true; } catch { return false; } };
export const cellOf = (v: unknown): string => (typeof v === 'string' ? (v === '' || !looksJson(v) ? v : JSON.stringify(v)) : v === undefined ? '' : JSON.stringify(v));
export const valueOf = (c: string): unknown => (c === '' ? '' : looksJson(c) ? JSON.parse(c) : c);
const q = (s: string) => (/[",\n\r;]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s);

export function toCsv(f: TemplateFile): string {
  const keys = [...new Set(f.templates.flatMap(t => Object.keys(t.deviceConfig)))].sort();
  const head = [...FIXED, ...keys.map(k => PFX + k)];
  const rows = f.templates.map(t => [String(t.type.value), t.type.name, t.name, t.remark, t.protocol?.name ?? '', t.protocol?.version ?? '', t.poleType ?? '', ...keys.map(k => (k in t.deviceConfig ? cellOf(t.deviceConfig[k]) : ''))]);
  return '﻿sep=,\r\n' + [head, ...rows].map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}

/** Đọc CSV (RFC 4180; tự nhận dấu phân cách , ; hoặc tab; bỏ dòng `sep=`). */
export function parseCsv(text: string): string[][] {
  let s = text.replace(/^﻿/, ''); if (/^sep=.\r?\n/.test(s)) s = s.replace(/^sep=.\r?\n/, '');
  const first = s.split(/\r?\n/)[0] ?? '', d = [',', ';', '\t'].map(c => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const out: string[][] = []; let row: string[] = [], cell = '', inQ = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQ) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += ch; }
    else if (ch === '"' && cell === '') inQ = true;
    else if (ch === d) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(c => c !== '')) out.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell); if (row.some(c => c !== '')) out.push(row);
  return out;
}

export function parseTemplateCsv(text: string): Parsed {
  const rows = parseCsv(text); if (rows.length < 2) return { ok: false, reason: 'File CSV trống hoặc chỉ có dòng tiêu đề' };
  const head = rows[0].map(h => h.trim()), col = (n: string) => head.indexOf(n);
  const miss = ['Loại (value)', 'Tên template'].filter(n => col(n) < 0); if (miss.length) return { ok: false, reason: `Thiếu cột: ${miss.join(', ')}` };
  const out: TemplateEntry[] = [];
  for (const [i, r] of rows.slice(1).entries()) {
    const g = (n: string) => (col(n) >= 0 ? (r[col(n)] ?? '').trim() : ''), tv = Number(g('Loại (value)'));
    if (!Number.isFinite(tv) || g('Loại (value)') === '') return { ok: false, reason: `Dòng ${i + 2}: "Loại (value)" phải là số` };
    const cfg: Record<string, unknown> = {};
    head.forEach((h, k) => { if (h.startsWith(PFX) && (r[k] ?? '') !== '') cfg[h.slice(PFX.length)] = valueOf(r[k]); });
    out.push({ name: g('Tên template'), remark: g('Ghi chú'), type: { value: tv, name: g('Loại (tên)') },
      ...(g('Giao thức') ? { protocol: { name: g('Giao thức'), version: g('Phiên bản giao thức') } } : {}), ...(g('Loại cột') ? { poleType: g('Loại cột') } : {}), deviceConfig: cfg });
  }
  return { ok: true, templates: out };
}
export { TEMPLATE_FORMAT };
