import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createReadDeadline,singleFlight} from '../../client/src/utils/read-deadline.js';
import {assistantViewport} from '../../client/src/utils/assistant-viewport.js';

test('read deadline aborts an overdue read and identifies timeout', async()=>{
  const deadline=createReadDeadline(undefined,8);
  try {
    await new Promise(resolve=>deadline.signal.addEventListener('abort',resolve,{once:true}));
    assert(deadline.signal.aborted);
    assert(deadline.expired);
  }finally{deadline.dispose()}
});
test('external cancellation is distinct from timeout',()=>{
  const controller=new AbortController();
  const deadline=createReadDeadline(controller.signal,1000);
  controller.abort();
  assert(deadline.signal.aborted);
  assert(!deadline.expired);
  deadline.dispose();
});
test('coalesce same account only and refresh after settlement', async()=>{
  let calls=0;
  const read=singleFlight(async value=>{calls++;return value});
  const first=read('token-A','A');
  assert.equal(first,read('token-A','ignored'));
  const other=read('token-B','B');
  assert.deepEqual(await Promise.all([first,other]),['A','B']);
  assert.equal(calls,2);
  assert.equal(await read('token-A','new'),'new');
  assert.equal(calls,3);
});
test('failed read does not pin request forever', async()=>{
  let calls=0;const read=singleFlight(async()=>{if(++calls===1)throw Error('offline');return 'ok'});
  await assert.rejects(read('A'),/offline/);assert.equal(await read('A'),'ok');
});
test('visual viewport accounts for split screen, keyboard and offsets',()=>{
  assert.deepEqual(assistantViewport({visualViewport:{width:320,height:300,offsetLeft:5,offsetTop:12}}),{style:{left:5,top:12,width:320,height:300,right:'auto',bottom:'auto'},short:true});
  assert.equal(assistantViewport({innerHeight:700}).short,false);
});
test('mounted alert bell uses the lightweight endpoint, not the full dashboard',async()=>{
  const source=await readFile(new URL('../../client/src/components/AlertBell.jsx',import.meta.url),'utf8');
  assert.match(source,/api\.alertCounts\(\)/);
  assert.doesNotMatch(source,/api\.dashboard\(|setInterval\(/);
  assert.match(source,/setTimeout\(refresh,15000\)/);
  assert.match(source,/document\.hidden/);
  assert.match(source,/inFlight/);
});
test('operational reports load by filter or manual refresh, not polling',async()=>{
  const source=await readFile(new URL('../../client/src/pages/OperationsReports.jsx',import.meta.url),'utf8');
  assert.doesNotMatch(source,/setInterval\(/);
  assert.doesNotMatch(source,/setTimeout\(/);
  assert.match(source,/if\(live\(\)\)setBusy\(false\)/);
});
