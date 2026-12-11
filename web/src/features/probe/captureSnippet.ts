/* eslint-disable @typescript-eslint/no-explicit-any */
// Đoạn script BẮT REQUEST để dán vào Console của trang Fonda GỐC (khác origin với web này nên không thể hook từ đây).
// Chỉ ghi: method, đường dẫn API, body gửi đi, mã/thông điệp/dữ liệu trả về. KHÔNG đọc header (token) và che mọi khoá giống
// pass/token/secret/authorization/cookie. Bỏ qua /login. Hàm này TỰ CHỨA (không dùng biến ngoài) vì được sao chép qua toString().
export function installCapture(win: any): any {
  if (win.__capture) return win.__capture;
  // Phân loại theo TÊN PHƯƠNG THỨC (đoạn cuối không phải id 32 hex): bắt đầu bằng động từ ghi. getImportStatus / query* không tính.
  const WRITE = /^(save|add|update|delete|remove|bind|associate|dissociate|connect|disconnect|set|place|copy|insert|relate|import|register|submit|move|clear|reset|check)/i;
  const SECRET = /pass|token|secret|authorization|cookie/i;
  const log: any[] = [];
  const scrub = (v: any, d = 0): any => {
    if (d > 7) return '…';
    if (Array.isArray(v)) return v.slice(0, 200).map(x => scrub(x, d + 1));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET.test(k) ? '<redacted>' : scrub(x, d + 1)]));
    return typeof v === 'string' && v.length > 1500 ? v.slice(0, 1500) + '…' : v;
  };
  const parse = (s: any): any => {
    if (s == null || s === '') return null;
    if (typeof s !== 'string') return '<body không phải text>';
    try { return scrub(JSON.parse(s)); } catch { return s.length > 1500 ? s.slice(0, 1500) + '…' : s; }
  };
  const pathOf = (u: string) => { const m = /\/api\/(?:v[\d.]+\/)?([^?#]*)/.exec(String(u)); return m ? m[1] : ''; };
  const record = (method: string, url: string, body: any, status: number, resp: any) => {
    const path = pathOf(url);
    if (!path || /(^|\/)login/i.test(path)) return;
    const r = parse(resp);
    log.push({ t: new Date().toISOString(), method: String(method).toUpperCase(), path, write: WRITE.test(path.split('/').filter((x: string) => !/^[0-9a-f]{32}$/i.test(x)).pop() || ''), body: parse(body), status, code: r?.code, message: r?.message, data: r?.data });
    badge();
  };
  const XHR = win.XMLHttpRequest.prototype, open = XHR.open, send = XHR.send;
  XHR.open = function (this: any, method: string, url: string, ...rest: any[]) { this.__c = { method, url }; return open.call(this, method, url, ...rest); };
  XHR.send = function (this: any, body: any) {
    const c = this.__c;
    if (c) this.addEventListener('loadend', () => { try { record(c.method, c.url, body, this.status, this.responseText); } catch { /* bỏ qua */ } });
    return send.call(this, body);
  };
  if (typeof win.fetch === 'function') {
    const f = win.fetch.bind(win);
    win.fetch = (input: any, init: any) => {
      const url = typeof input === 'string' ? input : input?.url, method = init?.method || input?.method || 'GET';
      return f(input, init).then((res: any) => { try { res.clone().text().then((t: string) => record(method, url, init?.body, res.status, t)); } catch { /* bỏ qua */ } return res; });
    };
  }
  // ---- WebSocket: ghi cả khung GỬI và NHẬN (kết quả lệnh thiết bị thường về qua đây, không nằm trong phản hồi HTTP) ----
  // Mạng đẩy RẤT nhiều khung trạng thái (lcu/pole/smartBox/dtu…, hàng chục khung/giây) → trước đây bộ ghi đầy 4000 khung sau ~12 phút rồi bỏ hết phần còn lại,
  // làm mất đúng khung trả về của lệnh query. Nay: (1) khung của thiết bị đang THEO DÕI (uid/deviceId) luôn được ghi đủ; (2) khung khác cùng cmd.ctrl.deviceId chỉ ghi tối đa
  // 1 lần/30 giây; (3) bộ đệm vòng: quá WS_MAX thì bỏ khung WebSocket cũ nhất chứ không ngừng ghi.
  // HAI LOẠI BẮT, tách bạch: (a) "Capture ghi" = nút cam, chỉ các request ghi (không có khung WS); (b) "Tải tất cả" = mọi request + khung WS. Với WS có 2 chế độ (nút tím):
  // ĐỦ (mặc định) = ghi MỌI khung nhận/gửi, không lọc; LỌC = bỏ khung trạng thái trùng (1/30 giây/thiết bị) trừ thiết bị đang theo dõi — dùng khi cần chạy lâu.
  const WS_MAX = 30000, WS_GAP = 30000;
  let wsCount = 0, wsSkipped = 0, watch: string[] = [], wsFilter = false;
  const lastSeen: Record<string, number> = {};
  const setWatch = (v: any) => {
    watch = (Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/)).map((x: any) => String(x).trim().toUpperCase()).filter(Boolean);
    try { win.sessionStorage.setItem('slcp_cap_watch', watch.join(',')); } catch { /* bỏ qua */ }
    badge();
  };
  try { const saved = win.sessionStorage.getItem('slcp_cap_watch'); if (saved) watch = saved.split(',').filter(Boolean); } catch { /* bỏ qua */ }
  const wsRec = (dir: string, url: string, data: any) => {
    let body: any = null;
    if (typeof data === 'string') body = parse(data);
    else if (data && typeof data.byteLength === 'number') body = `<nhị phân ${data.byteLength} byte>`;
    else if (data && typeof data.size === 'number') body = `<blob ${data.size} byte>`;
    if (wsFilter && dir === 'recv' && body && typeof body === 'object' && body.data && typeof body.data === 'object' && body.data.cmd) {
      const x = body.data, dd = x.data;
      const watched = watch.length > 0 && (() => { const t = JSON.stringify(dd ?? '').toUpperCase(); return watch.some(w => t.indexOf(w) >= 0); })();
      if (!watched) {
        const key = x.cmd + '.' + x.ctrl + '.' + ((dd && dd.deviceId) || ''), now = Date.now();
        if (lastSeen[key] && now - lastSeen[key] < WS_GAP) { wsSkipped++; return; }
        lastSeen[key] = now;
      }
    }
    if (wsCount >= WS_MAX) { const i = log.findIndex((r: any) => r.method === 'WS'); if (i >= 0) log.splice(i, 1); } else wsCount++;
    log.push({ t: new Date().toISOString(), method: 'WS', dir, path: url, write: false, body }); badge();
  };
  const hookWs = (ws: any) => {
    if (!ws || ws.__capHooked) return; ws.__capHooked = true;
    const u = String(ws.url || '').replace(/[?#].*$/, '');   // bỏ query (có thể chứa token)
    ws.__capUrl = u;
    try {
      ws.addEventListener('message', (e: any) => wsRec('recv', u, e.data));
      ws.addEventListener('close', (e: any) => wsRec('close', u, JSON.stringify({ code: e.code, reason: e.reason })));
    } catch { /* bỏ qua */ }
  };
  const WSC = win.WebSocket;
  if (typeof WSC === 'function') {
    // socket MỚI: móc ngay khi tạo; socket ĐÃ MỞ từ trước: móc ở lần gửi đầu tiên (không liệt kê được socket cũ)
    try { win.WebSocket = new Proxy(WSC, { construct(t: any, args: any[]) { const ws = new t(...args); hookWs(ws); wsRec('connect', String(args[0] || '').replace(/[?#].*$/, ''), null); return ws; } }); } catch { /* bỏ qua */ }
    const origSend = WSC.prototype.send;
    WSC.prototype.send = function (this: any, d: any) { try { hookWs(this); wsRec('send', this.__capUrl || '', d); } catch { /* bỏ qua */ } return origSend.call(this, d); };
  }
  let el: any = null, el2: any = null, el3: any = null, el4: any = null, el5: any = null;
  function badge() {
    try {
      if (!win.document?.body) return;
      if (!el) {
        el = win.document.createElement('button');
        el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483647;padding:8px 12px;border:0;border-radius:8px;background:#f59e0b;color:#111;font:600 13px sans-serif;cursor:pointer';
        el.onclick = () => api.download();
        win.document.body.appendChild(el);
        // Nút thứ hai: tải TẤT CẢ request (kể cả truy vấn/đọc) — để xem dữ liệu mà màn hình không hiện trực tiếp
        el2 = win.document.createElement('button');
        el2.style.cssText = 'position:fixed;left:12px;bottom:52px;z-index:2147483647;padding:6px 10px;border:0;border-radius:8px;background:#38bdf8;color:#111;font:600 12px sans-serif;cursor:pointer';
        el2.onclick = () => api.download(true);
        win.document.body.appendChild(el2);
        // Nút thứ ba: xoá toàn bộ bản ghi để bắt lại từ đầu
        el3 = win.document.createElement('button');
        el3.style.cssText = 'position:fixed;left:12px;bottom:86px;z-index:2147483647;padding:6px 10px;border:0;border-radius:8px;background:#f87171;color:#111;font:600 12px sans-serif;cursor:pointer';
        el3.textContent = '🗑 Xoá bản ghi';
        el3.onclick = () => api.clear();
        win.document.body.appendChild(el3);
        // Nút thứ tư: nhập UID/deviceId cần THEO DÕI — khung WebSocket của các thiết bị này được ghi đủ, không bị lọc
        el4 = win.document.createElement('button');
        el4.style.cssText = 'position:fixed;left:12px;bottom:120px;z-index:2147483647;padding:6px 10px;border:0;border-radius:8px;background:#a3e635;color:#111;font:600 12px sans-serif;cursor:pointer';
        el4.onclick = () => { const v = win.prompt('UID / deviceId cần theo dõi (cách nhau bằng dấu phẩy). Để trống = bỏ theo dõi.', watch.join(',')); if (v !== null) api.watch(v); };
        win.document.body.appendChild(el4);
        // Nút thứ năm: chuyển chế độ WebSocket ĐỦ ↔ LỌC khung trùng
        el5 = win.document.createElement('button');
        el5.style.cssText = 'position:fixed;left:12px;bottom:154px;z-index:2147483647;padding:6px 10px;border:0;border-radius:8px;background:#c4b5fd;color:#111;font:600 12px sans-serif;cursor:pointer';
        el5.onclick = () => api.wsMode(!wsFilter);
        win.document.body.appendChild(el5);
      }
      if (el5) el5.textContent = wsFilter ? 'WS: LỌC khung trùng (bấm để ghi ĐỦ)' : 'WS: ghi ĐỦ mọi khung (bấm để lọc)';
      if (el4) el4.textContent = watch.length ? `👁 Theo dõi: ${watch.join(', ')}` : '👁 Theo dõi thiết bị…';
      el.textContent = `⬇ Capture: ${log.filter(x => x.write).length} ghi / ${log.length} tổng`;
      if (el2) el2.textContent = `⬇ Tải tất cả (${log.length}: ${log.filter(x => x.method === 'WS').length} WS, gồm truy vấn; bỏ lọc ${wsSkipped} khung trùng)`;
    } catch { /* bỏ qua */ }
  }
  const api = {
    log,
    /** Tải JSON. Mặc định chỉ các request "ghi"; `download(true)` tải tất cả (gồm truy vấn và khung WebSocket); `download(true, 'smartBox|queryParam')` chỉ các dòng có path khớp. */
    /** Các dòng sẽ được tải: mặc định chỉ request "ghi" (KHÔNG có khung WS); `all` = tất cả; `only` = lọc theo path. */
    rows(all = false, only?: string | RegExp) {
      let rows = all ? log : log.filter((x: any) => x.write);
      if (only) { const re = typeof only === 'string' ? new RegExp(only, 'i') : only; rows = rows.filter((x: any) => re.test(x.path || '')); }
      return rows;
    },
    /** `wsMode(true)` = lọc khung trùng; `wsMode(false)` = ghi ĐỦ mọi khung (mặc định). Trả về chế độ hiện tại. */
    wsMode(filter?: boolean) { if (filter !== undefined) wsFilter = !!filter; badge(); return wsFilter ? 'loc' : 'du'; },
    download(all = false, only?: string | RegExp) {
      const rows = api.rows(all, only);
      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
      const a = win.document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `fonda-capture-${new Date().toISOString().replace(/[:.]/g, '-')}.json`; a.click(); URL.revokeObjectURL(a.href);
    },
    /** Theo dõi các UID/deviceId (chuỗi cách nhau dấu phẩy hoặc mảng): khung WebSocket có chứa chúng luôn được ghi đủ. `watch('')` để bỏ. */
    watch(v: any) { setWatch(v); return watch.slice(); },
    clear() { log.length = 0; wsCount = 0; wsSkipped = 0; badge(); },
  };
  win.__capture = api; badge();
  return api;
}

/** Mã để dán vào Console của trang Fonda gốc. */
export const captureScript = (): string => `(${installCapture.toString()})(window);`;
