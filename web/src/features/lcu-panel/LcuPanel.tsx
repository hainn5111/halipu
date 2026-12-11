import { useCallback, useEffect, useRef, useState } from 'react';
import { lcuNetwork, lightRaw, loadDetail, queryLcu, trend, unicast, type LcuQuery } from '../../adapters/fonda';
import { useLcus } from '../../core/store';
import { toCsv } from '../../adapters/fonda/mappers';
import { useRealtime } from '../../core/realtime';
import type { LampCommand, Lcu, Measurement } from '../../core/types';
import { metricRows, networkRows, nz } from './metrics';

const NAMES: Record<LampCommand, string> = { turnOn: 'BẬT', turnOff: 'TẮT', dimming: 'ĐẶT ĐỘ SÁNG' };
const fmt = (v: number | undefined) => (v === undefined ? '–' : String(v));
const clock = (at: number) => new Date(at).toLocaleTimeString();

const QUERY_NAMES: Record<LcuQuery, string> = { queryStatus: 'Query Status', queryData: 'Query Data', queryTime: 'Query Time' };
const cell = (v: unknown): string => (v === null || v === undefined || v === '' ? '–' : typeof v === 'object' ? JSON.stringify(v) : String(v));
/** Bảng điều khiển 1 LCU: điều khiển, trạng thái, lịch sử (server). Dùng chung cho GIS và tab LCU. */
export default function LcuPanel({ lcu, onClose }: { lcu: Lcu; onClose: () => void }) {
  const num = 1;   // kênh/đèn: LCU một đèn (ô nhập đã ẩn, không có tác dụng)
  const [dim, setDim] = useState(50);
  const [msg, setMsg] = useState<{ text: string; kind: '' | 'good' | 'bad' }>({ text: '', kind: '' });
  const [rest, setRest] = useState<{ raw: Record<string, unknown> | null; err: string; at: number } | null>(null);
  const [rawOpen, setRawOpen] = useState(false), [netRawOpen, setNetRawOpen] = useState(false);
  const [net, setNet] = useState<{ raw: Record<string, unknown> | null; err: string } | null>(null);
  const [pend, setPend] = useState<{ kind: LcuQuery; sentAt: number; baseDtime: string } | null>(null);   // đang chờ phản hồi realtime của lệnh hỏi
  const [histOpen, setHistOpen] = useState(false), [days, setDays] = useState(1);
  const [hist, setHist] = useState<{ state: 'idle' | 'loading' | 'ok' | 'err'; rows: Measurement[]; err: string }>({ state: 'idle', rows: [], err: '' });
  const [busy, setBusy] = useState(false);
  const live = useRealtime(s => s.byLcu[lcu.uid] ?? s.byLcu[lcu.lcuId]), rtStatus = useRealtime(s => s.status);
  const alive = useRef(true), timers = useRef<number[]>([]), cur = useRef(lcu);
  cur.current = lcu;

  // Số đo gần nhất do server lưu (REST) — làm nền khi chưa có khung realtime; hiển thị đủ mọi trường.
  const refresh = useCallback(async () => {
    const l = cur.current;
    try {
      const raw = await lightRaw(l, num);
      if (alive.current && cur.current.uid === l.uid) setRest({ raw, err: '', at: Date.now() });
    } catch (x) { if (alive.current && cur.current.uid === l.uid) setRest({ raw: null, err: (x as Error).message, at: Date.now() }); }
  }, [num]);

  // Công suất định mức: lấy một lần khi chọn LCU (trước đây gọi cho mọi LCU lúc tải GIS)
  useEffect(() => {
    if (lcu.ratedPower !== undefined) return;
    let ok = true; loadDetail(lcu).then(d => { if (ok && d.ratedPower !== undefined) useLcus.getState().patch(lcu.uid, { ratedPower: d.ratedPower }); }).catch(() => undefined);
    return () => { ok = false; };
  }, [lcu.uid]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Mở LCU khác / đổi kênh: đọc ngay, rồi tự làm mới mỗi 20 giây (im lặng, không nháy "Waiting....")
  useEffect(() => {
    alive.current = true;
    setMsg({ text: '', kind: '' }); setPend(null); setHistOpen(false); setHist({ state: 'idle', rows: [], err: '' });
    setRest(null); setNet(null); void refresh();
    // Vừa mở LCU: đặt thanh dim theo Dim % của bản đo MỚI NHẤT trong lịch sử (energy/getLcuDataTrend)
    trend(lcu, 1).then(rows => { const dv = rows[0]?.dim; if (alive.current && cur.current.uid === lcu.uid && dv !== undefined) setDim(Math.max(0, Math.min(100, Math.round(dv)))); }).catch(() => undefined);
    lcuNetwork(lcu).then(raw => { if (alive.current && cur.current.uid === lcu.uid) setNet({ raw, err: '' }); }).catch(e => { if (alive.current && cur.current.uid === lcu.uid) setNet({ raw: null, err: (e as Error).message }); });
    const id = window.setInterval(() => void refresh(), 20000);
    return () => { alive.current = false; clearInterval(id); timers.current.forEach(clearTimeout); timers.current = []; };
  }, [lcu.uid, refresh]);

  const loadHist = useCallback(async () => {
    const l = cur.current; setHist(h => ({ ...h, state: 'loading', err: '' }));
    try { const rows = await trend(l, days); if (alive.current && cur.current.uid === l.uid) setHist({ state: 'ok', rows, err: '' }); }
    catch (x) { if (alive.current) setHist({ state: 'err', rows: [], err: (x as Error).message }); }
  }, [days]);
  useEffect(() => { if (histOpen) void loadHist(); }, [histOpen, loadHist]);

  // Xong lệnh hỏi = đã nhận khung phản hồi MỚI hơn lúc gửi: queryTime → lcu/queryTime; queryStatus/queryData → lampControl/unicastStatus (status Y = đèn trả lời, N = không).
  // …hoặc xong khi số đo lcuLight trên server (REST) có dtime MỚI hơn lúc gửi — trường hợp khung realtime không về/về chậm.
  useEffect(() => {
    if (!pend || pend.kind === 'queryTime' || !pend.baseDtime || !rest?.raw || rest.at < pend.sentAt) return;
    const dt = String(rest.raw.dtime ?? '');
    if (dt && dt > pend.baseDtime) { setMsg({ text: `✔ ${QUERY_NAMES[pend.kind]} xong: server đã cập nhật số đo (đo lúc ${dt}).`, kind: 'good' }); setPend(null); }
  }, [rest, pend]);

  useEffect(() => {
    if (!pend || !live?.packets) return;
    const pk = live.packets[pend.kind === 'queryTime' ? 'lcu/queryTime' : 'lampControl/unicastStatus'];
    if (!pk || pk.at < pend.sentAt) return;
    if (pend.kind === 'queryStatus') {   // Query Status về → cập nhật thanh dim theo trạng thái đèn đang chọn
      const ls = live.packets['lampControl/status']?.data.lampStatus, one = Array.isArray(ls) ? (ls as Array<Record<string, unknown>>).find(x => Number(x.num) === num) : undefined;
      const dv = nz(one?.dimming); if (dv !== undefined) setDim(Math.max(0, Math.min(100, Math.round(dv))));
    }
    const st = pk.data.status, ok = pend.kind === 'queryTime' ? st === undefined || Number(st) === 1 : st === 'Y';
    setMsg(ok ? { text: `✔ ${QUERY_NAMES[pend.kind]} xong lúc ${clock(pk.at)} — xem Thông số vận hành bên dưới.`, kind: 'good' } : { text: `✖ ${QUERY_NAMES[pend.kind]}: thiết bị báo không thành công (status ${cell(st)}) lúc ${clock(pk.at)}.`, kind: 'bad' });
    setPend(null);
  }, [live?.packets, pend]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function send(cmd: LampCommand) {
    const what = `${NAMES[cmd]}${cmd === 'dimming' ? ' ' + dim + '%' : ''}`;
    if (!confirm(`Gửi lệnh THẬT xuống đèn?\n\n${what}\nLCU: ${lcu.uid}\nĐèn/kênh: ${num}`)) return;
    setBusy(true); setMsg({ text: 'Đang gửi…', kind: '' });
    try {
      await unicast(cmd, lcu, num, dim);
      setMsg({ text: `${what}: server đã nhận lệnh (${new Date().toLocaleTimeString()})`, kind: 'good' });
    } catch (x) { setMsg({ text: (x as Error).message, kind: 'bad' }); }
    setBusy(false);
    [4000, 10000, 20000].forEach(ms => timers.current.push(window.setTimeout(() => void refresh(), ms)));   // đọc lại số đo REST sau lệnh
  }

  // Ba lệnh HỎI tách riêng (như web gốc): Query Status / Query Data / Query Time. Đều gửi xuống đèn thật nên có hộp xác nhận;
  // server chỉ trả "đã nhận", kết quả về qua WebSocket vài giây sau và hiện ở mục Thông số vận hành.
  // Query Status: có bản đo MỚI trong lịch sử (energy/getLcuDataTrend) → lấy Dim % của nó cập nhật thanh dim và báo xong.
  async function checkTrend(sentAt: number, baseTs: number | null) {
    try {
      const r = (await trend(cur.current, 1))[0];
      if (!r || !alive.current || (baseTs !== null && r.ts <= baseTs)) return;
      if (r.dim !== undefined) setDim(Math.max(0, Math.min(100, Math.round(r.dim))));
      setPend(p => { if (!p || p.sentAt !== sentAt) return p; setMsg({ text: `✔ ${QUERY_NAMES[p.kind]} xong: lịch sử đo có bản mới (${r.time}), dim ${r.dim ?? '–'}%.`, kind: 'good' }); return null; });
    } catch { /* lần dò sau */ }
  }

  async function ask(kind: LcuQuery) {
    if (!confirm(`Gửi lệnh THẬT xuống đèn?\n\n${QUERY_NAMES[kind]}\nLCU: ${lcu.uid}${kind === 'queryTime' ? '' : `\nĐèn/kênh: ${num}`}`)) return;
    setBusy(true); setMsg({ text: `${QUERY_NAMES[kind]}: đang gửi…`, kind: '' });
    try {
      const sentAt = Date.now(), baseDtime = String(rest?.raw?.dtime ?? '');
      // Dim lấy từ lịch sử đo (energy/getLcuDataTrend, cột Dim %): ghi mốc bản đo mới nhất TRƯỚC khi gửi để biết khi nào có bản mới.
      const baseTs: number | null | undefined = kind === 'queryStatus' ? await trend(lcu, 1).then(r => r[0]?.ts ?? null).catch(() => undefined) : undefined;
      await queryLcu(kind, lcu, num);
      setMsg({ text: `${QUERY_NAMES[kind]}: đã gửi, đang chờ thiết bị/server cập nhật…`, kind: '' });
      setPend({ kind, sentAt, baseDtime });
      // Kết quả có thể về qua WebSocket (vài giây) HOẶC server lưu rồi mới cập nhật lcuLight (REST) → dò REST dày trong 60 giây
      if (kind !== 'queryTime') [3, 6, 10, 15, 20, 30, 45].forEach(sec => timers.current.push(window.setTimeout(() => { void refresh(); if (baseTs !== undefined) void checkTrend(sentAt, baseTs); }, sec * 1000)));
      timers.current.push(window.setTimeout(() => setPend(p => {
        if (p && p.sentAt === sentAt) setMsg({ text: `${QUERY_NAMES[kind]}: chưa thấy cập nhật sau 60 giây (thiết bị có thể không trả lời hoặc server chưa đẩy).`, kind: 'bad' });
        return p && p.sentAt === sentAt ? null : p;
      }), 60000));
    } catch (x) { setMsg({ text: (x as Error).message, kind: 'bad' }); }
    setBusy(false);
  }

  function downloadCsv() {
    const csv = toCsv(['Giờ đo', 'P (W)', 'U (V)', 'I (A)', 'cosφ', 'E (kWh)', 'Dim %', 'wp'], hist.rows.map(r => [r.time, r.power, r.voltage, r.current, r.pf, r.energy, r.dim, r.wp]));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `lich-su-${lcu.uid}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  return (
    <aside className="drawer">
      <button className="x" onClick={onClose}>✕</button>
      <h2>{lcu.name || lcu.uid}</h2><div className="res">UID {lcu.uid} · lcuId {lcu.lcuId}</div>
      <h3>Điều khiển</h3>
      <div className="c"><button disabled={busy} onClick={() => void send('turnOn')}>Bật</button><button disabled={busy} onClick={() => void send('turnOff')}>Tắt</button></div>
      <div className="c" style={{ marginTop: 8 }}><input className="dim" type="range" min={0} max={100} value={dim} onChange={e => setDim(Number(e.target.value))} /><output>{dim}</output>%<button disabled={busy} onClick={() => void send('dimming')}>Dim</button></div>
      <div className={`res ${msg.kind}`}>{msg.text}</div>
      <h3>Truy vấn thiết bị</h3>
      <div className="c"><button disabled={busy} onClick={() => void ask('queryStatus')} title="lampControl/unicast/queryStatus">Query Status</button>
        <button disabled={busy} onClick={() => void ask('queryData')} title="lampControl/unicast/queryData">Query Data</button></div>
      <div className="res" style={{ marginTop: 4 }}>Kết quả về qua realtime, xem bên dưới.</div>
      <h3>Thông số vận hành</h3>
      {rtStatus !== 'authed' && <div className="res">Realtime chưa sẵn sàng — kết quả Query sẽ không hiện; xem chỉ báo trên thanh trên cùng.</div>}
      {(() => {
        const rt = live?.packets?.['lampControl/data'], list = rt?.data.lcuData, one = Array.isArray(list) ? (list as Array<Record<string, unknown>>).find(x => Number(x.num) === num) : undefined;
        const src = one ?? rest?.raw ?? null, when = one ? `${cell(one.dtime)} · realtime` : rest?.raw ? `${cell(rest.raw.dtime)} · server (REST)` : '';
        if (!src) return <div className="res">{rest?.err ? <span className="bad">{rest.err}</span> : rest ? 'Chưa có dữ liệu đèn — bấm Query Data rồi chờ vài giây.' : 'Waiting....'}</div>;
        return <><div className="res">Đo lúc {when}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 14px', fontSize: 13 }}>{metricRows(src).map(([k, v]) => <div key={k} style={{ minWidth: 0 }}><div style={{ color: 'var(--muted)', fontSize: 12 }}>{k}</div><b>{v}</b></div>)}</div></>;
      })()}
      {(live?.packets || rest?.raw) && <div className="c" style={{ marginTop: 6 }}><button className="b" onClick={() => setRawOpen(o => !o)}>{rawOpen ? '▾' : '▸'} JSON đèn</button></div>}
      {rawOpen && <pre className="live" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 300, overflow: 'auto' }}>{JSON.stringify({ realtime: Object.fromEntries(Object.entries(live?.packets ?? {}).filter(([k]) => k !== 'lcu/status')), lcuLight: rest?.raw }, null, 2)}</pre>}
      <h3>Tình trạng mạng</h3>
      {!net && !live?.packets?.['lcu/status'] && <div className="res">Waiting....</div>}
      {net?.err && !live?.packets?.['lcu/status'] && <div className="res bad">{net.err}</div>}
      {(net || live?.packets?.['lcu/status']) && <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 14px', fontSize: 13 }}>{networkRows(live?.packets?.['lcu/status']?.data, net?.raw).map(([k, v]) => <div key={k} style={{ minWidth: 0 }}><div style={{ color: 'var(--muted)', fontSize: 12 }}>{k}</div><b>{v}</b></div>)}</div>
        <div className="res">{live?.packets?.['lcu/status'] ? `Bản tin mạng realtime lúc ${clock(live.packets['lcu/status'].at)}` : 'Chưa có bản tin mạng realtime (server chỉ đẩy thỉnh thoảng) — hiện số liệu REST.'}</div></>}
      {(net || live?.packets?.['lcu/status']) && <div className="c" style={{ marginTop: 6 }}><button className="b" onClick={() => setNetRawOpen(o => !o)}>{netRawOpen ? '▾' : '▸'} JSON mạng</button></div>}
      {netRawOpen && <pre className="live" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 300, overflow: 'auto' }}>{JSON.stringify({ realtime: live?.packets?.['lcu/status'], queryNetworkStatusData: net?.raw }, null, 2)}</pre>}
      <h3>Lịch sử đo</h3>
      <div className="c"><button className="b" onClick={() => setHistOpen(o => !o)}>{histOpen ? '▾' : '▸'} Show lịch sử</button>
        <select value={days} onChange={e => setDays(Number(e.target.value))}><option value={1}>1 ngày</option><option value={7}>7 ngày</option><option value={30}>30 ngày</option></select>
        <span className="res">{hist.state === 'loading' ? 'Waiting....' : hist.state === 'ok' ? `${hist.rows.length} bản ghi` : ''}</span></div>
      {histOpen && <div>
        <div className="c" style={{ margin: '8px 0' }}><button className="b" disabled={!hist.rows.length} onClick={downloadCsv}>Tải CSV</button></div>
        {hist.state === 'err' && <div className="res bad">{hist.err}</div>}
        <div className="scroll"><table><thead><tr><th>Giờ đo</th><th>P (W)</th><th>U (V)</th><th>I (A)</th><th>cosφ</th><th>E (kWh)</th><th>Dim %</th><th>wp</th></tr></thead>
          <tbody>{hist.rows.slice(0, 500).map(r => <tr key={r.ts}><td>{r.time}</td><td>{fmt(r.power)}</td><td>{fmt(r.voltage)}</td><td>{fmt(r.current)}</td><td>{fmt(r.pf)}</td><td>{fmt(r.energy)}</td><td>{fmt(r.dim)}</td><td>{fmt(r.wp)}</td></tr>)}</tbody></table></div>
      </div>}
    </aside>
  );
}
