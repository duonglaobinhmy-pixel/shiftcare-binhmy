import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'shiftcare-settings-http-'));
process.env.SHIFTCARE_DATA_DIR=temp;
process.env.SHIFTCARE_SETTINGS_FILE=path.join(temp,'settings.json');
process.env.SETTINGS_ENCRYPTION_KEY='testing-only-strong-key-32-characters';
process.env.DATABASE_URL='';
await fs.writeFile(path.join(temp,'users.json'),JSON.stringify([
  {id:'admin-test',username:'admin-test',role:'ADMIN',active:true},
  {id:'director-test',username:'director-test',role:'BRANCH_DIRECTOR',branchId:'test-branch',active:true},
  {id:'staff-test',username:'staff-test',role:'CARE_SHARED',branchId:'test-branch',active:true}
]));
const {default:router}=await import('../src/routes/settings.routes.js');
const {signUser}=await import('../src/middleware/auth.js');
const {getUsers}=await import('../src/services/store.service.js');
const app=express();app.use(express.json());app.use('/settings',router);
const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
const users=await getUsers(),origin='http://127.0.0.1:'+server.address().port;
const call=(url,role,method='GET',values={})=>fetch(origin+url,{method,headers:{'Content-Type':'application/json',...(role?{Authorization:'Bearer '+signUser(users.find(u=>u.role===role))}:{})},...(method==='PUT'?{body:JSON.stringify({values})}:{})});
try{
 await test('only ADMIN can read settings, change settings, or access technical report',async()=>{
   for(const url of ['/settings','/settings/report']){
     assert.equal((await call(url,null)).status,401);
     assert.equal((await call(url,'BRANCH_DIRECTOR')).status,403);
     assert.equal((await call(url,'CARE_SHARED')).status,403);
     assert.equal((await call(url,'ADMIN')).status,200);
   }
   assert.equal((await call('/settings','BRANCH_DIRECTOR','PUT',{AI_DISPLAY_NAME:'blocked'})).status,403);
   const saved=await call('/settings','ADMIN','PUT',{AI_DISPLAY_NAME:'Demo test',GEMINI_API_KEY:'test-secret'});
   assert.equal(saved.status,200);
   const result=await saved.json();
   assert.equal(result.data.values.AI_DISPLAY_NAME,'Demo test');
   assert.deepEqual(result.data.values.GEMINI_API_KEY,{configured:true});
   assert(!JSON.stringify(result).includes('test-secret'));
 });
}finally{await new Promise(resolve=>server.close(resolve));await fs.rm(temp,{recursive:true,force:true})}
