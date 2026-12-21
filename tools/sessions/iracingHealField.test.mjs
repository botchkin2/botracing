// Run: node --test tools/sessions/iracingHealField.test.mjs
// A covered .ibt (healLack) must store the field it built when the live
// iRacing doc has none, and must leave a live field that already exists.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {analysisVersion, blockVersions} from './analyze.mjs';
import {createStore} from './store.mjs';
import {analysisStamp} from './versionKey.mjs';

function memoryBackend(stored, have = []) {
  const docs = new Map([['sessions/s1', stored]]);
  const files = new Map(have.map(path => [path, true]));
  const puts = [];
  return {
    docs,
    puts,
    getDoc: async (c, i) => docs.get(`${c}/${i}`) ?? null,
    writeDocs: async ops => {
      for (const {op, coll, id, data, merge} of ops) {
        const key = `${coll}/${id}`;
        if (op === 'delete') docs.delete(key);
        else docs.set(key, merge ? {...docs.get(key), ...data} : data);
      }
    },
    updateDocs: async () => [],
    sessionLapIds: async () => [],
    fileMd5: async dest => (files.has(dest) ? 'md5' : null),
    putFile: async (dest, source) => {
      puts.push(dest);
      files.set(dest, source);
    },
    getFile: async () => null,
    deleteFile: async dest => files.delete(dest),
    listFiles: async prefix => [...files.keys()].filter(k => k.startsWith(prefix)),
  };
}

// A current stamp. {v: 4, blocks: {}} is already stale, so it cannot show
// that attaching a field marks the session for the next open.
const stamp = analysisStamp(analysisVersion, blockVersions);

function healOut(field) {
  return {
    healLack: true,
    fieldText: '{"cars":20}',
    session: {
      id: 's1',
      ownerId: 'o',
      sim: 'iracing',
      sessionType: 'Race',
      analysis: stamp,
      field,
    },
    recordings: [],
    laps: [],
    files: [],
    traces: [],
    band: null,
  };
}

const built = {
  path: 'field/o/s1/abc123.json.gz',
  hash: 'abc123',
  cars: 20,
  durationS: 100,
};

test('healLack stores the built field when the live doc has none', async () => {
  const backend = memoryBackend({
    id: 's1',
    ownerId: 'o',
    sim: 'iracing',
    sessionType: 'Race',
    analysis: stamp,
    field: null,
    fieldMissing: 'Other cars: not recorded',
  });
  const out = healOut(built);
  const store = createStore(backend);
  await store.upload(out);
  const doc = backend.docs.get('sessions/s1');
  assert.equal(doc.field?.hash, 'abc123');
  assert.equal(doc.field?.path, built.path);
  assert.equal(doc.fieldMissing, null);
  assert.equal(doc.analysis.v, 0);
  assert.equal(out.session.field?.hash, 'abc123');
  assert.ok(backend.puts.includes(built.path));
  const read = await store.verify(out);
  assert.equal(read.ok, true);
  assert.equal(read.fieldHash, 'abc123');
});

test('healLack leaves a field the live doc already has', async () => {
  const live = {
    path: 'field/o/s1/livehash.json.gz',
    hash: 'livehash',
    cars: 12,
    durationS: 80,
  };
  const backend = memoryBackend(
    {
      id: 's1',
      ownerId: 'o',
      sim: 'lmu',
      sessionType: 'Race',
      analysis: stamp,
      field: live,
      fieldMissing: null,
    },
    [live.path],
  );
  const out = healOut({
    path: 'field/o/s1/gamehash.json.gz',
    hash: 'gamehash',
    cars: 30,
    durationS: 400,
  });
  const store = createStore(backend);
  await store.upload(out);
  const doc = backend.docs.get('sessions/s1');
  assert.equal(doc.field.hash, 'livehash');
  assert.equal(doc.analysis.v, analysisVersion);
  assert.equal(doc.field.path, live.path);
  assert.equal(out.session.field.hash, 'livehash');
  assert.equal(backend.puts.includes('field/o/s1/gamehash.json.gz'), false);
  const read = await store.verify(out);
  assert.equal(read.ok, true);
  assert.equal(read.fieldHash, 'livehash');
});
