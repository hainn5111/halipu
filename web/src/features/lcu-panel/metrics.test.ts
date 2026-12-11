import { describe, expect, it } from 'vitest';
import { metricRows, networkRows } from './metrics';

describe('metricRows', () => {
  // Khung lampControl/data bắt thật 2026-12-11 15:18:29 (LCU 035022540635)
  const frame = { leakageVoltage: 0, dtime: '2026-12-11 15:18:29', num: 1, lux: 187, life: 240188, voltage: 234.27, current: 0.067, angle: 0, isAngle: 0, power: 9.8, isLeakageVoltage: 0, energy: 1718.3428, powerFactor: 0.6282, lastSource: 1, lastAction: 16 };
  it('định dạng giống web gốc (234.3 V, 0.067 A, 9.80 W, PF 0.63, 1.72 kW·h, 187 lux)', () => {
    const r = Object.fromEntries(metricRows(frame));
    expect(r['Voltage (V)']).toBe('234.3'); expect(r['Current (A)']).toBe('0.067'); expect(r['Power (W)']).toBe('9.80'); expect(r['Power Factor']).toBe('0.63');
    expect(r['Energy (kW·h)']).toBe('1.72'); expect(r['Lux (Lux)']).toBe('187'); expect(r['Leakage Voltage (V)']).toBe('0'); expect(r['Tilt (°)']).toBe('0');
  });
  it('trường thiếu → "--" (không "NaN"); không hiện cờ is*', () => {
    const rows = metricRows(frame), r = Object.fromEntries(rows);
    expect(r['Leakage Current (mA)']).toBe('--'); expect(r['Internal temperature (℃)']).toBe('--'); expect(r['Failure Duration (h)']).toBe('--');
    expect(rows.map(x => x[0]).join()).not.toMatch(/NaN|isAngle/); expect(Object.values(r)).not.toContain('NaN');
  });
  it('Last Source / Last Action: ghi đúng giá trị server trả (chưa có enum chính thức)', () => {
    const r = Object.fromEntries(metricRows(frame)); expect(r['Last Source']).toBe('1'); expect(r['Last Action']).toBe('16');
    expect(Object.fromEntries(metricRows({}))['Last Source']).toBe('--');
  });
});

describe('networkRows', () => {
  it('gộp lcu/status (realtime) với queryNetworkStatusData (REST); realtime ưu tiên', () => {
    const r = Object.fromEntries(networkRows({ rssi: -99, signals: 21, snr: 0, netWorkStatus: 1, deviceId: 'X', deviceStatus: 1 }, { networkStatus: 0, onlineTime: '2026-12-11 10:05:37', offlineTime: '2026-12-11 09:45:56' }));
    expect(r['Trạng thái mạng']).toBe('Online'); expect(r['RSSI (dBm)']).toBe('-99'); expect(r['Cường độ tín hiệu (signals)']).toBe('21'); expect(r['SNR (dB)']).toBe('0');
    expect(r['Online lúc']).toBe('2026-12-11 10:05:37');   // realtime không có → lấy REST
  });
  it('chỉ có REST / không có gì → "--", không NaN', () => {
    expect(Object.fromEntries(networkRows(undefined, { networkStatus: 1 }))['Trạng thái mạng']).toBe('Online');
    expect(Object.values(Object.fromEntries(networkRows(undefined, null))).every(v => v === '--')).toBe(true);
  });
});
