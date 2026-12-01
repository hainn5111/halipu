// Xuất/nhập template (model) ra file JSON của riêng mình — Fonda không có import/export cho template (docs/15). Hàm thuần, có test.
// Khoá nối giữa các dự án là TÊN (loại, giao thức, loại cột), không dùng id vì id khác nhau mỗi dự án.
import { modelCloneBody, modelNameError, type ProtoIn } from '../../adapters/fonda/writeBodies';
import type { DeviceModel, DeviceType } from '../../core/types';

export const TEMPLATE_FORMAT = 'slcp-templates';
export interface TemplateEntry {
  name: string; remark: string;
  type: { value: number; name: string };
  protocol?: { name: string; version: string };
  /** Tên loại cột (chỉ Lamp Pole): `poleTypeId` khác nhau giữa các dự án nên xuất theo tên */
  poleType?: string;
  deviceConfig: Record<string, unknown>;
}
export interface TemplateFile { format: typeof TEMPLATE_FORMAT; version: 1; exportedAt: string; templates: TemplateEntry[] }
type Proto = ProtoIn & { remark?: string; systemConfig?: number };

export function buildExport(items: Array<{ model: DeviceModel; type?: DeviceType; proto?: Proto }>, poleTypes: Array<{ id: string; name: string }>, now = new Date()): TemplateFile {
  const templates = items.filter(i => i.type && !((i.proto?.systemConfig ?? 0) > 0)).map(({ model, type, proto }): TemplateEntry => {
    const pid = model.config.poleTypeId == null ? '' : String(model.config.poleTypeId);
    const pt = pid ? poleTypes.find(p => p.id === pid)?.name : undefined;
    return { name: model.name, remark: proto?.remark ?? '', type: { value: type!.value, name: type!.name },
      ...(proto && proto.value >= 0 && proto.name ? { protocol: { name: proto.name, version: proto.version } } : {}),
      ...(pt ? { poleType: pt } : {}), deviceConfig: model.config };
  });
  return { format: TEMPLATE_FORMAT, version: 1, exportedAt: now.toISOString(), templates };
}

export type Parsed = { ok: true; templates: TemplateEntry[] } | { ok: false; reason: string };
export function parseTemplateFile(text: string): Parsed {
  let v: unknown; try { v = JSON.parse(text); } catch { return { ok: false, reason: 'Không phải JSON hợp lệ' }; }
  const f = v as Partial<TemplateFile> | null;
  if (!f || f.format !== TEMPLATE_FORMAT) return { ok: false, reason: `Không phải file template của công cụ này (thiếu format "${TEMPLATE_FORMAT}")` };
  if (f.version !== 1) return { ok: false, reason: `Phiên bản file ${String(f.version)} chưa hỗ trợ` };
  if (!Array.isArray(f.templates)) return { ok: false, reason: 'Thiếu danh sách templates' };
  const out: TemplateEntry[] = [];
  for (const [i, t] of f.templates.entries()) {
    const e = t as Partial<TemplateEntry> | null;
    if (!e || typeof e.name !== 'string' || !e.type || typeof e.type.value !== 'number' || !e.deviceConfig || typeof e.deviceConfig !== 'object' || Array.isArray(e.deviceConfig)) return { ok: false, reason: `Template #${i + 1} thiếu name / type.value / deviceConfig` };
    out.push({ name: e.name, remark: typeof e.remark === 'string' ? e.remark : '', type: { value: e.type.value, name: String(e.type.name ?? '') }, ...(e.protocol && typeof e.protocol.name === 'string' ? { protocol: { name: e.protocol.name, version: String(e.protocol.version ?? '') } } : {}),
      ...(typeof e.poleType === 'string' && e.poleType ? { poleType: e.poleType } : {}), deviceConfig: e.deviceConfig as Record<string, unknown> });
  }
  return { ok: true, templates: out };
}

export interface PlanCtx {
  projectId: string; types: DeviceType[];
  /** tên (viết thường) các template đã có, theo typeId */
  existing: Map<string, Set<string>>;
  /** giao thức chọn được theo typeId */
  protos: Map<string, ProtoIn[]>;
  poleTypes: Array<{ id: string; name: string; value?: number }>;
}
export interface PlanRow { entry: TemplateEntry; status: 'ok' | 'dup' | 'error'; reason: string; typeId?: string; typeValue?: number; proto?: ProtoIn; config?: Record<string, unknown>; body?: Record<string, unknown> }

export function planImport(entries: TemplateEntry[], ctx: PlanCtx): PlanRow[] {
  const seen = new Map<string, Set<string>>();
  return entries.map((entry): PlanRow => {
    const type = ctx.types.find(t => t.value === entry.type.value);
    if (!type) return { entry, status: 'error', reason: `Dự án đích không có loại thiết bị ${entry.type.name || entry.type.value}` };
    const key = entry.name.trim().toLowerCase(), used = seen.get(type.id) ?? new Set<string>(); seen.set(type.id, used);
    if (ctx.existing.get(type.id)?.has(key) || used.has(key)) return { entry, status: 'dup', reason: 'Đã có template trùng tên — bỏ qua', typeId: type.id, typeValue: type.value };
    used.add(key);
    let proto: ProtoIn | undefined;
    if (entry.protocol) {
      proto = ctx.protos.get(type.id)?.find(p => p.name === entry.protocol!.name && p.version === entry.protocol!.version);
      if (!proto) return { entry, status: 'error', reason: `Loại này ở dự án đích không có giao thức ${entry.protocol.name} ${entry.protocol.version}`.trim(), typeId: type.id, typeValue: type.value };
    }
    const config = { ...entry.deviceConfig };
    if (entry.poleType) {
      const pt = ctx.poleTypes.find(p => p.name === entry.poleType);
      if (!pt) return { entry, status: 'error', reason: `Dự án đích không có loại cột "${entry.poleType}"`, typeId: type.id, typeValue: type.value };
      config.poleTypeId = pt.id; if (pt.value != null) config.poleType = pt.value;
    }
    const bad = modelNameError(entry.name, config);
    if (bad) return { entry, status: 'error', reason: bad, typeId: type.id, typeValue: type.value };
    return { entry, status: 'ok', reason: '', typeId: type.id, typeValue: type.value, proto, config, body: modelCloneBody({ typeId: type.id, typeValue: type.value, config, protocol: proto }, entry.name.trim(), ctx.projectId, entry.remark) };
  });
}
