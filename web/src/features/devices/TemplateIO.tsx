import { useRef, useState } from 'react';
import { listTypeProtocols, modelProtocols, sendModelCreate, type ModelProto } from '../../adapters/fonda';
import type { PoleType } from '../../adapters/fonda/mappers';
import type { DeviceModel, DeviceType } from '../../core/types';
import { checks } from './ModelWrite';
import { buildExport, parseTemplateFile, planImport, type PlanRow } from './templateFile';
import { parseTemplateCsv, toCsv } from './templateCsv';

// Xuất / nhập template ra file JSON riêng (Fonda không có chức năng này cho template). Nhập: xem trước từng dòng, tick xác nhận, gửi lần lượt từng `deviceModel/saveNew`.
const save = (name: string, text: string, mime = 'application/json') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };

export default function TemplateIO({ pid, types, models, poleTypes, onChanged }: { pid: string; types: DeviceType[]; models: DeviceModel[]; poleTypes: PoleType[]; onChanged: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [rows, setRows] = useState<PlanRow[] | null>(null);
  const [ok, setOk] = useState(false), [res, setRes] = useState<Record<number, string>>({}), [done, setDone] = useState(false);

  async function doExport(csv = false) {
    setBusy(true); setMsg('');
    try {
      const items: Array<{ model: DeviceModel; type?: DeviceType; proto?: ModelProto }> = [];
      for (const t of types) {
        const ms = models.filter(m => m.typeId === t.id); if (!ms.length) continue;
        const protos = await modelProtocols(pid, t.id).catch(() => new Map<string, ModelProto>());
        for (const m of ms) items.push({ model: m, type: t, proto: protos.get(m.id) });
      }
      const f = buildExport(items, poleTypes);
      const day = new Date().toISOString().slice(0, 10);
      if (csv) save(`templates-${day}.csv`, toCsv(f), 'text/csv;charset=utf-8'); else save(`templates-${day}.json`, JSON.stringify(f, null, 2));
      setMsg(`Đã xuất ${f.templates.length} template (bỏ model dựng sẵn của hệ thống).`);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }

  async function onFile(f?: File) {
    if (!f) return; setMsg(''); setBusy(true); setRes({}); setDone(false); setOk(false);
    try {
      const txt = await f.text(), p = /\.csv$/i.test(f.name) ? parseTemplateCsv(txt) : parseTemplateFile(txt); if (!p.ok) { setMsg(p.reason); return; }
      const protos = new Map<string, ModelProto[]>();
      for (const v of new Set(p.templates.map(t => t.type.value))) {
        const t = types.find(x => x.value === v); if (!t) continue;
        const m = new Map<string, ModelProto>(); for (const x of await listTypeProtocols(pid, t.id).catch(() => [])) m.set(x.id, x);
        for (const x of (await modelProtocols(pid, t.id).catch(() => new Map<string, ModelProto>())).values()) if (x.id && x.value >= 0) m.set(x.id, x);
        protos.set(t.id, [...m.values()]);
      }
      const existing = new Map<string, Set<string>>(); for (const m of models) (existing.get(m.typeId) ?? existing.set(m.typeId, new Set()).get(m.typeId)!).add(m.name.trim().toLowerCase());
      const plan = planImport(p.templates, { projectId: pid, types, existing, protos, poleTypes });
      // kiểm tra như form thêm template
      setRows(plan.map(r => {
        if (r.status !== 'ok' || !r.config || r.typeValue == null) return r;
        const pr = r.proto ? { ...r.proto, systemConfig: 0, remark: '' } : undefined;
        const errs = checks(r.typeValue, r.entry.name, r.config, pr, { pid, dicts: {}, poleTypes, protoOpts: protos.get(r.typeId!) ?? [] });
        return errs.length ? { ...r, status: 'error' as const, reason: errs.join('; '), body: undefined } : r;
      }));
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  }

  const todo = (rows ?? []).filter(r => r.status === 'ok');
  async function run() {
    setBusy(true);
    for (const [i, r] of (rows ?? []).entries()) {
      if (r.status !== 'ok' || !r.body) continue;
      try { await sendModelCreate(pid, r.body); setRes(x => ({ ...x, [i]: 'Đã thêm' })); } catch (e) { setRes(x => ({ ...x, [i]: `Lỗi: ${(e as Error).message}` })); }
    }
    setBusy(false); setDone(true);
  }
  const close = () => { const changed = done; setRows(null); if (changed) onChanged(); };

  return (<>
    <button className="b" style={{ marginLeft: 8 }} disabled={busy || !pid} onClick={() => void doExport()}>⬇ Xuất JSON</button>
    <button className="b" style={{ marginLeft: 8 }} disabled={busy || !pid} title="Mở được bằng Excel: mỗi dòng một template, mỗi thông số một cột" onClick={() => void doExport(true)}>⬇ Xuất CSV (Excel)</button>
    <button className="b" style={{ marginLeft: 8 }} disabled={busy || !pid} onClick={() => file.current?.click()}>⬆ Nhập JSON / CSV…</button>
    <input ref={file} type="file" accept=".json,.csv,application/json,text/csv" style={{ display: 'none' }} onChange={e => void onFile(e.target.files?.[0])} />
    {msg && <div className="err" style={{ marginTop: 8 }}>{msg}</div>}
    {rows && <div style={{ position: 'fixed', inset: 0, background: '#000a', zIndex: 3000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 12, padding: 20, width: 720, maxWidth: '100%', maxHeight: '90vh', overflow: 'auto' }}>
        <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>Nhập template từ file</h2>
        <p className="sub" style={{ margin: '0 0 8px' }}>{todo.length}/{rows.length} template hợp lệ sẽ được thêm (mỗi cái một <code>POST deviceModel/saveNew</code>). Trùng tên bị bỏ qua. ⚠ Ghi thật lên Fonda.</p>
        <table><thead><tr><th>#</th><th>Tên</th><th>Loại</th><th>Kết quả</th></tr></thead><tbody>
          {rows.map((r, i) => <tr key={i}><td>{i + 1}</td><td>{r.entry.name}</td><td>{r.entry.type.name || r.entry.type.value}</td>
            <td style={{ color: res[i]?.startsWith('Lỗi') || r.status === 'error' ? 'var(--bad)' : undefined }}>{res[i] ?? (r.status === 'ok' ? 'Sẽ thêm' : r.reason)}</td></tr>)}
        </tbody></table>
        {!done && todo.length > 0 && <label style={{ display: 'block', margin: '12px 0' }}><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} /> Tôi đã xem danh sách và muốn thêm {todo.length} template</label>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
          {!done && <button disabled={!ok || busy || !todo.length} onClick={() => void run()}>{busy ? 'Đang gửi…' : `Thêm ${todo.length} template`}</button>}
          <button className="b" disabled={busy} onClick={close}>{done ? 'Đóng' : 'Huỷ'}</button>
        </div>
      </div>
    </div>}
  </>);
}
