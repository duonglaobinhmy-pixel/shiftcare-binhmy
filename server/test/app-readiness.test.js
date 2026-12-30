import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../src/utils/password.js';

test('actual app readiness, settings route and role integrity', {timeout:30000}, async()=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'shiftcare-readiness-'));
  const users=['ADMIN','BRANCH_DIRECTOR','CARE_SHARED'].map((role,index)=>({id:'test-'+index,username:'test-'+index,role,branchId:'test-branch',active:true,password:hashPassword('temporary-fixture-secret')}));
  await fs.writeFile(path.join(temp,'users.json'),JSON.stringify(users));
  const socket=createServer().listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  const app=spawn(process.execPath,[fileURLToPath(new URL('../src/app.js',import.meta.url))],{
    env:{...process.env,NODE_ENV:'development',PORT:String(port),HOST:'127.0.0.1',DATABASE_URL:'',SHIFTCARE_DATA_DIR:temp,SHIFTCARE_OPERATIONS_DATA_DIR:temp,SHIFTCARE_SETTINGS_FILE:path.join(temp,'settings.json'),JWT_SECRET:'fixture-secret-only-not-production',ALLOW_BCARE_MOCK:'true'},
    stdio:['ignore','pipe','pipe']
  });
  let logs='';
  app.stdout.on('data',chunk=>logs+=chunk);
  app.stderr.on('data',chunk=>logs+=chunk);
  const base='http://127.0.0.1:'+port;
  try {
    let ready;
    for(let attempt=0;attempt<100;attempt++){
      if(app.exitCode!==null)break;
      try {
        const r=await fetch(base+'/api/health/ready');
        const data=await r.json();
        if(r.ok){ready=data;break}
        assert.equal(r.status,503);
        if(data.status==='FAILED')break;
      }catch(e){if(e.code==='ERR_ASSERTION')throw e}
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal(ready?.release,'shiftcare-v12-care-workflow-r11',logs);
    assert.equal(ready?.features?.careWorkflow,true);
    assert.equal(ready?.features?.settings,true);
    assert.equal(ready?.features?.assistantAvatar,true);
    assert.equal(ready?.features?.aiPersonality,true);
    assert.equal(ready?.features?.bcareRosterBatch,true);
    assert.equal(ready?.features?.aiVoice,true);
    assert.equal((await fetch(base+'/api/health')).status,200);
    const unauth=await fetch(base+'/api/settings');
    assert.equal(unauth.status,401);
    assert.equal(unauth.headers.get('X-ShiftCare-Settings'),'v12-r8');
    assert.equal((await fetch(base+'/api/settings/report')).status,401);
    const avatarImage='data:image/jpeg;base64,'+(await fs.readFile(new URL('./fixtures/assistant-avatar.jpg',import.meta.url))).toString('base64');
    assert.equal((await fetch(base+'/api/ai/avatar')).status,401);
    let adminToken;
    for(const user of users){
      const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:user.username,password:'temporary-fixture-secret'})});
      assert.equal(login.status,200);
      const {token}=await login.json();
      const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
      const avatarUrl=base+'/api/settings/assistant-avatar';
      const write=await fetch(avatarUrl,{method:'PUT',headers,body:JSON.stringify({image:avatarImage})});
      assert.equal(write.status,user.role==='ADMIN'?200:403);
      if(user.role==='ADMIN'){
        adminToken=token;const payload=await write.json();
        assert.equal(payload.data.assistantAvatar.configured,true);
        assert(!JSON.stringify(payload).includes(avatarImage));
      }else{
        assert.equal((await fetch(avatarUrl,{method:'DELETE',headers})).status,403);
      }
      const photo=await fetch(base+'/api/ai/avatar',{headers});
      assert.equal(photo.status,200);
      assert.equal((await photo.json()).data.image,avatarImage);
      for(const endpoint of ['roster-sync-options','roster-sync-status']){
        const response=await fetch(base+'/api/shifts/'+endpoint,{headers});
        assert.equal(response.status,user.role==='ADMIN'?200:403);
      }
      if(user.role!=='ADMIN')assert.equal((await fetch(base+'/api/shifts/roster-sync-all',{method:'POST',headers})).status,403);
      const changedMood=await fetch(base+'/api/settings',{method:'PUT',headers,body:JSON.stringify({values:{AI_PERSONALITY:'grumpy',AI_PERSONALITY_INTENSITY:'3',AI_PERSONALITY_AUDIENCE:'admin'}})});
      assert.equal(changedMood.status,user.role==='ADMIN'?200:403);
      const profile=await (await fetch(base+'/api/ai/status',{headers})).json();
      assert.equal(profile.data.profile.personality.id,user.role==='ADMIN'?'grumpy':'polite');
      assert.equal(profile.data.profile.avatarImage.configured,true);
      assert(!JSON.stringify(profile).includes(avatarImage));
      for(const endpoint of ['/api/settings','/api/settings/report']){
        const response=await fetch(base+endpoint,{headers:{Authorization:'Bearer '+token}});
        assert.equal(response.status,user.role==='ADMIN'?200:403);
        assert.equal(response.headers.get('X-ShiftCare-Settings'),'v12-r8');
        if(endpoint==='/api/settings'&&user.role==='ADMIN'){
          const snapshot=await response.json();
          assert.equal(snapshot.data.writable,true);
          const saved=await fetch(base+endpoint,{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({values:{GEMINI_API_KEY:'synthetic-test-key',GEMINI_MODEL:'test-model'}})});
          assert.equal(saved.status,200);
          const payload=await saved.json();
          assert.deepEqual(payload.data.values.GEMINI_API_KEY,{configured:true});
          assert.equal(payload.data.values.GEMINI_MODEL,'test-model');
          assert(!JSON.stringify(payload).includes('synthetic-test-key'));
        }
      }
    }
    const deleted=await fetch(base+'/api/settings/assistant-avatar',{method:'DELETE',headers:{Authorization:'Bearer '+adminToken}});
    assert.equal(deleted.status,200);
    assert.equal((await deleted.json()).data.assistantAvatar.configured,false);
  } finally {
    if(app.exitCode===null){const exited=once(app,'exit');app.kill();await exited}
    await fs.rm(temp,{recursive:true,force:true});
  }
});
