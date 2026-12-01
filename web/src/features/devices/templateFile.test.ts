import { describe, expect, it } from 'vitest';
import { buildExport, parseTemplateFile, planImport, type PlanCtx } from './templateFile';

const type = { id: 'T6', name: 'Lamp Pole', value: 6 };
const model = { id: 'm1', name: 'Cột A', typeId: 'T6', config: { poleTypeId: 'p1', poleType: 3, poleArmType: 2 } };
describe('templateFile', () => {
  it('xuất theo tên loại cột, bỏ model dựng sẵn', () => {
    const f = buildExport([{ model, type, proto: undefined }, { model: { ...model, id: 'm2', name: 'Sys' }, type, proto: { id: '', value: -1, name: '', version: '', systemConfig: 3 } }], [{ id: 'p1', name: 'Ordinary' }], new Date(0));
    expect(f.templates).toHaveLength(1); expect(f.templates[0].poleType).toBe('Ordinary'); expect(f.exportedAt).toBe('1970-01-01T00:00:00.000Z');
  });
  it('đọc lại đúng và từ chối file lạ', () => {
    const f = buildExport([{ model, type }], [{ id: 'p1', name: 'Ordinary' }]);
    const r = parseTemplateFile(JSON.stringify(f)); expect(r.ok && r.templates[0].name).toBe('Cột A');
    expect(parseTemplateFile('{"a":1}').ok).toBe(false); expect(parseTemplateFile('xx').ok).toBe(false);
    expect(parseTemplateFile(JSON.stringify({ format: 'slcp-templates', version: 1, templates: [{ name: 'x' }] })).ok).toBe(false);
  });
  const ctx = (o: Partial<PlanCtx> = {}): PlanCtx => ({ projectId: 'P2', types: [{ id: 'X6', name: 'Lamp Pole', value: 6 }, { id: 'X3', name: 'Gateway', value: 3 }], existing: new Map(), protos: new Map([['X3', [{ id: 'g1', value: 12, name: 'Gateway', version: 'SDMP' }]]]), poleTypes: [{ id: 'q9', name: 'Ordinary', value: 3 }], ...o });
  it('đổi poleTypeId theo tên ở dự án đích và dựng body', () => {
    const [r] = planImport([{ name: 'Cột A', remark: '', type: { value: 6, name: '' }, poleType: 'Ordinary', deviceConfig: { poleTypeId: 'p1' } }], ctx());
    expect(r.status).toBe('ok'); expect(r.body?.deviceTypeId).toBe('X6'); expect((r.body?.deviceConfig as Record<string, unknown>).poleTypeId).toBe('q9'); expect(r.body?.projectId).toBe('P2');
  });
  it('báo lỗi: thiếu loại, loại cột, giao thức; bỏ qua trùng tên', () => {
    const e = (n: string, v: number, extra = {}) => ({ name: n, remark: '', type: { value: v, name: 'x' }, deviceConfig: {}, ...extra });
    const rows = planImport([e('a', 99), e('b', 6, { poleType: 'Lạ' }), e('c', 3, { protocol: { name: 'Gateway', version: 'KHÁC' } }), e('d', 3, { protocol: { name: 'Gateway', version: 'SDMP' } }), e('d', 3, { protocol: { name: 'Gateway', version: 'SDMP' } }), e('e', 6)], ctx({ existing: new Map([['X6', new Set(['e'])]]) }));
    expect(rows.map(r => r.status)).toEqual(['error', 'error', 'error', 'ok', 'dup', 'dup']);
    expect(rows[3].body?.protocolId).toBe('g1');
  });
});
