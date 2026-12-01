import { describe, expect, it } from 'vitest';
import { parseCsv, parseTemplateCsv, toCsv } from './templateCsv';
import type { TemplateFile } from './templateFile';

const f: TemplateFile = { format: 'slcp-templates', version: 1, exportedAt: '', templates: [
  { name: 'Đèn "A", 40W', remark: 'dòng 1\ndòng 2', type: { value: 5, name: 'Lamps' }, deviceConfig: { lampPower: '40', nominalPower: 40, powerProtocol: 1, functionList: [1, 2], note: 'xin chào', flag: true, none: null, empty: '' } },
  { name: 'Cột', remark: '', type: { value: 6, name: 'Lamp Pole' }, poleType: 'Ordinary', protocol: { name: 'RF', version: 'F2' }, deviceConfig: { poleArmType: 2 } },
] };
describe('templateCsv', () => {
  it('vòng xuất → nhập giữ nguyên kiểu và ký tự đặc biệt', () => {
    const r = parseTemplateCsv(toCsv(f)); expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.templates[0]).toMatchObject({ name: 'Đèn "A", 40W', remark: 'dòng 1\ndòng 2' });
    expect(r.templates[0].deviceConfig).toMatchObject({ lampPower: '40', nominalPower: 40, powerProtocol: 1, functionList: [1, 2], note: 'xin chào', flag: true, none: null });
    expect(r.templates[1]).toMatchObject({ poleType: 'Ordinary', protocol: { name: 'RF', version: 'F2' }, deviceConfig: { poleArmType: 2 } });
    expect('lampPower' in r.templates[1].deviceConfig).toBe(false);
  });
  it('mở bằng Excel: BOM + sep=, và nhận dấu ;', () => {
    expect(toCsv(f).startsWith('﻿sep=,')).toBe(true);
    expect(parseCsv('a;b\r\n1;"x;y"\r\n')).toEqual([['a', 'b'], ['1', 'x;y']]);
  });
  it('lỗi rõ ràng', () => {
    expect(parseTemplateCsv('a,b\n').ok).toBe(false);
    expect(parseTemplateCsv('Loại (value),Tên template\nabc,X\n').ok).toBe(false);
    expect(parseTemplateCsv('Tên template\nX\n').ok).toBe(false);
  });
});
