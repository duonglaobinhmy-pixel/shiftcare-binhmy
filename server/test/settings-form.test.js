import {test} from 'node:test';
import assert from 'node:assert/strict';
import {settingsSnapshot,settingsFieldValue,settingsChanges,settingsWritable,describeSettingsError} from '../../client/src/utils/settings-form.js';
test('settings form never invents saved config and prevents saving disconnected',()=>{
  assert.equal(settingsFieldValue(null,{},'GEMINI_API_KEY'),'');
  assert.equal(settingsWritable(null,false),false);
  assert.equal(settingsWritable({values:{}},false),false);
  assert.equal(settingsWritable({values:{},writable:false},true),false);
  assert.equal(settingsWritable({values:{},warning:'blocked'},true),false);
  assert.equal(settingsWritable({values:{},writable:true},true),true);
  assert.throws(()=>settingsSnapshot({success:true,data:{}}));
  assert.match(describeSettingsError({status:404}),/HTTP 404/);
});
test('masked secret is blank; only explicitly changed keys sent',()=>{
  const data=settingsSnapshot({success:true,data:{values:{GEMINI_API_KEY:{configured:true},GEMINI_MODEL:'existing-model'}}});
  assert.equal(settingsFieldValue(data,{},'GEMINI_API_KEY'),'');
  assert.equal(settingsFieldValue(data,{},'GEMINI_MODEL'),'existing-model');
  const fields=[['GEMINI_API_KEY','Key','secret'],['GEMINI_MODEL','Model']];
  assert.deepEqual(settingsChanges(fields,{GEMINI_API_KEY:' ',GEMINI_MODEL:'new-model',BCARE_PASSWORD:'untouched'}),{GEMINI_MODEL:'new-model'});
  assert.deepEqual(settingsChanges(fields,{GEMINI_API_KEY:'test'}),{GEMINI_API_KEY:'test'});
});
