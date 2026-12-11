// ==UserScript==
// @name         SLCP – công cụ bắt/quét Fonda
// @namespace    slcp
// @version      2026.12.11.3
// @description  Bắt request (gồm WebSocket) + quét front-end/form template của Fonda gốc. Chỉ đọc; che token/mật khẩu.
// @match        http://159.138.45.45:81/*
// @run-at       document-start
// @grant        none
// ==/UserScript==
(function () {
  'use strict';
  var installCapture = function installCapture(win) {
  if (win.__capture) return win.__capture;
  const WRITE = /^(save|add|update|delete|remove|bind|associate|dissociate|connect|disconnect|set|place|copy|insert|relate|import|register|submit|move|clear|reset|check)/i;
  const SECRET = /pass|token|secret|authorization|cookie/i;
  const log = [];
  const scrub = (v, d = 0) => {
    if (d > 7) return "\u2026";
    if (Array.isArray(v)) return v.slice(0, 200).map((x) => scrub(x, d + 1));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET.test(k) ? "<redacted>" : scrub(x, d + 1)]));
    return typeof v === "string" && v.length > 1500 ? v.slice(0, 1500) + "\u2026" : v;
  };
  const parse = (s) => {
    if (s == null || s === "") return null;
    if (typeof s !== "string") return "<body kh\xF4ng ph\u1EA3i text>";
    try {
      return scrub(JSON.parse(s));
    } catch {
      return s.length > 1500 ? s.slice(0, 1500) + "\u2026" : s;
    }
  };
  const pathOf = (u) => {
    const m = /\/api\/(?:v[\d.]+\/)?([^?#]*)/.exec(String(u));
    return m ? m[1] : "";
  };
  const record = (method, url, body, status, resp) => {
    const path = pathOf(url);
    if (!path || /(^|\/)login/i.test(path)) return;
    const r = parse(resp);
    log.push({ t: (/* @__PURE__ */ new Date()).toISOString(), method: String(method).toUpperCase(), path, write: WRITE.test(path.split("/").filter((x) => !/^[0-9a-f]{32}$/i.test(x)).pop() || ""), body: parse(body), status, code: r?.code, message: r?.message, data: r?.data });
    badge();
  };
  const XHR = win.XMLHttpRequest.prototype, open = XHR.open, send = XHR.send;
  XHR.open = function(method, url, ...rest) {
    this.__c = { method, url };
    return open.call(this, method, url, ...rest);
  };
  XHR.send = function(body) {
    const c = this.__c;
    if (c) this.addEventListener("loadend", () => {
      try {
        record(c.method, c.url, body, this.status, this.responseText);
      } catch {
      }
    });
    return send.call(this, body);
  };
  if (typeof win.fetch === "function") {
    const f = win.fetch.bind(win);
    win.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input?.url, method = init?.method || input?.method || "GET";
      return f(input, init).then((res) => {
        try {
          res.clone().text().then((t) => record(method, url, init?.body, res.status, t));
        } catch {
        }
        return res;
      });
    };
  }
  const WS_MAX = 3e4, WS_GAP = 3e4;
  let wsCount = 0, wsSkipped = 0, watch = [], wsFilter = false;
  const lastSeen = {};
  const setWatch = (v) => {
    watch = (Array.isArray(v) ? v : String(v || "").split(/[\s,;]+/)).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    try {
      win.sessionStorage.setItem("slcp_cap_watch", watch.join(","));
    } catch {
    }
    badge();
  };
  try {
    const saved = win.sessionStorage.getItem("slcp_cap_watch");
    if (saved) watch = saved.split(",").filter(Boolean);
  } catch {
  }
  const wsRec = (dir, url, data) => {
    let body = null;
    if (typeof data === "string") body = parse(data);
    else if (data && typeof data.byteLength === "number") body = `<nh\u1ECB ph\xE2n ${data.byteLength} byte>`;
    else if (data && typeof data.size === "number") body = `<blob ${data.size} byte>`;
    if (wsFilter && dir === "recv" && body && typeof body === "object" && body.data && typeof body.data === "object" && body.data.cmd) {
      const x = body.data, dd = x.data;
      const watched = watch.length > 0 && (() => {
        const t = JSON.stringify(dd ?? "").toUpperCase();
        return watch.some((w) => t.indexOf(w) >= 0);
      })();
      if (!watched) {
        const key = x.cmd + "." + x.ctrl + "." + (dd && dd.deviceId || ""), now = Date.now();
        if (lastSeen[key] && now - lastSeen[key] < WS_GAP) {
          wsSkipped++;
          return;
        }
        lastSeen[key] = now;
      }
    }
    if (wsCount >= WS_MAX) {
      const i = log.findIndex((r) => r.method === "WS");
      if (i >= 0) log.splice(i, 1);
    } else wsCount++;
    log.push({ t: (/* @__PURE__ */ new Date()).toISOString(), method: "WS", dir, path: url, write: false, body });
    badge();
  };
  const hookWs = (ws) => {
    if (!ws || ws.__capHooked) return;
    ws.__capHooked = true;
    const u = String(ws.url || "").replace(/[?#].*$/, "");
    ws.__capUrl = u;
    try {
      ws.addEventListener("message", (e) => wsRec("recv", u, e.data));
      ws.addEventListener("close", (e) => wsRec("close", u, JSON.stringify({ code: e.code, reason: e.reason })));
    } catch {
    }
  };
  const WSC = win.WebSocket;
  if (typeof WSC === "function") {
    try {
      win.WebSocket = new Proxy(WSC, { construct(t, args) {
        const ws = new t(...args);
        hookWs(ws);
        wsRec("connect", String(args[0] || "").replace(/[?#].*$/, ""), null);
        return ws;
      } });
    } catch {
    }
    const origSend = WSC.prototype.send;
    WSC.prototype.send = function(d) {
      try {
        hookWs(this);
        wsRec("send", this.__capUrl || "", d);
      } catch {
      }
      return origSend.call(this, d);
    };
  }
  let el = null, el2 = null, el3 = null, el4 = null, el5 = null;
  function badge() {
    try {
      if (!win.document?.body) return;
      if (!el) {
        el = win.document.createElement("button");
        el.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483647;padding:8px 12px;border:0;border-radius:8px;background:#f59e0b;color:#111;font:600 13px sans-serif;cursor:pointer";
        el.onclick = () => api.download();
        win.document.body.appendChild(el);
        el2 = win.document.createElement("button");
        el2.style.cssText = "position:fixed;left:12px;bottom:52px;z-index:2147483647;padding:6px 10px;border:0;border-radius:8px;background:#38bdf8;color:#111;font:600 12px sans-serif;cursor:pointer";
        el2.onclick = () => api.download(true);
        win.document.body.appendChild(el2);
        el3 = win.document.createElement("button");
        el3.style.cssText = "position:fixed;left:12px;bottom:86px;z-index:2147483647;padding:6px 10px;border:0;border-radius:8px;background:#f87171;color:#111;font:600 12px sans-serif;cursor:pointer";
        el3.textContent = "\u{1F5D1} Xo\xE1 b\u1EA3n ghi";
        el3.onclick = () => api.clear();
        win.document.body.appendChild(el3);
        el4 = win.document.createElement("button");
        el4.style.cssText = "position:fixed;left:12px;bottom:120px;z-index:2147483647;padding:6px 10px;border:0;border-radius:8px;background:#a3e635;color:#111;font:600 12px sans-serif;cursor:pointer";
        el4.onclick = () => {
          const v = win.prompt("UID / deviceId c\u1EA7n theo d\xF5i (c\xE1ch nhau b\u1EB1ng d\u1EA5u ph\u1EA9y). \u0110\u1EC3 tr\u1ED1ng = b\u1ECF theo d\xF5i.", watch.join(","));
          if (v !== null) api.watch(v);
        };
        win.document.body.appendChild(el4);
        el5 = win.document.createElement("button");
        el5.style.cssText = "position:fixed;left:12px;bottom:154px;z-index:2147483647;padding:6px 10px;border:0;border-radius:8px;background:#c4b5fd;color:#111;font:600 12px sans-serif;cursor:pointer";
        el5.onclick = () => api.wsMode(!wsFilter);
        win.document.body.appendChild(el5);
      }
      if (el5) el5.textContent = wsFilter ? "WS: L\u1ECCC khung tr\xF9ng (b\u1EA5m \u0111\u1EC3 ghi \u0110\u1EE6)" : "WS: ghi \u0110\u1EE6 m\u1ECDi khung (b\u1EA5m \u0111\u1EC3 l\u1ECDc)";
      if (el4) el4.textContent = watch.length ? `\u{1F441} Theo d\xF5i: ${watch.join(", ")}` : "\u{1F441} Theo d\xF5i thi\u1EBFt b\u1ECB\u2026";
      el.textContent = `\u2B07 Capture: ${log.filter((x) => x.write).length} ghi / ${log.length} t\u1ED5ng`;
      if (el2) el2.textContent = `\u2B07 T\u1EA3i t\u1EA5t c\u1EA3 (${log.length}: ${log.filter((x) => x.method === "WS").length} WS, g\u1ED3m truy v\u1EA5n; b\u1ECF l\u1ECDc ${wsSkipped} khung tr\xF9ng)`;
    } catch {
    }
  }
  const api = {
    log,
    /** Tải JSON. Mặc định chỉ các request "ghi"; `download(true)` tải tất cả (gồm truy vấn và khung WebSocket); `download(true, 'smartBox|queryParam')` chỉ các dòng có path khớp. */
    /** Các dòng sẽ được tải: mặc định chỉ request "ghi" (KHÔNG có khung WS); `all` = tất cả; `only` = lọc theo path. */
    rows(all = false, only) {
      let rows = all ? log : log.filter((x) => x.write);
      if (only) {
        const re = typeof only === "string" ? new RegExp(only, "i") : only;
        rows = rows.filter((x) => re.test(x.path || ""));
      }
      return rows;
    },
    /** `wsMode(true)` = lọc khung trùng; `wsMode(false)` = ghi ĐỦ mọi khung (mặc định). Trả về chế độ hiện tại. */
    wsMode(filter) {
      if (filter !== void 0) wsFilter = !!filter;
      badge();
      return wsFilter ? "loc" : "du";
    },
    download(all = false, only) {
      const rows = api.rows(all, only);
      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
      const a = win.document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `fonda-capture-${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-")}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    },
    /** Theo dõi các UID/deviceId (chuỗi cách nhau dấu phẩy hoặc mảng): khung WebSocket có chứa chúng luôn được ghi đủ. `watch('')` để bỏ. */
    watch(v) {
      setWatch(v);
      return watch.slice();
    },
    clear() {
      log.length = 0;
      wsCount = 0;
      wsSkipped = 0;
      badge();
    }
  };
  win.__capture = api;
  badge();
  return api;
};
  var scanFrontend = function scanFrontend(win) {
  const KEYS = [
    "KXHL",
    "kmFactory",
    "powerProtocol",
    "rtuType",
    "gatewayTypes",
    "lampTypes",
    "powerTypes",
    "poleArmType",
    "poleTypeValue",
    "meterType",
    "currentP",
    "dimmingLevel",
    "functionList",
    "protocolValue",
    "Constant Current Drive Power",
    "Led Lamp",
    "Willow",
    "RTU 200",
    "RTU500",
    "RF/F2",
    "CAT1/F2",
    "FEMS",
    "Single arm lamp",
    "Magnolia",
    "rtuTypeArr",
    "gatewayTypeArr",
    "gatewayTypesArr",
    "rtuTypeOptions",
    "concentratorType",
    "queryDictionaryByKey)(99",
    "queryDictionaryByKey)(119",
    "queryDictionaryByKey)(55",
    "queryDictionaryByKey)(20",
    "queryDictionaryByKey)(15",
    "queryDictionaryByKey)(21",
    "RTU200",
    "RTU700",
    "RTU150",
    "RTU190",
    "poleTypeArr",
    "poleArmTypeArr",
    "hasFactoryDeviceType",
    "table.D4I",
    "protocolModelChange"
  ];
  const doc = win.document;
  const urls = /* @__PURE__ */ new Set();
  for (const s of Array.from(doc.scripts)) if (s.src) urls.add(s.src);
  for (const e of win.performance.getEntriesByType("resource")) if (/\.(js|json)(\?|$)/i.test(e.name) && e.name.startsWith(win.location.origin)) urls.add(e.name);
  const out = { origin: win.location.origin, scannedAt: (/* @__PURE__ */ new Date()).toISOString(), files: [], keys: {} };
  for (const k of KEYS) out.keys[k] = { total: 0, files: [], samples: [] };
  const run = async () => {
    for (const url of urls) {
      let text = "";
      try {
        const r = await win.fetch(url, { credentials: "same-origin" });
        text = await r.text();
      } catch {
        out.files.push({ url, error: true });
        continue;
      }
      out.files.push({ url, size: text.length });
      for (const k of KEYS) {
        let i = text.indexOf(k), n = 0;
        while (i >= 0) {
          n++;
          const rec = out.keys[k];
          if (rec.samples.length < 12) {
            const s = text.slice(Math.max(0, i - 260), i + 340).replace(/\s+/g, " ");
            if (!/("[A-Za-z0-9_]+":"[^"]{2,}",){3}/.test(s) && !rec.samples.includes(s)) rec.samples.push(s);
          }
          i = text.indexOf(k, i + k.length);
        }
        if (n) {
          out.keys[k].total += n;
          out.keys[k].files.push({ url, count: n });
        }
      }
    }
    const summary = KEYS.map((k) => `${k}: ${out.keys[k].total}`).join(" | ");
    out.summary = summary;
    win.console.log("Qu\xE9t front-end xong:", summary);
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
    const a = doc.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `fonda-frontend-scan-${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    return out;
  };
  return run();
};
  var scanForms = function scanForms(win) {
  const doc = win.document, urls = /* @__PURE__ */ new Set();
  for (const s of Array.from(doc.scripts)) if (s.src) urls.add(s.src);
  for (const e of win.performance.getEntriesByType("resource")) if (/\.js(\?|$)/i.test(e.name) && e.name.startsWith(win.location.origin)) urls.add(e.name);
  const balanced = (t, open, max = 6e4) => {
    let d = 0, q = "";
    for (let i = open; i < Math.min(t.length, open + max); i++) {
      const c = t[i];
      if (q) {
        if (c === "\\") i++;
        else if (c === q) q = "";
        continue;
      }
      if (c === '"' || c === "'" || c === "`") {
        q = c;
        continue;
      }
      if (c === "{") d++;
      else if (c === "}") {
        d--;
        if (d === 0) return t.slice(open, i + 1);
      }
    }
    return t.slice(open, open + max);
  };
  const out = { origin: win.location.origin, scannedAt: (/* @__PURE__ */ new Date()).toISOString(), forms: [] };
  const run = async () => {
    for (const url of urls) {
      let t = "";
      try {
        t = await (await win.fetch(url, { credentials: "same-origin" })).text();
      } catch {
        continue;
      }
      let i = t.indexOf('dataForm:{protocolId:"",protocolValue:-1,useTag:null');
      while (i >= 0) {
        const form = { url, dataForm: balanced(t, t.indexOf("{", i + "dataForm:".length - 1)).slice(0, 4e3) };
        const r = t.lastIndexOf("rules:{", i);
        if (r >= 0 && i - r < 2e4) form.rules = balanced(t, r + 6);
        const around = t.slice(Math.max(0, i - 25e3), i + 12e4);
        const fields = {};
        const re = /expression:"(dataForm\.(?:deviceConfig\.|protocol|deviceType|deviceModelName|remark|deviceSystem)[A-Za-z0-9_.]*)"/g;
        let m;
        let total = 0;
        while ((m = re.exec(t)) && total < 800) {
          const f = m[1], bef = t.slice(Math.max(0, m.index - 1600), m.index), fi = bef.lastIndexOf('a("el-form-item"');
          if (fi < 0) continue;
          const head = bef.slice(Math.max(0, fi - 260), fi).replace(/\s+/g, " "), seg = bef.slice(fi);
          const label = (/label:e\.\$t\("([^"]+)"\)/.exec(seg) || [])[1] || "", prop = (/prop:"([^"]+)"/.exec(seg) || [])[1] || "";
          const list = fields[f] || (fields[f] = []);
          if (!list.some((x) => x.head === head)) {
            list.push({ head, label, prop, seg: (seg + t.slice(m.index, m.index + 700)).replace(/\s+/g, " ").slice(0, 2600) });
            total++;
          }
        }
        form.fields = fields;
        form.typeConditions = Array.from(new Set(t.match(/(\[[\d,]+\]\.includes\(e\.dataForm\.deviceTypeValue\)|\d+===e\.dataForm\.deviceTypeValue|e\.dataForm\.deviceTypeValue===\d+)/g) || [])).slice(0, 200);
        {
          const ds = t.lastIndexOf("data:function(){", i), te = t.indexOf("t.default=", i + 2e4);
          form.component = t.slice(Math.max(0, ds >= 0 ? ds : i - 6e3), te > 0 ? Math.min(te + 20, (ds >= 0 ? ds : i) + 14e4) : i + 11e4);
        }
        const sv = around.indexOf("save:function(e){");
        if (sv >= 0) form.save = around.slice(sv, sv + 3500);
        const cf = around.indexOf("confirm:function(e){");
        if (cf >= 0) form.confirm = around.slice(cf, cf + 2500);
        out.forms.push(form);
        i = t.indexOf('dataForm:{protocolId:"",protocolValue:-1,useTag:null', i + 10);
      }
    }
    win.console.log("Qu\xE9t form template xong:", out.forms.length, "form");
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
    const a = doc.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `fonda-form-scan-${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    return out;
  };
  return run();
};
  installCapture(window);                                  // nút cam/xanh ở góc trái dưới; log nằm trong window.__capture
  window.__scanFrontend = function () { return scanFrontend(window); };   // gõ trong Console: __scanFrontend()  → tải fonda-frontend-scan-….json
  window.__scanForms = function () { return scanForms(window); };         // gõ trong Console: __scanForms()     → tải fonda-form-scan-….json
  console.log('[SLCP] đã nạp công cụ: __capture, __scanFrontend(), __scanForms()');
})();
