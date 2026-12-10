'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { WorkHistory, ChatHistory } = require('../desktop/work-history.cjs');
const { CliSession } = require('../desktop/cli-runner.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-session-history-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('chat storage updates just the changed transcript and keeps large histories in other projects', t => {
  const dir = fixture(t);
  const store = new ChatHistory(dir);
  const a = {id:'a', workspaceRoot:'Alpha', messages:[{text:'a'.repeat(4_000_000)}]};
  const b = {id:'b', workspaceRoot:'Beta', messages:[]};
  store.save(['a','b'], [a,b]);
  const original = store.index.get('a');
  store.save(['a','b'], [{...b, title:'Updated'}]);
  assert.equal(store.index.get('a'), original);
  assert.throws(() => store.save(['a','b','absent'], []));
  assert.deepEqual(new ChatHistory(dir).load(), [a,{...b, title:'Updated'}]);
  store.save(['a'], []);
  assert.deepEqual(new ChatHistory(dir).load(), [a]);
});

test('resetting a CLI slot retains both transcripts and their distinct continuation IDs', t => {
  const dir = fixture(t);
  const history = new WorkHistory(path.join(dir,'history'));
  const root = path.join(dir,'Alpha');
  const session = new CliSession({id:'cli1', sessionDir:path.join(dir,'slots'), getRoot:() => root,
    onSave:(folder,slot,data) => history.save(folder,'cli',slot,folder,data)});
  function record(prompt, reply, thread) {
    Object.assign(session.state, {root, status:'done', thread, profileId:'local', kind:'codex'});
    session._push({role:'user',text:prompt});
    session._push({role:'assistant',text:reply});
    session._emit(true);
  }
  record('Same title','First answer','thread-1111');
  session.reset();
  record('Same title','Second answer','thread-2222');
  session.dispose();
  const reopened = new WorkHistory(history.dir);
  const rows = [...reopened.summaries(root).values()];
  assert.equal(rows.length, 2);
  assert.equal(reopened.summaries(path.join(dir,'Beta')).size, 0);
  const transcripts = rows.map(row => reopened.read(root,row.id).data);
  assert.deepEqual(transcripts.map(s => [s.thread,s.items[1].text]).sort(), [
    ['thread-1111','First answer'], ['thread-2222','Second answer']
  ]);
});
