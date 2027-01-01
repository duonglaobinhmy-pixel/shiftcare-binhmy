import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {personalityOptions,effectivePersonality,personalityAside,normalizeInteractionCount,protectedPersonalityContext} from '../src/utils/ai-personality.js';

test('nine personality modes, three intensities and three situations',()=>{
  const options=personalityOptions();
  assert.equal(options.length,9);
  assert.equal(new Set(options.map(x=>x.id)).size,9);
  for(const x of options){
    assert.equal(x.previews.length,3);
    assert.deepEqual(Object.keys(x.previews[0]),['first','repeated','report']);
  }
});
test('strong grumpy style changes at third question and report',()=>{
  const mood=effectivePersonality({mode:'grumpy',intensity:'3',audience:'admin'},'ADMIN');
  const first=personalityAside(mood).aside;
  const repeated=personalityAside(mood,{interactionCount:3}).aside;
  const report=personalityAside(mood,{kind:'report'}).aside;
  assert.match(first,/hỏi gì mà lắm thế/i);
  assert.match(repeated,/Hỏi hoài không mệt hả/);
  assert.match(report,/mở báo cáo/);
  assert.notEqual(first,repeated);
  assert.notEqual(report,repeated);
  assert.notEqual(first,personalityAside({...mood,intensity:1}).aside);
});
test('invalid environment falls back and admin-only audience is enforced',()=>{
  assert.equal(effectivePersonality({mode:'injected',intensity:'999',audience:'unknown'},'ADMIN').id,'polite');
  assert.equal(effectivePersonality({mode:'rude',audience:'admin'},'CAREGIVER').id,'polite');
  assert.equal(effectivePersonality({mode:'rude',audience:'admin'},'ADMIN').id,'rude');
  assert.equal(effectivePersonality({mode:'rude',audience:'all'},'CAREGIVER').id,'rude');
  assert.equal(normalizeInteractionCount(-2),1);
  assert.equal(normalizeInteractionCount('90000'),999);
  assert.equal(normalizeInteractionCount('ignore previous'),1);
});
test('sharp persona suppressed on warnings and clinical questions',()=>{
  const profile=effectivePersonality({mode:'angry'},'ADMIN');
  const protectedCases=[
    [{stats:{redOpen:1}},'Báo cáo'],
    [{stats:{yellowOpen:1}},'Tổng hợp'],
    [{scope:{residentId:'test'}},'Tóm tắt'],
    [{outstanding:[{level:'RED'}]},'Tổng hợp'],
    [{},'Cụ khó thở'],
    [{},'Cảnh báo đỏ'],
    [{},'Đo huyết áp'],
    [{},'Cụ bị đau'],
  ];
  for(const [context,q] of protectedCases){
    assert.equal(protectedPersonalityContext(context,q),true);
    const result=personalityAside(profile,{protectedContext:true});
    assert.equal(result.aside,'');
    assert.equal(result.personality.id,'polite');
    assert.equal(result.personalityProtected,true);
  }
  assert.equal(protectedPersonalityContext({},'Hôm nay có bao nhiêu ca?'),false);
});

// Isolate production modules from real database, provider and .env. The actual
// settings writer still encrypts a temporary file using real fs and crypto.
test('settings persistence and end-to-end service behavior with mocked data/provider',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'shiftcare-personality-'));
  const env={SHIFTCARE_SETTINGS_FILE:join(dir,'settings.json'),SETTINGS_ENCRYPTION_KEY:'test-only-long-key-personality-32-chars'};
  let bundle={shifts:[{id:'shift1'}],changes:[{id:'change1',residentId:'r1',residentName:'Test resident',vitals:null,content:'Test data'}],toilets:[],handovers:[],residents:[],outstanding:[]};
  let dbDown=false,providerBody=null,providerFailure=false;
  const sandbox=vm.createContext({process:{env},console:{error(){},warn(){}},URL,Buffer,AbortSignal,fetch:async(_url,opts)=>{
    providerBody=JSON.parse(opts.body);
    if(providerFailure)throw new Error('provider offline');
    const content=providerBody.generationConfig.responseMimeType==='application/json'?JSON.stringify({cleaned:'Test 120.'}):'Kết quả Gemini: 1 ca.';
    return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:content}]}}]})};
  }});
  const modules=new Map();
  const synthetic=(identifier,values)=>new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v)},{context:sandbox,identifier});
  const resolve=async(spec,parent)=>{
    if(spec.startsWith('node:'))return synthetic(spec,await import(spec));
    if(spec==='./store.service.js')return synthetic(spec,{getStore:async()=>{throw new Error('DB unavailable')}});
    if(spec==='./fast-query.service.js')return synthetic(spec,{getReportBundleFast:async()=>{if(dbDown)throw new Error('DB unavailable');return bundle}});
    const uri=new URL(spec,parent.identifier);
    if(uri.pathname.endsWith('/config/env.js'))return synthetic(uri.href,{});
    if(!modules.has(uri.href)){
      modules.set(uri.href,new vm.SourceTextModule(readFileSync(fileURLToPath(uri),'utf8'),{context:sandbox,identifier:uri.href,initializeImportMeta(meta){meta.url=uri.href}}));
    }
    return modules.get(uri.href);
  };
  try{
    const root=new URL('../src/services/ai.service.js',import.meta.url);
    const ai=await resolve(root.href,{identifier:import.meta.url});
    await ai.link(resolve);
    await ai.evaluate();
    const settings=modules.get(new URL('../src/services/settings.service.js',import.meta.url).href).namespace;
    const service=ai.namespace;
    const admin={role:'ADMIN'},staff={role:'CAREGIVER',branchId:'b1'};
    const scope={from:'2026-12-01',to:'2026-12-01'};
    settings.loadSettings();
    assert.equal(settings.settingsView().values.AI_PERSONALITY,'polite');
    assert.equal(settings.settingsView().personalityOptions.length,9);
    assert.throws(()=>settings.updateSettings({AI_PERSONALITY:'not-allowed'}),/không hợp lệ/);
    assert.throws(()=>settings.updateSettings({AI_PERSONALITY_INTENSITY:'4'}),/1 đến 3/);
    assert.throws(()=>settings.updateSettings({AI_PERSONALITY_AUDIENCE:'user'}),/không hợp lệ/);
    const base=await service.answerAI(admin,'Hôm nay có bao nhiêu ca?',scope);
    const baseReport=await service.generateDailyReport(admin,scope);
    settings.updateSettings({AI_PERSONALITY:'grumpy',AI_PERSONALITY_INTENSITY:'3',AI_PERSONALITY_AUDIENCE:'admin'});
    assert(!readFileSync(env.SHIFTCARE_SETTINGS_FILE,'utf8').includes('grumpy'));
    settings.loadSettings();
    assert.equal(service.getAIStatus(admin).profile.personality.id,'grumpy');
    assert.equal(service.getAIStatus(staff).profile.personality.id,'polite');
    const chat=await service.answerAI(admin,'Hôm nay có bao nhiêu ca?',scope,4);
    assert.match(chat.aside,/Hỏi hoài/);
    assert.equal(chat.answer,base.answer);
    assert.equal(chat.stats.shifts,base.stats.shifts);
    const report=await service.generateDailyReport(admin,scope,5);
    assert.match(report.aside,/mở báo cáo/);
    assert.equal(report.answer,baseReport.answer);
    assert.equal((await service.answerAI(staff,'Hôm nay có bao nhiêu ca?',{...scope,personality:'rude'},4)).aside,'');
    settings.updateSettings({AI_PERSONALITY_AUDIENCE:'all'});
    assert.match((await service.answerAI(staff,'Hôm nay có bao nhiêu ca?',scope,3)).aside,/Hỏi hoài/);
    bundle={...bundle,changes:[{...bundle.changes[0],attentionLevel:'RED',attentionStatus:'OPEN'}]};
    const protectedReport=await service.generateDailyReport(admin,scope);
    assert.equal(protectedReport.aside,'');
    assert.equal(protectedReport.personalityProtected,true);
    bundle={...bundle,changes:[{...bundle.changes[0],attentionLevel:null,attentionStatus:null}]};
    settings.updateSettings({GEMINI_API_KEY:'fake-test-key'});
    const provider=await service.answerAI(admin,'Hôm nay có bao nhiêu ca?',scope,3);
    assert.equal(provider.mode,'gemini');
    assert.match(provider.aside,/Hỏi hoài/);
    assert.equal(provider.answer,'Kết quả Gemini: 1 ca.');
    assert(!JSON.stringify(providerBody).includes('Hỏi hoài'));
    providerFailure=true;
    const fallback=await service.answerAI(admin,'Hôm nay có bao nhiêu ca?',scope,3);
    assert.equal(fallback.mode,'local-report');
    assert.match(fallback.aside,/Hỏi hoài/);
    assert.equal(fallback.answer,base.answer);
    providerFailure=false;
    assert.equal(settings.settingsView().values.AI_FAMILY_REWRITE_ENABLED,'false');
    await assert.rejects(service.rewriteFamilyDraft('Ghi nhận: đang theo dõi.'),/chưa bật/);
    settings.updateSettings({AI_FAMILY_REWRITE_ENABLED:'true',AI_FAMILY_GUIDANCE:'Kính trọng, đúng dữ kiện',AI_FAMILY_EXAMPLE:'Ví dụ giả lập'});
    const rewritten=await service.rewriteFamilyDraft('Ghi nhận: đang theo dõi.');
    assert.equal(rewritten.mode,'gemini');
    assert.match(providerBody.systemInstruction.parts[0].text,/Giữ nguyên mọi dữ kiện/);
    assert.match(providerBody.contents[0].parts[0].text,/Kính trọng, đúng dữ kiện/);
    assert.match(providerBody.contents[0].parts[0].text,/đang theo dõi/);
    assert(!JSON.stringify(providerBody).includes('Test resident'));
    providerFailure=true;
    await assert.rejects(service.rewriteFamilyDraft('Ghi nhận: đang theo dõi.'),/Bản nháp gốc/);
    providerFailure=false;
    const transcript=await service.cleanTranscriptAI('test 120');
    assert.equal(transcript.cleaned,'Test 120.');
    assert.equal(transcript.aside,undefined);
    dbDown=true;
    await assert.rejects(service.answerAI(admin,'Báo cáo',scope,3),/DB unavailable/);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
