import { useEffect, useRef, useState } from 'react';
import { listModels, poleLinks, rtuLcus } from '../../adapters/fonda';
import type { DeviceItem, PoleLinks } from '../../core/types';
import type { MapDevice, MapKind } from './mapDevices';
import RtuOps from './RtuOps';

// Khung thông tin (chỉ ĐỌC, không có lệnh điều khiển) cho cột đèn / RTU được bấm trên bản đồ.
// Cột: thông tin cột + những gì đang gắn trên cột (LCU/đèn theo kênh, thiết bị khác). RTU: thông tin thiết bị + toàn bộ trường API.
const show = (v: unknown) => (v === undefined || v === null || v === '' ? '–' : typeof v === 'object' ? JSON.stringify(v) : String(v));

// Bộ nhớ đệm theo phiên: bấm lại cột/RTU đã xem thì hiện ngay, không gọi lại API (hết hạn sau 10 phút; lỗi không được nhớ).
const TTL = 10 * 60 * 1000;
const memo = new Map<string, { t: number; v: unknown }>();
const fromMemo = <T,>(k: string): T | undefined => { const e = memo.get(k); return e && Date.now() - e.t < TTL ? (e.v as T) : undefined; };
const toMemo = (k: string, v: unknown) => { memo.set(k, { t: Date.now(), v }); };
const modelNames = new Map<string, Promise<Map<string, string>>>();   // tên model theo dự án: đọc 1 lần cho mọi cột
const namesOf = (pid: string) => { let p = modelNames.get(pid); if (!p) { p = listModels(pid).then(ms => new Map(ms.map(m => [m.id, m.name]))); p.catch(() => modelNames.delete(pid)); modelNames.set(pid, p); } return p; };

export default function DevicePanel({ d, kind, onClose, onPickLcu, onLcus }: { d: MapDevice; kind: MapKind; onClose: () => void; onPickLcu?: (l: DeviceItem) => void; onLcus?: (l: DeviceItem[]) => void }) {
  const [links, setLinks] = useState<PoleLinks | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [rawOpen, setRawOpen] = useState(false);
  const lastTick = useRef(0);
  const [tick, setTick] = useState(0);   // tăng khi bấm Làm mới → chạy lại effect, bỏ qua bộ nhớ đệm
  const [lcus, setLcus] = useState<DeviceItem[] | null>(null), [lcuErr, setLcuErr] = useState('');

  useEffect(() => {
    setLinks(null); setErr(''); setRawOpen(false); setLcus(null); setLcuErr(''); onLcus?.([]);
    const key = `${kind}:${d.pid}:${d.id}`;
    if (tick > 0 && lastTick.current !== tick) { memo.delete(key); lastTick.current = tick; }
    if (kind === 'rtu') {
      const hit = fromMemo<DeviceItem[]>(key); if (hit) { setLcus(hit); onLcus?.(hit); return; }
      let live = true;
      rtuLcus(d.pid, d.id).then(r => { toMemo(key, r); if (live) { setLcus(r); onLcus?.(r); } }).catch(e => { if (live) setLcuErr((e as Error).message); });
      return () => { live = false; };
    }
    const hit = fromMemo<PoleLinks>(key); if (hit) { setLinks(hit); return; }
    let live = true; setBusy(true);
    (async () => {
      const ms = await namesOf(d.pid);
      const r = await poleLinks(d.pid, d.id, id => ms.get(id) || id);
      toMemo(key, r);
      if (live) setLinks(r);
    })().catch(e => { if (live) setErr((e as Error).message); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [d.id, d.pid, kind, tick]);   // eslint-disable-line react-hooks/exhaustive-deps

  const rows: Array<[string, unknown]> = [['Loại', kind === 'pole' ? 'Cột đèn' : 'RTU'], ['Mã', d.code], ['Model', d.model], ['Trạng thái (mã thô)', d.status], ['Địa chỉ', d.address], ['Toạ độ', `${d.lat.toFixed(5)}, ${d.lng.toFixed(5)}`]];
  return (
    <aside className="drawer">
      <button className="x" onClick={onClose}>✕</button>
      <button className="x" style={{ marginRight: 6 }} onClick={() => setTick(t => t + 1)} title="Bỏ bộ nhớ đệm và tải lại dữ liệu của mục này" disabled={busy || (kind === 'rtu' && !lcus && !lcuErr)}>↻ Làm mới</button>
      <h2>{d.name || d.uid || d.id}</h2>
      <h3>Thông tin</h3>
      <table className="kv"><tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td>{show(v)}</td></tr>)}</tbody></table>
      {kind === 'pole' && <>
        <h3>Đèn trên cột</h3>
        {busy && <div className="res">Waiting....</div>}
        {err && <div className="res bad">{err}</div>}
        {links && !links.groups.length && !links.others.length && <div className="res">Cột chưa gắn thiết bị nào.</div>}
        {links?.groups.map((g, i) => {
          const lamps = g.lcuLamps?.length ? g.lcuLamps : g.lamps.filter(l => l.checked);
          return <div key={i} style={{ marginBottom: 10 }}>
            {lamps.length ? lamps.map((l, j) => <div key={j}><b>Đèn {l.channel}:</b> {l.name || l.id}{l.model ? ` · ${l.model}` : ''}</div>) : <div className="res">(chưa có đèn)</div>}
            {g.lcu && <div className="res">LCU: {g.lcu.uid || g.lcu.id}{g.lcu.model ? ` · ${g.lcu.model}` : ''}{g.lcu.slots ? ` · ${g.lcu.slots} đèn tối đa` : ''}</div>}
          </div>;
        })}
        {links?.others.map(o => <div key={o.kind} className="res"><b>{o.kind}:</b> {o.items.map(x => x.name).join(', ')}</div>)}
      </>}
      {kind === 'rtu' && <RtuOps d={d} tick={tick} />}
      {kind === 'rtu' && <>
        <h3>LCU thuộc RTU{lcus ? ` (${lcus.length})` : ''}</h3>
        {!lcus && !lcuErr && <div className="res">Waiting....</div>}
        {lcuErr && <div className="res bad">{lcuErr}</div>}
        {lcus && !lcus.length && <div className="res">RTU chưa có LCU nào.</div>}
        <div className="scroll" style={{ maxHeight: 260 }}>{lcus?.map(l => (
          <div key={l.id || l.uid} className="it" onClick={() => onPickLcu?.(l)} title="Mở khung LCU trên bản đồ">
            <b>{l.name || l.uid}</b><small>{l.uid}{l.model ? ` · ${l.model}` : ''}{l.lat === undefined ? ' · chưa có toạ độ' : ''}</small>
          </div>
        ))}</div>
      </>}
      <h3>Dữ liệu gốc</h3>
      <div className="c"><button className="b" onClick={() => setRawOpen(o => !o)}>{rawOpen ? '▾' : '▸'} Toàn bộ trường API</button></div>
      {rawOpen && <table className="kv"><tbody>{Object.entries(d.raw).map(([k, v]) => <tr key={k}><td>{k}</td><td>{show(v)}</td></tr>)}</tbody></table>}
    </aside>
  );
}
