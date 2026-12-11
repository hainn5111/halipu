import { useCallback, useEffect, useRef, useState } from 'react';
import { lightRaw, loadDetail, queryLcu, trend, unicast, type LcuQuery } from '../../adapters/fonda';
import { useLcus } from '../../core/store';
import { toCsv } from '../../adapters/fonda/mappers';
import { useRealtime } from '../../core/realtime';
import type { LampCommand, Lcu, Measurement } from '../../core/types';

const NAMES: Record<LampCommand, string> = { turnOn: 'BẬT', turnOff: 'TẮT', dimming: 'ĐẶT ĐỘ SÁNG' };
const fmt = (v: number | undefined) => (v === undefined ? '–' : String(v));
const clock = (at: number) => new Date(at).toLocaleTimeString();

const QUERY_NAMES: Record<LcuQuery, string> = { queryStatus: 'Query Status', queryData: 'Query Data', queryTime: 'Query Time' };
// Nhãn các khung realtime (đã bắt thật) — chỉ để dễ đọc; tên trường luôn hiển thị nguyên văn như server trả.
const PACKET_TITLES: Record<string, string> = {
  'lampControl/data': 'Số đo đèn (lampControl/data)', 'lampControl/status': 'Trạng thái đèn (lampControl/status)', 'lampControl/unicastStatus': 'Phản hồi lệnh (lampControl/unicastStatus)',
  'lcu/status': 'Mạng LCU (lcu/status)', 'lcu/queryTime': 'Giờ thiết bị (lcu/queryTime)',
};
const ACT_HINT: Record<number, string> = { 4: 'queryData', 5: 'queryStatus' };   // suy ra từ thời điểm bắt, chưa có tài liệu chính thức
const cell = (v: unknown): string => (v === null || v === undefined || v === '' ? '–' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const EPOCH = /(time|stamp)$/i;
const HIDDEN = /^is[A-Z]/;   // isAngle, isLeakageVoltage… cờ "có hỗ trợ" của phần cứng, không có giá trị vận hành → ẩn (vẫn còn trong JSON thô)
const withEpoch = (k: string, v: unknown): string => (typeof v === 'number' && EPOCH.test(k) && v > 1e11 && v < 4e12 ? `${v} (${new Date(v).toLocaleString()})` : cell(v));

/** Mọi trường của một gói: giá trị đơn thành bảng khoá–giá trị; mảng đối tượng (lcuData, lampStatus…) thành bảng con. */
function Fields({ data: all }: { data: Record<string, unknown> }) {
  const data = Object.fromEntries(Object.entries(all).filter(([k]) => !HIDDEN.test(k)));
  const scalars = Object.entries(data).filter(([, v]) => !(Array.isArray(v) && v.length && typeof v[0] === 'object') && !(v && typeof v === 'object' && !Array.isArray(v)));
  const lists = Object.entries(data).filter(([, v]) => Array.isArray(v) && v.length && typeof v[0] === 'object');
  const objs = Object.entries(data).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v));
  return <>
    <table className="kv"><tbody>{scalars.map(([k, v]) => <tr key={k}><td>{k}</td><td>{withEpoch(k, v)}{k === 'act' && typeof v === 'number' && ACT_HINT[v] ? ` (≈ ${ACT_HINT[v]})` : ''}</td></tr>)}
      {objs.map(([k, v]) => <tr key={k}><td>{k}</td><td>{JSON.stringify(v)}</td></tr>)}</tbody></table>
    {lists.map(([k, v]) => { const rows = v as Array<Record<string, unknown>>, cols = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(c => !HIDDEN.test(c));
      return <div key={k} className="scroll" style={{ marginTop: 6 }}><div className="res">{k} ({rows.length})</div><table><thead><tr>{cols.map(c => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{cols.map(c => <td key={c}>{withEpoch(c, r[c])}</td>)}</tr>)}</tbody></table></div>; })}
  </>;
}

/** Bảng điều khiển 1 LCU: điều khiển, trạng thái, lịch sử (server). Dùng chung cho GIS và tab LCU. */
export default function LcuPanel({ lcu, onClose }: { lcu: Lcu; onClose: () => void }) {
  const [num, setNum] = useState(1), [dim, setDim] = useState(50);
  const [msg, setMsg] = useState<{ text: string; kind: '' | 'good' | 'bad' }>({ text: '', kind: '' });
  const [rest, setRest] = useState<{ raw: Record<string, unknown> | null; err: string; at: number } | null>(null);
  const [rawOpen, setRawOpen] = useState(false);
  const [pend, setPend] = useState<{ kind: LcuQuery; sentAt: number } | null>(null);   // đang chờ phản hồi realtime của lệnh hỏi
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
    setRest(null); void refresh();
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
  useEffect(() => {
    if (!pend || !live?.packets) return;
    const pk = live.packets[pend.kind === 'queryTime' ? 'lcu/queryTime' : 'lampControl/unicastStatus'];
    if (!pk || pk.at < pend.sentAt) return;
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
  async function ask(kind: LcuQuery) {
    if (!confirm(`Gửi lệnh THẬT xuống đèn?\n\n${QUERY_NAMES[kind]}\nLCU: ${lcu.uid}${kind === 'queryTime' ? '' : `\nĐèn/kênh: ${num}`}`)) return;
    setBusy(true); setMsg({ text: `${QUERY_NAMES[kind]}: đang gửi…`, kind: '' });
    try {
      const sentAt = Date.now();
      await queryLcu(kind, lcu, num);
      setMsg({ text: `${QUERY_NAMES[kind]}: đã gửi, đang chờ thiết bị phản hồi…`, kind: '' });
      setPend({ kind, sentAt });
      timers.current.push(window.setTimeout(() => setPend(p => {   // quá 30 giây không có phản hồi
        if (p && p.sentAt === sentAt) setMsg({ text: `${QUERY_NAMES[kind]}: chưa nhận phản hồi sau 30 giây (thiết bị có thể không trả lời).`, kind: 'bad' });
        return p && p.sentAt === sentAt ? null : p;
      }), 30000));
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
      <div className="c"><label>Đèn/kênh <input className="num" type="number" min={1} value={num} onChange={e => setNum(Math.max(1, Number(e.target.value) || 1))} /></label>
        <button disabled={busy} onClick={() => void send('turnOn')}>Bật</button><button disabled={busy} onClick={() => void send('turnOff')}>Tắt</button></div>
      <div className="c" style={{ marginTop: 8 }}><input className="dim" type="range" min={0} max={100} value={dim} onChange={e => setDim(Number(e.target.value))} /><output>{dim}</output>%<button disabled={busy} onClick={() => void send('dimming')}>Dim</button></div>
      <div className={`res ${msg.kind}`}>{msg.text}</div>
      <h3>Truy vấn thiết bị</h3>
      <div className="c"><button disabled={busy} onClick={() => void ask('queryStatus')} title="lampControl/unicast/queryStatus">Query Status</button>
        <button disabled={busy} onClick={() => void ask('queryData')} title="lampControl/unicast/queryData">Query Data</button>
        <button disabled={busy} onClick={() => void ask('queryTime')} title="deviceControl/queryTime">Query Time</button></div>
      <div className="res" style={{ marginTop: 4 }}>Đèn/kênh dùng ô ở mục Điều khiển. Kết quả về qua realtime, xem bên dưới.</div>
      <h3>Thông số vận hành</h3>
      {!live?.packets && <div className="res">{rtStatus === 'authed' ? 'Chưa nhận gói realtime nào cho LCU này — bấm một nút Query ở trên rồi chờ vài giây (server cũng tự đẩy theo đợt).' : 'Realtime chưa sẵn sàng — xem chỉ báo trên thanh trên cùng.'}</div>}
      {live?.packets && Object.entries(live.packets).sort(([a], [b]) => a.localeCompare(b)).map(([k, p]) => <div key={k} style={{ marginBottom: 12 }}>
        <div className="res"><b>{PACKET_TITLES[k] ?? k}</b> · {clock(p.at)}</div><Fields data={p.data} /></div>)}
      <div style={{ marginBottom: 12 }}>
        <div className="res"><b>Số đo gần nhất trên server (lcuLight)</b>{rest ? ` · cập nhật ${clock(rest.at)}` : ''}</div>
        {!rest && <div className="res">Waiting....</div>}
        {rest?.err && <div className="res bad">{rest.err}</div>}
        {rest && !rest.err && !rest.raw && <div className="res">Chưa có dữ liệu đèn</div>}
        {rest?.raw && <Fields data={rest.raw} />}
      </div>
      {(live?.packets || rest?.raw) && <div className="c"><button className="b" onClick={() => setRawOpen(o => !o)}>{rawOpen ? '▾' : '▸'} JSON thô</button></div>}
      {rawOpen && <pre className="live" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 300, overflow: 'auto' }}>{JSON.stringify({ realtime: live?.packets, lcuLight: rest?.raw }, null, 2)}</pre>}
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
