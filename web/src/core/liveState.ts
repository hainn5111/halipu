import type { LampData, LampState, Packet, RtEvent } from '../adapters/fonda/realtime';

// Trạng thái realtime của từng LCU (gom từ các khung tin). THUẦN, không phụ thuộc mạng/trình duyệt → kiểm thử được.
export interface LcuLive {
  lamps: Record<number, LampState & { at: number }>;
  data: Record<number, LampData & { at: number }>;
  unicast?: { text: string; at: number };
  /** Gói tin thô MỚI NHẤT theo loại khung ("cmd/ctrl") — hiển thị đầy đủ mọi trường. */
  packets?: Record<string, { at: number; data: Record<string, unknown> }>;
}

/** Trả bản MỚI của bảng trạng thái sau khi áp một sự kiện (không sửa object cũ). */
export function applyEvent(prev: Record<string, LcuLive>, e: RtEvent, at = Date.now()): Record<string, LcuLive> {
  const cur = prev[e.lcuId] ?? { lamps: {}, data: {} };
  const next: LcuLive = { ...cur };
  if (e.kind === 'status') { next.lamps = { ...cur.lamps }; for (const l of e.lamps) next.lamps[l.num] = { ...l, at }; }
  else if (e.kind === 'data') { next.data = { ...cur.data }; for (const d of e.data) next.data[d.num] = { ...d, at }; }
  else next.unicast = { text: e.text, at };
  return { ...prev, [e.lcuId]: next };
}

/** Ghi gói thô mới nhất của thiết bị (theo UID). THUẦN. */
export function applyPacket(prev: Record<string, LcuLive>, p: Packet, at = Date.now()): Record<string, LcuLive> {
  const cur = prev[p.deviceId] ?? { lamps: {}, data: {} };
  return { ...prev, [p.deviceId]: { ...cur, packets: { ...cur.packets, [p.key]: { at, data: p.data } } } };
}
