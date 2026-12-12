import { describe, expect, it } from 'vitest';
import type { JournalStorage, WriteAheadLog } from './journal';
import { applyPatch, compact, emptyJournal, parseDiary, type Journal, type Patch, type Records } from './model';
import { openAccountDiary, type AccountDiary, type CloudApi } from './sync';

const monday = '2026-12-14|base|d0';
const tuesday = '2026-12-15|base|d0';
const workout = (key: string, name: string) => ({date: key.slice(0,10), name, ex:[], finished:true});

function storage(): JournalStorage {
  const entries = new Map<string,Journal>();
  return {
    async read(owner) {return structuredClone(entries.get(owner) ?? null);},
    async replace(owner,expected,next) {
      if ((entries.get(owner)?.generation ?? null) !== expected) return false;
      if (next) entries.set(owner,structuredClone(next));
      else entries.delete(owner);
      return true;
    },
  };
}

function server() {
  let records: Records = {};
  const applied = new Set<string>();
  let lostResponse = false;
  let online = true;
  let n = 0;
  const api: CloudApi = {
    async read() {
      if (!online) throw new Error('Offline');
      return structuredClone(records);
    },
    async apply(patch) {
      if (!online) throw new Error('Offline');
      if (applied.has(patch.id)) return {status:'applied'};
      const keys = patch.records.filter(entry => (records[entry.key]?.revision ?? 0) !== entry.revision).map(entry => entry.key);
      if (keys.length) return {status:'conflict',keys};
      records = applyPatch(records,patch);
      applied.add(patch.id);
      if (lostResponse) {
        lostResponse = false;
        throw new Error('Response lost after commit');
      }
      return {status:'applied'};
    },
  };
  const open = (account = 'me', journal = storage()) =>
    openAccountDiary({account,api,storage:journal,online:()=>online,uuid:()=>String(++n),notify:()=>{}});
  return {api,open,offline(){online=false;},online(){online=true;},loseResponse(){lostResponse=true;}};
}

async function record(diary: AccountDiary, key: string, name: string) {
  const current = diary.read()!;
  const state = parseDiary(current);
  state.sessions[key] = workout(key,name);
  expect(await diary.write(state,current).result).toBe(true);
}

describe('cloud workout diary', () => {
  it('queues an offline set change across reloads and restores the account in a clean cache', async () => {
    const cloud = server();
    const local = storage();
    const first = await cloud.open('a',local);
    cloud.offline();
    await record(first,monday,'Offline workout');
    expect(await local.read('a')).toMatchObject({pending:[{records:[{key:monday}]}]});
    await first.close(true);
    const reopened = await cloud.open('a',local);
    expect(parseDiary(reopened.read()!).sessions[monday].name).toBe('Offline workout');
    cloud.online();
    await reopened.synchronize();
    expect(reopened.getStatus()).toMatchObject({status:'synced',pending:0});
    const clean = await cloud.open('a');
    expect(parseDiary(clean.read()!).sessions[monday].name).toBe('Offline workout');
  });

  it('does not surface the pending local diary of a different account', async () => {
    const local = storage();
    const a = server();
    const one = await a.open('a',local);
    a.offline();
    await record(one,monday,'Private');
    await one.close(true);
    const two = await server().open('b',local);
    expect(parseDiary(two.read()!).sessions).toEqual({});
    expect((await local.read('a'))?.pending).toHaveLength(1);
    expect(two.getStatus().pending).toBe(0);
  });

  it('merges independent workouts from two devices without overwriting either', async () => {
    const cloud = server();
    const first = await cloud.open();
    const second = await cloud.open();
    cloud.offline();
    await record(first,monday,'First');
    await record(second,tuesday,'Second');
    cloud.online();
    await first.synchronize();
    await second.synchronize();
    const data = await cloud.api.read();
    expect(data[monday].value?.name).toBe('First');
    expect(data[tuesday].value?.name).toBe('Second');
  });

  it('retains both versions when a workout was edited on two offline devices', async () => {
    const cloud = server();
    const first = await cloud.open();
    const second = await cloud.open();
    cloud.offline();
    await record(first,monday,'First');
    await record(second,monday,'Second');
    cloud.online();
    await first.synchronize();
    await second.synchronize();
    expect(second.getStatus()).toMatchObject({status:'conflict',pending:1});
    expect(parseDiary(second.read()!).sessions[monday].name).toBe('Second');
    expect((await cloud.api.read())[monday].value?.name).toBe('First');
    await second.useCloudVersion();
    expect(parseDiary(second.read()!).sessions[monday].name).toBe('First');
    expect(parseDiary(second.getStatus().recovery!).sessions[monday].name).toBe('Second');
  });

  it('retries a lost acknowledgement using the same mutation without duplicating the write', async () => {
    const cloud = server();
    const diary = await cloud.open();
    cloud.offline();
    await record(diary,monday,'First');
    cloud.online();
    cloud.loseResponse();
    await diary.synchronize();
    expect(diary.getStatus()).toMatchObject({status:'error',pending:1});
    await diary.synchronize();
    expect(diary.getStatus()).toMatchObject({status:'synced',pending:0});
    expect((await cloud.api.read())[monday].revision).toBe(1);
  });

  it('imports a guest diary without sending photos or replacing a cloud session', async () => {
    const cloud = server();
    const diary = await cloud.open();
    cloud.offline();
    await record(diary,monday,'Cloud session');
    cloud.online();
    await diary.synchronize();
    cloud.offline();
    const guest = parseDiary(diary.read()!);
    guest.sessions[monday] = workout(monday,'Guest duplicate');
    guest.sessions[tuesday] = workout(tuesday,'Guest addition');
    guest.progressPhotos = [{data:'kept on the device'}];
    expect(await diary.importLocal(JSON.stringify(guest))).toBe(true);
    cloud.online();
    await diary.synchronize();
    expect(await cloud.api.read()).toMatchObject({
      [monday]:{value:{name:'Cloud session'}},
      [tuesday]:{value:{name:'Guest addition'}},
    });
    expect(JSON.stringify(await cloud.api.read())).not.toContain('progressPhotos');
  });

  it('keeps a bounded working history and retains any older unsent changes', () => {
    const records: Records = Object.fromEntries(Array.from({length:40},(_,i) => {
      const key = new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10) + '|base|d0';
      return [key,{revision:1,value:workout(key,'history')}];
    }));
    const oldest = Object.keys(records)[0];
    const journal = emptyJournal(records);
    journal.pending.push({id:'old workout edit',records:[{...records[oldest],key:oldest}]});
    const onlineCache = compact(journal);
    expect(Object.keys(onlineCache.base)).toHaveLength(31);
    expect(onlineCache.base[oldest].revision).toBe(1);
  });

  it('replays a write interrupted before IndexedDB committed it', async () => {
    const cloud = server();
    const local = storage();
    await local.replace('a',null,emptyJournal());
    const log = new Map<string,Patch>([['interrupted',{id:'interrupted',records:[{
      key:monday, revision:0, value:workout(monday,'Interrupted write'),
    }]}]]);
    const writeAhead: WriteAheadLog = {
      read: owner => owner === 'a' ? [...log.values()] : [],
      save: (_owner,patch) => {log.set(patch.id,patch);},
      remove: (_owner,id) => {log.delete(id);},
    };
    const diary = await openAccountDiary({
      account:'a',api:cloud.api,storage:local,writeAhead,online:()=>true,notify:()=>{},
    });
    await diary.synchronize();
    expect(log.size).toBe(0);
    expect((await cloud.api.read())[monday].value?.name).toBe('Interrupted write');
  });
});
