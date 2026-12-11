import { listDeviceTypes, listDevices, projectIds } from '../../adapters/fonda';
import { categoryOf } from '../../adapters/fonda/mappers';
import type { DeviceItem, DeviceType } from '../../core/types';

// Chỉ ĐỌC. Thiết bị có toạ độ để vẽ lên bản đồ GIS: RTU (chế độ Thiết bị) và cột đèn (chế độ Cột).
export type MapDevice = DeviceItem & { pid: string; lat: number; lng: number };
export type MapKind = 'rtu' | 'pole';

const POLE_TYPE = /lamp\s*pole/i;

/** Chỉ giữ thiết bị có toạ độ hợp lệ (hàm thuần, có test). */
export function withGeo(items: Array<DeviceItem & { pid: string }>): MapDevice[] {
  return items.filter((d): d is MapDevice => d.lat !== undefined && d.lng !== undefined);
}

const typesMemo = new Map<string, Promise<DeviceType[]>>();   // loại thiết bị ít đổi: đọc 1 lần cho cả RTU và cột
const typesOf = (pid: string) => { let p = typesMemo.get(pid); if (!p) { p = listDeviceTypes(pid).catch(e => { typesMemo.delete(pid); throw e; }); typesMemo.set(pid, p); } return p; };

/** Các dự án và các loại chạy SONG SONG (trước đây tuần tự từng loại → chậm, lại chặn LCU). */
export async function loadMapDevices(kind: MapKind): Promise<MapDevice[]> {
  const perProject = await Promise.all((await projectIds()).map(async pid => {
    const types = (await typesOf(pid)).filter(t => (kind === 'pole' ? POLE_TYPE.test(t.name) : categoryOf(t.name) === 'gateway'));   // RTU = Gateway + Concentrator
    const lists = await Promise.all(types.map(t => listDevices(pid, t.value)));
    return lists.flat().map(d => ({ ...d, pid }));
  }));
  return withGeo(perProject.flat());
}
