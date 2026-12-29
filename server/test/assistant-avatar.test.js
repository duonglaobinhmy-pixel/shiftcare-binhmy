import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateAssistantAvatar,MAX_AVATAR_BYTES} from '../src/utils/assistant-avatar.js';
import {validateAvatarInput} from '../../client/src/utils/assistant-avatar.js';
const bytes=readFileSync(new URL('./fixtures/assistant-avatar.jpg',import.meta.url));
const image='data:image/jpeg;base64,'+bytes.toString('base64');

test('avatar validates compressed type, actual byte limit, base64, header and dimensions',async()=>{
  const result=validateAssistantAvatar(image);
  assert.equal(result.meta.bytes,bytes.length);
  assert.equal(result.meta.width,8);
  assert.equal(result.meta.height,8);
  assert.throws(()=>validateAssistantAvatar('data:image/png;base64,AAAA'));
  assert.throws(()=>validateAssistantAvatar('data:image/jpeg;base64,AAAA'));
  assert.throws(()=>validateAssistantAvatar('data:image/jpeg;base64,'+Buffer.alloc(MAX_AVATAR_BYTES+1).toString('base64')));
  const nonSquare=Buffer.from(bytes);
  const sof=nonSquare.indexOf(Buffer.from([0xff,0xc0]));
  assert(sof>0);nonSquare.writeUInt16BE(9,sof+7);
  assert.throws(()=>validateAssistantAvatar('data:image/jpeg;base64,'+nonSquare.toString('base64')));
  await validateAvatarInput(new Blob([bytes]));
  await assert.rejects(()=>validateAvatarInput(new Blob(['fake'])));
  await assert.rejects(()=>validateAvatarInput(new Blob([Buffer.alloc(10*1024*1024+1)])));
});

test('avatar lives in encrypted Settings; save/reload/remove never overwrite other settings',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'sc-avatar-'));
  process.env.SHIFTCARE_SETTINGS_FILE=join(dir,'settings.json');
  process.env.SETTINGS_ENCRYPTION_KEY='test-only-encryption-key-32-chars-minimum';
  try{
    const mod=await import('../src/services/settings.service.js');
    mod.loadSettings();
    mod.updateSettings({GEMINI_API_KEY:'dummy-fixture-key',AI_DISPLAY_NAME:'Fixture bot'});
    const meta=mod.saveAssistantAvatar(image);
    assert.equal(mod.getAssistantAvatar().image,image);
    assert.deepEqual(mod.settingsView().assistantAvatar,meta);
    assert.deepEqual(mod.publicAIProfile().avatarImage,meta);
    assert(!JSON.stringify(mod.publicAIProfile()).includes(image));
    assert(!JSON.stringify(mod.settingsView()).includes(image));
    assert(!readFileSync(process.env.SHIFTCARE_SETTINGS_FILE,'utf8').includes(image));
    mod.updateSettings({AI_DISPLAY_NAME:'Updated fixture'});
    mod.loadSettings();
    assert.equal(mod.getAssistantAvatar().image,image);
    assert.equal(mod.publicAIProfile().name,'Updated fixture');
    assert.equal(process.env.GEMINI_API_KEY,'dummy-fixture-key');
    mod.saveAssistantAvatar(null);mod.loadSettings();
    assert.equal(mod.getAssistantAvatar().image,'');
    assert.equal(mod.publicAIProfile().avatarImage.configured,false);
    assert.equal(process.env.GEMINI_API_KEY,'dummy-fixture-key');
  }finally{rmSync(dir,{recursive:true,force:true})}
});
