import { useEffect, useRef, useState } from 'react';
import { rtuOps, type RtuOpsData } from '../../adapters/fonda';
import { useRealtime } from '../../core/realtime';
import type { MapDevice } from './mapDevices';
import { rtuInfoRows, rtuKmRows, rtuMeterRows, rtuMeterTotals, rtuNetworkRows, rtuPhaseRows } from './rtuMetrics';

// Thông số vận hành RTU (chỉ ĐỌC): thông tin chung, số đo công tơ, rơ-le (km), tình trạng mạng — REST đọc một lần khi mở, gói realtime (rtu/status, meter/data, km/status) ghi đè khi về.
// Nhớ đệm 10 phút theo RTU; `tick` tăng (nút Làm mới của khung) thì bỏ đệm và tải lại.
const TTL = 10 * 60 * 1000;
const memo = new Map<string, { t: number; v: RtuOpsData }>();
const grid = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 14px', fontSize: 13 } as const;
const Pair = ({ k, v }: { k: string; v: string }) => <div style={{ minWidth: 0 }}><div style={{ color: 'var(--muted)', fontSize: 12 }}>{k}</div><b>{v}</b></div>;
const clock = (at: number) => new Date(at).toLocaleTimeString();

export default function RtuOps({ d, tick }: { d: MapDevice; tick: number }) {
  const [data, setData] = useState<RtuOpsData | null>(null);
  const [jsonRtu, setJsonRtu] = useState(false), [jsonNet, setJsonNet] = useState(false);
  const live = useRealtime(s => s.byLcu[d.uid])?.packets;
  const last = useRef(0);

  useEffect(() => {
    const key = `${d.pid}:${d.id}`;
    if (tick > 0 && last.current !== tick) { memo.delete(key); last.current = tick; }
    const hit = memo.get(key); if (hit && Date.now() - hit.t < TTL) { setData(hit.v); return; }
    let live = true; setData(null);
    rtuOps(d.pid, d.id).then(r => { if (r.errs.length < 4) memo.set(key, { t: Date.now(), v: r }); if (live) setData(r); }).catch(e => { if (live) setData({ detail: null, meter: null, kms: null, net: null, errs: [(e as Error).message] }); });
    return () => { live = false; };
  }, [d.id, d.pid, tick]);

  if (!data) return <><h3>Thông số vận hành RTU</h3><div className="res">Waiting....</div></>;
  const mt = live?.['meter/data'], totals = { ...(rtuMeterTotals(data.meter) ?? {}), ...(mt?.data ?? {}) };
  const phases = rtuPhaseRows(mt?.data.meterData ? mt.data : data.meter);
  const kms = rtuKmRows(data.kms, live?.['km/status']?.data), net = live?.['rtu/status'];
  return <>
    <h3>Thông số vận hành RTU</h3>
    {data.errs.length > 0 && <div className="res bad">{data.errs.join(' · ')}</div>}
    <div style={grid}>{rtuInfoRows(data.detail).map(([k, v]) => <Pair key={k} k={k} v={v} />)}</div>
    <div className="res" style={{ marginTop: 10 }}><b>Công tơ</b>{mt ? ` · realtime ${clock(mt.at)}` : ''}</div>
    <div style={grid}>{rtuMeterRows(totals).map(([k, v]) => <Pair key={k} k={k} v={v} />)}</div>
    {phases.length > 0 && <div className="scroll" style={{ marginTop: 6 }}><table><thead><tr><th>Pha</th><th>U (V)</th><th>I (A)</th><th>P (W)</th><th>PF</th><th>E (kW·h)</th></tr></thead>
      <tbody>{phases.map((p, i) => <tr key={i}><td>{p.phase}</td><td>{p.v}</td><td>{p.i}</td><td>{p.p}</td><td>{p.pf}</td><td>{p.e}</td></tr>)}</tbody></table></div>}
    <div className="c" style={{ marginTop: 6 }}><button className="b" onClick={() => setJsonRtu(o => !o)}>{jsonRtu ? '▾' : '▸'} JSON RTU</button></div>
    {jsonRtu && <pre className="live" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 300, overflow: 'auto' }}>{JSON.stringify({ rtuActor: data.detail, meterActor: data.meter, kmActor: data.kms, realtime: Object.fromEntries(Object.entries(live ?? {}).filter(([k]) => k !== 'rtu/status')) }, null, 2)}</pre>}
    <h3>Rơ-le (km)</h3>
    {data.kms && !kms.length && <div className="res">RTU chưa có rơ-le nào.</div>}
    {kms.length > 0 && <div className="scroll"><table><thead><tr><th>Tên</th><th>Kênh</th><th>Trạng thái</th><th>Detect</th><th>Truy vấn lúc</th></tr></thead>
      <tbody>{kms.map((k, i) => <tr key={i}><td>{k.name}</td><td>{k.channel}</td><td>{k.status}</td><td>{k.detect}</td><td>{k.at}</td></tr>)}</tbody></table></div>}
    <h3>Tình trạng mạng</h3>
    <div style={grid}>{rtuNetworkRows(net?.data, data.net).map(([k, v]) => <Pair key={k} k={k} v={v} />)}</div>
    <div className="res">{net ? `Bản tin mạng realtime lúc ${clock(net.at)}` : 'Chưa có bản tin mạng realtime (server chỉ đẩy thỉnh thoảng) — hiện số liệu REST.'}</div>
    <div className="c" style={{ marginTop: 6 }}><button className="b" onClick={() => setJsonNet(o => !o)}>{jsonNet ? '▾' : '▸'} JSON mạng</button></div>
    {jsonNet && <pre className="live" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 300, overflow: 'auto' }}>{JSON.stringify({ realtime: net, queryNetworkStatusData: data.net }, null, 2)}</pre>}
  </>;
}
