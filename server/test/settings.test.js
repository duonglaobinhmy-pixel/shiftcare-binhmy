import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('encrypted settings persist, mask credentials, reject arbitrary fields and unapproved STT URLs',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'sc-settings-'));
  process.env.SHIFTCARE_SETTINGS_FILE=join(dir,'settings.json');
  process.env.SETTINGS_ENCRYPTION_KEY='test-only-encryption-key-32-chars-minimum';
  try{
    const mod=await import('../src/services/settings.service.js');
    mod.loadSettings();
    mod.updateSettings({GEMINI_API_KEY:'dummy-test-key',AI_DISPLAY_NAME:'Test bot',AI_FAMILY_REWRITE_ENABLED:'true',AI_FAMILY_GUIDANCE:'Văn phong lịch sự',AI_FAMILY_EXAMPLE:'Ví dụ giả lập'});
    assert.equal(mod.settingsView().values.GEMINI_API_KEY.configured,true);
    assert.equal(typeof mod.settingsView().values.GEMINI_API_KEY,'object');
    assert(!readFileSync(process.env.SHIFTCARE_SETTINGS_FILE,'utf8').includes('dummy-test-key'));
    assert.equal(statSync(process.env.SHIFTCARE_SETTINGS_FILE).mode&0o777,0o600);
    mod.loadSettings();
    assert.equal(mod.publicAIProfile().name,'Test bot');
    assert.equal(mod.settingsView().values.AI_FAMILY_GUIDANCE,'Văn phong lịch sự');
    assert.equal(mod.settingsView().values.AI_FAMILY_REWRITE_ENABLED,'true');
    assert.throws(()=>mod.updateSettings({AI_FAMILY_REWRITE_ENABLED:'yes'}));
    mod.updateSettings({GEMINI_API_KEY:''});
    assert.equal(process.env.GEMINI_API_KEY,'dummy-test-key');
    assert.throws(()=>mod.updateSettings({JWT_SECRET:'bad'}));
    assert.throws(()=>mod.updateSettings({STT_API_URL:'http://localhost:5432'}));
    assert.throws(()=>mod.updateSettings({VOICE_STT_MODE:'invalid'}));
  }finally{rmSync(dir,{recursive:true,force:true})}
});
