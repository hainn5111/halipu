import { describe, expect, it, vi } from 'vitest';
vi.mock('../../adapters/fonda', () => ({ listDeviceTypes: vi.fn(), listDevices: vi.fn(), projectIds: vi.fn() }));
import { withGeo } from './mapDevices';

const d = (o: object) => ({ id: 'a', uid: '', name: 'x', code: '', typeValue: 1, model: '', address: '', raw: {}, pid: 'p', ...o });
describe('withGeo', () => {
  it('bỏ thiết bị chưa có toạ độ', () => {
    const r = withGeo([d({ id: '1', lat: 10, lng: 106 }), d({ id: '2' }), d({ id: '3', lat: 10 })]);
    expect(r.map(x => x.id)).toEqual(['1']);
  });
});
