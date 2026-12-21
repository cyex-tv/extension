import { afterEach, expect, it, vi } from 'vitest';
import { Reporter } from '../src/content/reporter';

afterEach(() => { vi.useRealTimers(); });
it('only counts while elected, releases on leave and allows the standby to take over', async () => {
  vi.useFakeTimers();
  let owner = '';
  const send = vi.fn(async (m: any) => {
    if (owner && owner !== m.ticket) return {retry:30};
    owner = m.leave ? '' : 'token';
    return {ticket: owner};
  });
  const a = new Reporter(send,'kick:3',()=>true);
  const b = new Reporter(send,'kick:3',()=>true);
  await vi.advanceTimersByTimeAsync(1600);
  expect(a.counting).toBe(true);
  expect(b.counting).toBe(false);
  a.add('5'); a.add('5');
  a.stop();
  expect(send.mock.calls.at(-1)?.[0]).toMatchObject({hits:[['5',2]],leave:true,ticket:'token'});
  await vi.advanceTimersByTimeAsync(38000);
  expect(b.counting).toBe(true);
  b.stop();
  expect(vi.getTimerCount()).toBe(0);
});
it('releases even when leaving while the server is granting a lease', async () => {
  vi.useFakeTimers();
  let grant!: (v:unknown) => void;
  const send = vi.fn().mockReturnValueOnce(new Promise(r => {grant=r;})).mockResolvedValue({});
  const r = new Reporter(send,'twitch:7',()=>true);
  await vi.advanceTimersByTimeAsync(1800);
  r.stop();
  grant({ticket:'new'});
  await vi.advanceTimersByTimeAsync(1);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ticket:'new',leave:true}));
  expect(vi.getTimerCount()).toBe(0);
});
