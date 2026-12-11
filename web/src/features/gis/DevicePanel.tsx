import { useEffect, useState } from 'react';
import { listModels, poleLinks, rtuChildren } from '../../adapters/fonda';
import type { DeviceItem, PoleLinks } from '../../core/types';
import type { MapDevice, MapKind } from './mapDevices';

// Khung thông tin (chỉ ĐỌC, không có lệnh điều khiển) cho cột đèn / RTU được bấm trên bản đồ.
// Cột: thông tin cột + những gì đang gắn trên cột (LCU/đèn theo kênh, thiết bị khác). RTU: thông tin thiết bị + toàn bộ trường API.
const show = (v: unknown) => (v === undefined || v === null || v === '' ? '–' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export default function DevicePanel({ d, kind, onClose, onPickLcu }: { d: MapDevice; kind: MapKind; onClose: () => void; onPickLcu?: (l: DeviceItem) => void }) {
  const [links, setLinks] = useState<PoleLinks | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [rawOpen, setRawOpen] = useState(false);
  const [kids, setKids] = useState<Awaited<ReturnType<typeof rtuChildren>> | null>(null), [kidErr, setKidErr] = useState('');

  useEffect(() => {
    setLinks(null); setErr(''); setRawOpen(false); setKids(null); setKidErr('');
    if (kind === 'rtu') {
      let live = true;
      rtuChildren(d.pid, { id: d.id, uid: d.uid }).then(r => { if (live) setKids(r); }).catch(e => { if (live) setKidErr((e as Error).message); });
      return () => { live = false; };
    }
    let live = true; setBusy(true);
    (async () => {
      const ms = new Map((await listModels(d.pid)).map(m => [m.id, m.name]));
      const r = await poleLinks(d.pid, d.id, id => ms.get(id) || id);
      if (live) setLinks(r);
    })().catch(e => { if (live) setErr((e as Error).message); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [d.id, d.pid, kind]);

  const rows: Array<[string, unknown]> = [['Loại', kind === 'pole' ? 'Cột đèn' : 'RTU'], ['Mã', d.code], ['Model', d.model], ['Trạng thái (mã thô)', d.status], ['Địa chỉ', d.address], ['Toạ độ', `${d.lat.toFixed(5)}, ${d.lng.toFixed(5)}`]];
  return (
    <aside className="drawer">
      <button className="x" onClick={onClose}>✕</button>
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
      {kind === 'rtu' && <>
        <h3>Thiết bị gắn vào RTU</h3>
        {!kids && !kidErr && <div className="res">Waiting.... (lần đầu đọc cả danh sách LCU/công tơ nên hơi lâu)</div>}
        {kidErr && <div className="res bad">{kidErr}</div>}
        {kids && !kids.groups.some(k => k.items.length) && <div className="res">Không thấy LCU/công tơ/switch nào gắn RTU này (khớp rtuId hoặc cuid). Đã duyệt {kids.scanned} thiết bị, trong đó {kids.withLink} có rtuId/cuid. RTU id {d.id}{d.uid ? ` · uid ${d.uid}` : ''}. Trường của 1 thiết bị mẫu: {kids.keys.join(', ') || '–'}. higherDevice mẫu: {kids.higher.join(' | ') || '(trống ở mọi thiết bị đã duyệt)'}. API quan hệ: {kids.apis.map(a => `${a.name} → ${a.err ? 'lỗi ' + a.err : a.n + ' bản ghi'}`).join(' ; ')}.</div>}
        {kids?.source && <div className="res">Nguồn: {kids.source}</div>}
        {kids?.groups.filter(k => k.items.length).map(k => <div key={k.label}>
          <div className="res"><b>{k.label} ({k.items.length})</b></div>
          <div className="scroll" style={{ maxHeight: 220 }}>{k.items.map(l => (
            <div key={l.id || l.uid} className="it" onClick={k.label === 'LCU' ? () => onPickLcu?.(l) : undefined} title={k.label === 'LCU' ? 'Mở khung LCU trên bản đồ' : undefined}>
              <b>{l.name || l.uid}</b><small>{l.uid}{l.model ? ` · ${l.model}` : ''}</small>
            </div>
          ))}</div>
        </div>)}
      </>}
      <h3>Dữ liệu gốc</h3>
      <div className="c"><button className="b" onClick={() => setRawOpen(o => !o)}>{rawOpen ? '▾' : '▸'} Toàn bộ trường API</button></div>
      {rawOpen && <table className="kv"><tbody>{Object.entries(d.raw).map(([k, v]) => <tr key={k}><td>{k}</td><td>{show(v)}</td></tr>)}</tbody></table>}
    </aside>
  );
}
