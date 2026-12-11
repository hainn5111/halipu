import { describe, expect, it } from 'vitest';
import { rtuInfoRows, rtuKmRows, rtuMeterRows, rtuMeterTotals, rtuNetworkRows, rtuPhaseRows } from './rtuMetrics';

// Mẫu bắt thật RTU 0F1024300215 (2026-12-11)
const detail = { rtuModelName: 'RTU200LR', stime: '2026-12-11 13:00:04', digitalNum: 6, ilkg: 0, rtuName: 'D1/PHUNGHIA', kmNum: 4, lampNum: 5, meterNum: 1, simulationNum: 2, rtuStatus: 1, version: '', lcuNum: 5 };
const meter = { internalMeter: [
  { dtime: '2026-12-11 13:00:04', freq: 50.1786, uavg: 78.3758, ilkg: 0, current: 0, totalPe: 0.7669, totalCurrent: 0, totalPowerFactor: 0, power: 0, energy: 0.7669, phase: 'A', powerFactor: 0, voltage: 235.12730407714844, totalPower: 0 },
  { dtime: '2026-12-11 13:00:04', freq: 50.1786, phase: 'B', voltage: 0, current: 0, power: 0, powerFactor: 0, energy: 0 },
] };

describe('RTU: thông số vận hành', () => {
  it('thông tin chung; trường rỗng → "--" (không NaN)', () => {
    const r = Object.fromEntries(rtuInfoRows(detail));
    expect(r['Model']).toBe('RTU200LR'); expect(r['Số LCU']).toBe('5'); expect(r['Số rơ-le (km)']).toBe('4'); expect(r['Phiên bản']).toBe('--');
    expect(Object.values(Object.fromEntries(rtuInfoRows(null))).every(v => v === '--')).toBe(true);
  });
  it('số đo tổng: tần số 50.18 Hz, U TB 78.4 V, năng lượng 0.77 kW·h', () => {
    const r = Object.fromEntries(rtuMeterRows(rtuMeterTotals(meter)));
    expect(r['Tần số (Hz)']).toBe('50.18'); expect(r['Điện áp TB (V)']).toBe('78.4'); expect(r['Tổng năng lượng (kW·h)']).toBe('0.77'); expect(r['Đo lúc']).toBe('2026-12-11 13:00:04');
  });
  it('bảng theo pha từ REST (phase A/B) và realtime (phase 1..)', () => {
    expect(rtuPhaseRows(meter).map(p => p.phase)).toEqual(['A', 'B']); expect(rtuPhaseRows(meter)[0].v).toBe('235.1');
    expect(rtuPhaseRows({ meterData: [{ phase: 1, voltage: 230.4241, current: 0, power: 0, powerFactor: 0, energy: 0.7669 }] })[0]).toMatchObject({ phase: '1', v: '230.4', e: '0.77' });
    expect(rtuPhaseRows(null)).toEqual([]);
  });
  it('rơ-le: kmStatus realtime ghi đè REST theo kmId', () => {
    const rest = [{ kmName: 'km11', channel: 1, kmStatus: 1, detect: 'Y', qtime: '2026-12-05 09:55:03', kmId: 'a' }, { kmName: 'km12', channel: 2, kmStatus: 1, detect: 'Y', kmId: 'b' }];
    const rows = rtuKmRows(rest, { kmList: [{ kmId: 'b', kmStatus: 0 }] });
    expect(rows.map(r => r.status)).toEqual(['1', '0']); expect(rows[0]).toMatchObject({ name: 'km11', channel: '1', detect: 'Y' });
    expect(rtuKmRows(null, undefined)).toEqual([]);
  });
  it('mạng: realtime rtu/status ưu tiên, giờ online/offline từ REST', () => {
    const r = Object.fromEntries(rtuNetworkRows({ signals: 63, netWorkStatus: 1, stime: '2026-12-11 15:16:46', communicationModel: 1 }, { networkStatus: 0, onlineTime: '2026-12-11 10:05:37', offlineTime: '2026-12-11 09:45:56' }));
    expect(r['Trạng thái mạng']).toBe('Online'); expect(r['Cường độ tín hiệu (signals)']).toBe('63'); expect(r['Online lúc']).toBe('2026-12-11 10:05:37');
  });
});
