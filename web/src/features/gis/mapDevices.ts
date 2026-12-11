import { listDeviceTypes, listDevices, projectIds } from '../../adapters/fonda';
import { categoryOf } from '../../adapters/fonda/mappers';
import type { DeviceItem } from '../../core/types';

// Chỉ ĐỌC. Thiết bị có toạ độ để vẽ lên bản đồ GIS: RTU (chế độ Thiết bị) và cột đèn (chế độ Cột).
export type MapDevice = DeviceItem & { pid: string; lat: number; lng: number };
export type MapKind = 'rtu' | 'pole';

const POLE_TYPE = /lamp\s*pole/i;

/** Chỉ giữ thiết bị có toạ độ hợp lệ (hàm thuần, có test). */
export function withGeo(items: Array<DeviceItem & { pid: string }>): MapDevice[] {
  return items.filter((d): d is MapDevice => d.lat !== undefined && d.lng !== undefined);
}

export async function loadMapDevices(kind: MapKind): Promise<MapDevice[]> {
  const out: Array<DeviceItem & { pid: string }> = [];
  for (const pid of await projectIds()) {
    for (const t of await listDeviceTypes(pid)) {
      const ok = kind === 'pole' ? POLE_TYPE.test(t.name) : categoryOf(t.name) === 'gateway'   // RTU = Gateway + Concentrator;
      if (ok) out.push(...(await listDevices(pid, t.value)).map(d => ({ ...d, pid })));
    }
  }
  return withGeo(out);
}
