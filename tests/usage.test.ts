// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { REPORT } from '../src/content/reporter';
import { updateBook, type RecordBook, storeKey } from '../src/usage';
import { UsageCounter } from '../src/content/usage';
import type { EmoteSet } from '../src/providers/types';

it('ignores other tabs until the first tab leaves and drops expired days', () => {
  const book: RecordBook = {enabled:true, last:0, since:1, days:[]};
  const hits = [{id:'92',name:'Wave',count:2}];
  const now = 100000;
  expect(updateBook(book,hits,1,now)).toBe(true);
  expect(updateBook(book,hits,2,now+10000)).toBe(false);
  expect(updateBook(book,hits,2,now+26000)).toBe(true);
  expect(book.days[0]?.hits[0]?.count).toBe(4);
  updateBook(book,[],2,now + 30 * 86400000);
  expect(book.days).toHaveLength(0);
  book.enabled=false;
  expect(updateBook(book,hits,2,now)).toBe(false);
});

it('counts channel matches only after opt-in and ignores duplicate Twitch messages', async () => {
  const send=vi.fn(async (_m: unknown) => true);
  const counter=new UsageCounter(send);
  counter.watch({platform:'twitch',id:'52',login:'test'}, {get: async () => ({}),set: async()=>{}});
  await Promise.resolve();
  const root=document.createElement('div');
  root.innerHTML=['12','12','34'].map((id)=>'<span class="cyextv-emote" data-provider="cyextv" data-id="'+id+'" data-name="Wave"></span>').join('');
  const set: EmoteSet={provider:'cyextv',scope:'channel',emotes:[{id:'12',name:'Wave',provider:'cyextv',images:[],animated:false,zeroWidth:false}]};
  counter.observe(root,set,'a');
  counter.flush();
  expect(send).not.toHaveBeenCalled();
  counter.changed({[storeKey('twitch:52')]:{newValue:{enabled:true,since:5}}});
  counter.observe(root,set,'b');
  counter.observe(root,set,'b');
  counter.stop();
  expect(send).toHaveBeenLastCalledWith({type:'cyextv-usage-v1',channel:'twitch:52',action:'record',since:5,hits:[{id:'12',name:'Wave',count:2}]});
});

it('sends only counts from the active set and releases on a channel change', async () => {
  vi.useFakeTimers();
  try {
    const send = vi.fn(async (_m: unknown) => ({ticket:'one'}));
    const counter = new UsageCounter(send);
    const storage = {get:async () => ({}), set:async () => {}};
    const set: EmoteSet={provider:'cyextv',scope:'channel',emotes:[{id:'12',name:'Wave',provider:'cyextv',images:[],animated:false,zeroWidth:false}]};
    const body = document.createElement('div');
    body.innerHTML = 'secret <span class="cyextv-emote" data-provider="cyextv" data-id="12" data-name="Wave"></span>';
    counter.watch({platform:'twitch',id:'52',login:'test'}, storage, () => true);
    await vi.advanceTimersByTimeAsync(1600);
    counter.observe(body,set,'message');
    counter.observe(body,set,'message');
    counter.watch({platform:'kick',id:'42',login:'next'},storage);
    expect(send).toHaveBeenLastCalledWith({type:REPORT,channel:'twitch:52',ticket:'one',leave:true,hits:[['12',1]]});
    expect(counter.enabled).toBe(false);
    counter.stop();
  } finally { vi.useRealTimers(); }
});
