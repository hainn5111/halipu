// Hàm THUẦN định dạng thông số vận hành RTU (có test). Số liệu từ REST (rtuActor/queryRtuDeatilById, meterActor/queryMeterDataByRtuId, kmActor/queryKmByRtuId,
// device/queryNetworkStatusData) và gói realtime (rtu/status, km/status, meter/data) — mẫu bắt thật RTU 0F1024300215 ngày 2026-12-11.
type Rec = Record<string, unknown>;
const nz = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const fix = (v: unknown, d: number): string => { const x = nz(v); return x === undefined ? '--' : x.toFixed(d); };
const txt = (v: unknown): string => (v === null || v === undefined || v === '' ? '--' : String(v));
const onOff = (v: unknown): string => (v === 1 ? 'Online' : v === 0 ? 'Offline' : '--');

/** Thông tin chung của RTU. */
export function rtuInfoRows(detail: Rec | null): Array<[string, string]> {
  const d = detail ?? {};
  return [
    ['Model', txt(d.rtuModelName)], ['Tên RTU', txt(d.rtuName)], ['Trạng thái (rtuStatus)', txt(d.rtuStatus)], ['Cập nhật lúc', txt(d.stime)],
    ['Số rơ-le (km)', txt(d.kmNum)], ['Số LCU', txt(d.lcuNum)], ['Số đèn', txt(d.lampNum)], ['Số công tơ', txt(d.meterNum)],
    ['Đầu vào số (DI)', txt(d.digitalNum)], ['Đầu vào tương tự (AI)', txt(d.simulationNum)], ['Dòng rò (ilkg)', txt(d.ilkg)], ['Phiên bản', txt(d.version)],
  ];
}

/** Số đo tổng của công tơ trong RTU: lấy từ gói meter/data (realtime, có totalPower) hoặc phần tử đầu của internalMeter (REST, có đủ totalXxx). */
export function rtuMeterRows(src: Rec | null): Array<[string, string]> {
  const m = src ?? {};
  return [
    ['Tần số (Hz)', fix(m.freq, 2)], ['Điện áp TB (V)', fix(m.uavg, 1)], ['Tổng công suất (W)', fix(m.totalPower, 1)], ['Tổng dòng (A)', fix(m.totalCurrent, 2)],
    ['Tổng PF', fix(m.totalPowerFactor, 2)], ['Tổng năng lượng (kW·h)', fix(m.totalPe, 2)], ['Dòng rò (mA)', fix(m.ilkg, 0)], ['Đo lúc', txt(m.dtime)],
  ];
}

/** Bảng theo pha: REST internalMeter[{phase:'A'..}] hoặc realtime meterData[{phase:1..}]. */
export function rtuPhaseRows(src: Rec | null): Array<{ phase: string; v: string; i: string; p: string; pf: string; e: string }> {
  const list = (Array.isArray(src?.internalMeter) ? src?.internalMeter : Array.isArray(src?.meterData) ? src?.meterData : []) as Rec[];
  return list.filter(r => r && typeof r === 'object').map(r => ({ phase: txt(r.phase), v: fix(r.voltage, 1), i: fix(r.current, 3), p: fix(r.power, 1), pf: fix(r.powerFactor, 2), e: fix(r.energy, 2) }));
}

/** Tổng hợp công tơ REST: phần tử đầu của internalMeter mang các trường totalXxx dùng chung cho mọi pha. */
export function rtuMeterTotals(rest: Rec | null): Rec | null {
  const l = rest && Array.isArray(rest.internalMeter) ? (rest.internalMeter as Rec[]) : [];
  return l[0] ?? null;
}

/** Danh sách rơ-le: REST kmActor/queryKmByRtuId, kmStatus ghi đè bằng gói realtime km/status (kmList) nếu có. */
export function rtuKmRows(kms: Rec[] | null, live: Rec | undefined): Array<{ name: string; channel: string; status: string; detect: string; at: string }> {
  const fresh = new Map<string, Rec>(); const ll = Array.isArray(live?.kmList) ? (live?.kmList as Rec[]) : [];
  for (const k of ll) if (k && typeof k.kmId === 'string') fresh.set(k.kmId, k);
  return (kms ?? []).map(k => { const f = typeof k.kmId === 'string' ? fresh.get(k.kmId) : undefined; return { name: txt(k.kmName), channel: txt(k.channel), status: txt(f ? f.kmStatus : k.kmStatus), detect: txt(k.detect), at: txt(k.qtime) }; });
}

/** Tình trạng mạng RTU: realtime rtu/status (signals, netWorkStatus, stime, communicationModel, imei, ccid) ưu tiên, thiếu thì REST (networkStatus, onlineTime, offlineTime). */
export function rtuNetworkRows(rt: Rec | undefined, rest: Rec | null | undefined): Array<[string, string]> {
  const r = rt ?? {}, q = rest ?? {};
  const pick = (a: unknown, b: unknown) => (a !== undefined && a !== null && a !== '' ? a : b);
  return [
    ['Trạng thái mạng', onOff(pick(r.netWorkStatus, q.networkStatus))], ['Cường độ tín hiệu (signals)', txt(r.signals)], ['Kiểu truyền thông (communicationModel)', txt(r.communicationModel)],
    ['Online lúc', txt(q.onlineTime)], ['Offline lúc', txt(q.offlineTime)], ['Báo cáo lúc (stime)', txt(r.stime)], ['IMEI', txt(r.imei)], ['CCID', txt(r.ccid)],
  ];
}
