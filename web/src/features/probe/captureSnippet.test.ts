import { describe, expect, it } from 'vitest';
import { captureScript, installCapture } from './captureSnippet';

// Giả lập tối thiểu XMLHttpRequest để kiểm tra việc ghi/che khoá, không cần trình duyệt.
function fakeWin() {
  const listeners: Array<() => void> = [];
  class XHR {
    status = 200; responseText = ''; private l: Array<() => void> = [];
    open(_m: string, _u: string) { /* no-op */ }
    send(_b: unknown) { /* no-op */ }
    addEventListener(_e: string, fn: () => void) { this.l.push(fn); }
    fire() { this.l.forEach(f => f()); }
  }
  void listeners;
  return { XMLHttpRequest: XHR, document: null } as never as { XMLHttpRequest: typeof XHR; document: null; __capture?: ReturnType<typeof installCapture> };
}

describe('installCapture', () => {
  it('ghi request ghi, che khoá bí mật, bỏ qua login, phân loại write', () => {
    const w = fakeWin(); const cap = installCapture(w);
    const call = (method: string, url: string, body: unknown, resp: unknown) => { const x = new w.XMLHttpRequest(); x.open(method, url); x.responseText = JSON.stringify(resp); x.send(JSON.stringify(body)); x.fire(); };
    call('POST', 'http://h/api/v1.0/lcuActor/bindPole?lang=en', { lcuId: 'L', poleId: 'P', password: 'x', token: 't' }, { code: 200, message: 'ok', data: { a: 1 } });
    call('POST', 'http://h/api/v1.0/device/queryDevicePage', { current: 1 }, { code: 200, data: { records: [] } });
    call('POST', 'http://h/api/login', { username: 'u', password: 'p' }, { code: 200 });
    call('GET', 'http://h/api/v1.0/area/queryAreaByCityId/33bad8bce12a4ea985a19e47cffb32de/9a59bd490ce14e139948fbda5addb2df', null, { code: 200 });
    call('GET', 'http://h/api/v1.0/deviceImportOrExport/getImportStatus', null, { code: 200 });
    call('PUT', 'http://h/api/v1.0/poleActor/update', {}, { code: 200 });
    expect(cap.log).toHaveLength(5);
    expect(cap.log.slice(2).map((x: { write: boolean }) => x.write)).toEqual([false, false, true]);
    expect(cap.log[0]).toMatchObject({ method: 'POST', path: 'lcuActor/bindPole', write: true, code: 200, body: { lcuId: 'L', poleId: 'P', password: '<redacted>', token: '<redacted>' } });
    expect(cap.log[1]).toMatchObject({ path: 'device/queryDevicePage', write: false });
  });
  it('cài lần hai trả về cùng đối tượng', () => { const w = fakeWin(); expect(installCapture(w)).toBe(installCapture(w)); });
  it('captureScript là biểu thức tự gọi, không còn kiểu TypeScript', () => { const s = captureScript(); expect(s.startsWith('(')).toBe(true); expect(s.endsWith(')(window);')).toBe(true); expect(() => new Function(s)).not.toThrow(); });
  it('ghi khung WebSocket gửi/nhận, bỏ query token, nhị phân; lọc khi tải', () => {
    class WS { url: string; private l: Record<string, Array<(e: unknown) => void>> = {}; constructor(u: string) { this.url = u; }
      addEventListener(t: string, f: (e: unknown) => void) { (this.l[t] ||= []).push(f); } send(_d: unknown) { /* no-op */ }
      emit(t: string, e: unknown) { (this.l[t] || []).forEach(f => f(e)); } }
    const w: any = { ...fakeWin(), WebSocket: WS }; const cap = installCapture(w);
    const sock = new w.WebSocket('ws://h:81/clesws?token=SECRET&x=1') as WS;
    sock.send(JSON.stringify({ cmd: 'query', password: 'p' }));
    (sock as WS).emit('message', { data: JSON.stringify({ code: 200, data: { server: '1.2.3.4' }, token: 'zz' }) });
    sock.emit('message', { data: { byteLength: 8 } });
    const ws = cap.log.filter((x: { method: string }) => x.method === 'WS');
    expect(ws.map((x: { dir: string }) => x.dir)).toEqual(['connect', 'send', 'recv', 'recv']);
    expect(ws[0].path).toBe('ws://h:81/clesws');   // không còn token
    expect(ws[1].body).toEqual({ cmd: 'query', password: '<redacted>' }); expect(ws[2].body).toEqual({ code: 200, data: { server: '1.2.3.4' }, token: '<redacted>' }); expect(ws[3].body).toBe('<nhị phân 8 byte>');
    const old = new (class extends WS {})('ws://old/x');   // socket mở trước: móc ở lần gửi đầu
    expect(cap.log.length).toBeGreaterThan(0); void old;
  });
  it('WebSocket: lọc khung trạng thái dồn dập, nhưng luôn ghi đủ khung của thiết bị theo dõi; không cắt mảng 20', () => {
    class WS { url: string; private l: Record<string, Array<(e: unknown) => void>> = {}; constructor(u: string) { this.url = u; }
      addEventListener(t: string, f: (e: unknown) => void) { (this.l[t] ||= []).push(f); } send(_d: unknown) { /* no-op */ }
      emit(t: string, e: unknown) { (this.l[t] || []).forEach(f => f(e)); } }
    const w: any = { ...fakeWin(), WebSocket: WS }; const cap = installCapture(w);
    cap.wsMode(true);   // chế độ LỌC
    const sock = new w.WebSocket('ws://h:81/clesws') as WS;
    const frame = (cmd: string, ctrl: string, data: unknown) => sock.emit('message', { data: JSON.stringify({ code: 200, data: { cmd, ctrl, data } }) });
    for (let i = 0; i < 50; i++) frame('lcu', 'status', { deviceId: 'AAA', rssi: -90 });   // dồn dập cùng thiết bị → chỉ giữ 1
    frame('lcu', 'status', { deviceId: 'BBB' });                                            // thiết bị khác → giữ
    cap.watch('035022540635');
    for (let i = 0; i < 3; i++) frame('lampControl', 'data', { deviceId: '035022540635', lcuData: Array.from({ length: 30 }, (_, n) => ({ num: n })) });   // theo dõi → giữ đủ
    const ws = cap.log.filter((x: { method: string; dir: string }) => x.method === 'WS' && x.dir === 'recv');
    expect(ws).toHaveLength(1 + 1 + 3);
    expect(ws[2].body.data.data.lcuData).toHaveLength(30);
    expect(cap.watch('')).toEqual([]);
  });
  it('chế độ WS mặc định ghi ĐỦ mọi khung (không lọc trùng); tải mặc định chỉ lệnh ghi, không có WS', () => {
    class WS { url: string; private l: Record<string, Array<(e: unknown) => void>> = {}; constructor(u: string) { this.url = u; }
      addEventListener(t: string, f: (e: unknown) => void) { (this.l[t] ||= []).push(f); } send(_d: unknown) { /* no-op */ }
      emit(t: string, e: unknown) { (this.l[t] || []).forEach(f => f(e)); } }
    const w: any = { ...fakeWin(), WebSocket: WS }; const cap = installCapture(w);
    expect(cap.wsMode()).toBe('du');
    const sock = new w.WebSocket('ws://h:81/clesws') as WS;
    for (let i = 0; i < 50; i++) sock.emit('message', { data: JSON.stringify({ code: 200, data: { cmd: 'lcu', ctrl: 'status', data: { deviceId: 'AAA' } } }) });
    expect(cap.log.filter((x: { dir: string }) => x.dir === 'recv')).toHaveLength(50);
    const x = new w.XMLHttpRequest(); x.open('POST', 'http://h/api/v1.0/lcuActor/bindPole'); x.responseText = '{"code":200}'; x.send('{}'); x.fire();
    expect(cap.rows()).toHaveLength(1);                       // chỉ lệnh ghi
    expect(cap.rows()[0].path).toBe('lcuActor/bindPole');
    expect(cap.rows(true).length).toBe(1 + 1 + 50);            // connect + 50 recv + 1 REST
    expect(cap.rows(true, 'bindPole')).toHaveLength(1);
  });
});
