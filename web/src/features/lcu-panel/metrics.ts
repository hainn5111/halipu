// Hàm THUẦN định dạng thông số vận hành LCU (có test; tách khỏi component để test không kéo theo jsencrypt/window).
// Enum "nguồn lệnh cuối" / "hành động cuối": CHƯA có định nghĩa trong tài liệu → hiện đúng giá trị server trả; điền nhãn vào đây khi có (vd { 1: '…' }).
const LAST_SOURCE: Record<number, string> = {};
const LAST_ACTION: Record<number, string> = {};
const enumText = (v: unknown, labels: Record<number, string>): string => (typeof v === 'number' ? (labels[v] ? `${v} (${labels[v]})` : String(v)) : '--');
export const nz = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const fix = (v: unknown, d: number, k = 1): string => { const x = nz(v); return x === undefined ? '--' : (x / k).toFixed(d); };

/** Các thông số vận hành hiển thị (đúng danh sách web gốc). Nguồn: một phần tử lcuData của lampControl/data hoặc bản ghi lcuLight (REST). */
export function metricRows(m: Record<string, unknown>): Array<[string, string]> {
  return [
    ['Voltage (V)', fix(m.voltage, 1)], ['Current (A)', fix(m.current, 3)], ['Power (W)', fix(m.power, 2)], ['Power Factor', fix(m.powerFactor, 2)],
    ['Energy (kW·h)', fix(m.energy, 2, 1000)], ['Lux (Lux)', fix(m.lux, 0)], ['Leakage Voltage (V)', fix(m.leakageVoltage, 0)], ['Leakage Current (mA)', fix(m.leakageCurrent, 0)],
    ['Tilt (°)', fix(m.angle, 0)], ['Lighting Duration (h)', fix(m.life, 1, 3600)], ['Failure Duration (h)', '--'], ['Internal temperature (℃)', fix(m.devicent, 1)],
    ['Last Source', enumText(m.lastSource, LAST_SOURCE)], ['Last Action', enumText(m.lastAction, LAST_ACTION)],
  ];
}


const onOff = (v: unknown): string => (v === 1 ? 'Online' : v === 0 ? 'Offline' : '--');
const txt = (v: unknown): string => (v === null || v === undefined || v === '' ? '--' : String(v));

/** Tình trạng mạng của LCU. Gộp bản tin nền `lcu/status` (rssi, snr, signals, netWorkStatus, deviceStatus, onlineTime, offlineTime, controllable)
 *  với REST `device/queryNetworkStatusData` (networkStatus, onlineTime, offlineTime); realtime ưu tiên, thiếu thì lấy REST. */
export function networkRows(rt: Record<string, unknown> | undefined, rest: Record<string, unknown> | null | undefined): Array<[string, string]> {
  const r = rt ?? {}, q = rest ?? {};
  const pick = (a: unknown, b: unknown) => (a !== undefined && a !== null && a !== '' ? a : b);
  const net = pick(r.netWorkStatus, q.networkStatus);
  return [
    ['Trạng thái mạng', onOff(net)], ['Trạng thái thiết bị', txt(r.deviceStatus)], ['Cường độ tín hiệu (signals)', txt(r.signals)], ['RSSI (dBm)', txt(r.rssi)], ['SNR (dB)', txt(r.snr)],
    ['Online lúc', txt(pick(r.onlineTime, q.onlineTime))], ['Offline lúc', txt(pick(r.offlineTime, q.offlineTime))],
    ['Điều khiển được (controllable)', r.controllable === undefined ? '--' : txt(r.controllable)],
  ];
}
