import {useEffect,useState} from 'react';
import {api} from '../services/api';
import AIAvatarEditor from '../components/AIAvatarEditor';
import AIPersonalityEditor from '../components/AIPersonalityEditor';
import {AI_PROFILE_UPDATED} from '../components/AIAvatar';
import CareIcon from '../components/CareIcon';
import VoicePreview from '../components/VoicePreview';
import BCareRosterSync from '../components/BCareRosterSync';
import {settingsSnapshot,settingsFieldValue,settingsChanges,settingsWritable,describeSettingsError} from '../utils/settings-form';
import '../styles/settings.css';

const sections=[
  {id:'bcare',icon:'link',title:'BCare cũ',desc:'Nguồn hồ sơ người cao tuổi · chỉ đọc',fields:[['BCARE_USERNAME','Tài khoản dịch vụ'],['BCARE_PASSWORD','Mật khẩu','secret'],['BCARE_DAILY_SYNC_ENABLED','Tự động đồng bộ lúc 18:00 mỗi ngày (giờ Việt Nam)','toggle']]},
  {id:'ai',icon:'spark',title:'Trợ lý AI',desc:'Kết nối Gemini và tùy chỉnh trợ lý',fields:[['GEMINI_MODEL','Model Gemini'],['GEMINI_API_KEY','API key Gemini','secret'],['AI_ENABLED','Bật trợ lý AI','toggle'],['AI_CLEAN_ENABLED','AI chỉnh câu từ','toggle'],['AI_DISPLAY_NAME','Tên trợ lý'],['AI_AVATAR','Biểu tượng mặc định khi chưa có ảnh','avatar'],['AI_GREETING','Lời chào','text'],['AI_TEMPERATURE','Độ biến thiên (0–0.5)'],['AI_MAX_TOKENS','Token tối đa (256–3000)']]},
  {id:'family',icon:'spark',title:'AI · CSKH',desc:'Hướng dẫn văn phong và ví dụ mẫu cho tin nhắn người nhà',fields:[['AI_FAMILY_REWRITE_ENABLED','Cho phép gửi bản nháp đến Gemini','toggle'],['AI_FAMILY_GUIDANCE','Quy tắc xưng hô và văn phong','text'],['AI_FAMILY_EXAMPLE','Ví dụ tin nhắn mẫu (không dùng thông tin thật)','text']]},
  {id:'personality',icon:'spark',title:'Tính cách AI',desc:'Cảm xúc, thái độ và phạm vi sử dụng',fields:[['AI_PERSONALITY','Tính cách'],['AI_PERSONALITY_INTENSITY','Cường độ'],['AI_PERSONALITY_AUDIENCE','Phạm vi áp dụng']]},
  {id:'voice',icon:'mic',title:'Giọng nói',desc:'Nhận dạng trình duyệt hoặc ghi âm qua STT',fields:[['VOICE_ENABLED','Bật nhập giọng nói','toggle'],['VOICE_STT_MODE','Phương thức','mode'],['STT_API_URL','Địa chỉ STT','stt'],['STT_MODEL','Model STT'],['STT_API_KEY','API key STT','secret'],['AI_VOICE_INPUT_ENABLED','Micro hỏi đáp trợ lý','toggle'],['AI_TTS_ENABLED','Cho phép trợ lý đọc câu trả lời','toggle'],['AI_TTS_AUTO_ENABLED','Tự đọc mặc định khi mở trợ lý','toggle'],['AI_TTS_RATE','Tốc độ đọc (0.6–1.4)'],['AI_TTS_PITCH','Cao độ (0.7–1.3)']]},
  {id:'telegram',icon:'bell',title:'Telegram',desc:'Cảnh báo biến động đỏ',fields:[['TELEGRAM_ALERTS_ENABLED','Bật thông báo','toggle'],['TELEGRAM_BOT_TOKEN','Bot token','secret'],['TELEGRAM_ALERT_CHAT_ID','Chat ID']]},
  {id:'sync',icon:'sync',title:'Tích hợp & đồng bộ',desc:'Kế hoạch kết nối BCare New',fields:[]}
];

function SettingField({field,data,value,onChange,connected,busy}){
  const [key,label,type]=field;
  const [visible,setVisible]=useState(false);
  const options=type==='toggle'?[['true','Bật'],['false','Tắt']]:type==='avatar'?['🤖','🩺','💚','🌿','✨'].map(v=>[v,v]):type==='mode'?[['browser','Nhận dạng trực tiếp trình duyệt'],['external','Ghi âm qua STT máy chủ']]:type==='stt'?(data?.allowedStt||[]).map(v=>[v,v]):null;
  return <label className={type==='text'?'sc-setting-wide':''} htmlFor={'setting-'+key}>{label}
    {options?<select id={'setting-'+key} value={value} disabled={busy} onChange={e=>onChange(e.target.value)}><option value="">Chọn / chưa cấu hình</option>{options.map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>:type==='text'?<textarea id={'setting-'+key} maxLength={1000} disabled={busy} value={value} onChange={e=>onChange(e.target.value)}/>:type==='secret'?<><span className="sc-secret-wrap"><input id={'setting-'+key} type={visible?'text':'password'} autoComplete="new-password" spellCheck={false} maxLength={1000} disabled={busy||!connected} placeholder={!connected?'Chờ xác thực API':data?.values?.[key]?.configured?'Đã lưu · nhập để đổi':'Nhập thông tin bảo mật'} value={value} onChange={e=>onChange(e.target.value)}/><button type="button" className="secondary" disabled={busy||!connected} onClick={()=>setVisible(v=>!v)} aria-label={visible?'Ẩn thông tin':'Hiện thông tin vừa nhập'}><CareIcon name="eye" size={20}/></button></span><small>{connected&&data?.values?.[key]?.configured?'Đã cấu hình; để trống nếu không đổi.':connected?'Chỉ lưu qua API.':'Chỉ nhập khóa khi API đã xác thực.'}</small></>:<input id={'setting-'+key} autoComplete="off" maxLength={1000} disabled={busy} value={value} placeholder={connected?'Nhập thông tin':'Chưa tải cấu hình'} onChange={e=>onChange(e.target.value)}/>}
  </label>;
}
export default function System(){
  const [tab,setTab]=useState('ai'),[data,setData]=useState(null),[draft,setDraft]=useState({}),[busy,setBusy]=useState(false),[connected,setConnected]=useState(false),[loadError,setLoadError]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[result,setResult]=useState(null);
  const section=sections.find(x=>x.id===tab);
  const canWrite=settingsWritable(data,connected);
  const changes=settingsChanges(section.fields,draft);
  async function reload(){
    setBusy(true);setConnected(false);setLoadError('');setError('');setMessage('');setResult(null);
    try{setData(settingsSnapshot(await api.settings()));setConnected(true)}
    catch(e){setLoadError(describeSettingsError(e));setDraft(d=>Object.fromEntries(Object.entries(d).filter(([k])=>!['BCARE_PASSWORD','GEMINI_API_KEY','STT_API_KEY','TELEGRAM_BOT_TOKEN'].includes(k))))}
    finally{setBusy(false)}
  }
  useEffect(()=>{reload()},[]);
  async function save(e){
    e.preventDefault();
    if(busy||!canWrite||!Object.keys(changes).length)return;
    setBusy(true);setError('');setMessage('');setResult(null);
    try{
      setData(settingsSnapshot(await api.saveSettings(changes)));
      setDraft(current=>Object.fromEntries(Object.entries(current).filter(([key])=>!section.fields.some(([k])=>k===key))));
      setMessage('Đã lưu cấu hình trên máy chủ.');
      if(['ai','personality','voice'].includes(tab))window.dispatchEvent(new Event(AI_PROFILE_UPDATED));
    }catch(e){setError(describeSettingsError(e));if(!e.status||[401,403,404,503].includes(e.status))setConnected(false)}
    finally{setBusy(false)}
  }
  async function test(type){
    if(!connected||busy)return;
    setBusy(true);setError('');setResult(null);
    try{const r=await api.testSettings(type);if(r.success!==true||!r.data)throw new Error('Phản hồi kiểm tra không hợp lệ.');setResult(r.data)}
    catch(e){setError(describeSettingsError(e))}
    finally{setBusy(false)}
  }
  return <section className="sc-settings">
    <header className="page-head"><div><h1><CareIcon name="settings" size={32}/> Cài đặt hệ thống</h1><p>Quản trị kết nối và cấu hình dịch vụ ShiftCare</p></div><span className="sc-admin-tag"><CareIcon name="lock" size={17}/> Chỉ Admin</span></header>
    <div className={'sc-settings-connection '+(connected?'online':'offline')} role="status"><div><CareIcon name={connected?'check':'incident'} size={22}/><div><strong>{connected?'Đã xác thực API Settings':busy?'Đang kết nối API…':'Chưa kết nối API Settings'}</strong><small>{connected?'Đọc cấu hình từ backend': 'Form cấu hình vẫn hiển thị; chưa thể lưu'}</small></div></div><button type="button" className="secondary" disabled={busy} onClick={reload}><CareIcon name="sync" size={18}/> Tải cấu hình</button></div>
    <nav className="sc-setting-tabs" aria-label="Nhóm cấu hình">{sections.map(x=><button type="button" aria-pressed={tab===x.id} className={tab===x.id?'active':'secondary'} key={x.id} disabled={busy} onClick={()=>{setTab(x.id);setResult(null);setMessage('');setError('')}}><CareIcon name={x.icon}/>{x.title}</button>)}</nav>
    {loadError&&<div className="error" role="alert">{loadError}</div>}
    {data?.warning&&<div className="error" role="alert">{data.warning}</div>}
    {error&&<div className="error" role="alert">{error}</div>}{message&&<div className="sc-success" role="status">{message}</div>}
    <form className="panel sc-setting-panel" onSubmit={save}>
      <div className="sc-setting-title"><span className="sc-setting-icon"><CareIcon name={section.icon} size={27}/></span><div><h2>{section.title}</h2><p>{section.desc}</p></div></div>
      {tab==='bcare'&&<div className="sc-setting-note">{data?.values?.BCARE_BASE_URL||'Địa chỉ BCare do máy chủ cấu hình'} · Chỉ đọc, không đồng bộ ngược.</div>}
      {tab==='voice'&&<div className="sc-setting-note">Cần HTTPS và quyền micro. STT máy chủ chỉ bật khi được phép xử lý dữ liệu chăm sóc.</div>}
      {tab==='ai'&&<div className="sc-setting-note">AI chỉ gợi ý câu chữ, không tự thay số liệu hay lưu hồ sơ. Chỉ dùng dữ liệu được tổ chức cho phép gửi nhà cung cấp.</div>}
      {tab==='family'&&<div className="sc-setting-note">Đây là hướng dẫn AI bằng prompt, không phải huấn luyện lại mô hình. Chỉ bật khi đơn vị đã cho phép xử lý dữ liệu chăm sóc qua Gemini. Không đưa tên, mã NCT hay thông tin thật vào ví dụ. AI không được đổi sự kiện, kết quả, số liệu hoặc tự chẩn đoán. Nhân viên luôn kiểm tra trước khi sao chép.</div>}
      {tab==='ai'&&<AIAvatarEditor data={data} canWrite={canWrite} busy={busy} onSaved={setData} setBusy={setBusy}/>}
      {tab==='sync'?<div className="sc-setting-grid"><div className="sc-setting-note">BCare Legacy: đọc dữ liệu qua adapter hiện có.</div><div className="sc-setting-note">BCare New: chưa kích hoạt. Chờ đặc tả API và mapping TMA.</div></div>:<>
        {tab==='personality'?<AIPersonalityEditor data={data} values={Object.fromEntries(section.fields.map(([key])=>[key,settingsFieldValue(data,draft,key)]))} disabled={busy||!canWrite} onChange={(key,value)=>setDraft(current=>({...current,[key]:value}))}/>:<div className="sc-setting-grid">{section.fields.map(field=><SettingField key={field[0]} field={field} data={data} value={settingsFieldValue(data,draft,field[0])} connected={canWrite} busy={busy} onChange={value=>setDraft(current=>({...current,[field[0]]:value}))}/>)}</div>}
        <div className="sc-setting-actions"><button disabled={busy||!canWrite||!Object.keys(changes).length} type="submit"><CareIcon name="save" size={20}/> Lưu cấu hình</button><button disabled={busy||!Object.keys(draft).length} type="button" className="secondary" onClick={()=>setDraft(current=>Object.fromEntries(Object.entries(current).filter(([key])=>!section.fields.some(([k])=>k===key))))}>Hủy thay đổi</button>{['bcare','ai'].includes(tab)&&<button type="button" disabled={busy||!connected||Object.keys(changes).length>0} className="secondary" onClick={()=>test(tab)}><CareIcon name="link" size={19}/> Kiểm tra kết nối đã lưu</button>}</div>
        {Object.keys(changes).length>0&&<small>Kiểm tra kết nối sử dụng cấu hình đã lưu; lưu thay đổi trước khi kiểm tra.</small>}
      </>}
      {tab==='voice'&&<VoicePreview rate={settingsFieldValue(data,draft,'AI_TTS_RATE')} pitch={settingsFieldValue(data,draft,'AI_TTS_PITCH')} disabled={busy}/>}
      {result&&<div className="sc-setting-note" role="status">{result.ok?'Kết nối thành công':'Kết nối chưa thành công'}{result.message&&<p>{result.message}</p>}{result.steps?.map(x=><p key={x.step}>{x.ok?'✓':'✗'} {x.step}{x.totalItem!=null?' · '+x.totalItem+' hồ sơ':''}</p>)}</div>}
    </form>
    {tab==='bcare'&&connected&&<div className="panel sc-setting-panel"><BCareRosterSync disabled={busy||!canWrite||Object.keys(changes).length>0} setParentBusy={setBusy}/></div>}
  </section>
}
