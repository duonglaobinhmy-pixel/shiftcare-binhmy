import {useEffect,useState} from 'react';
import {api} from '../services/api';
import '../styles/settings.css';

const sections=[
  {id:'bcare',icon:'🔗',title:'BCare cũ',desc:'Nguồn hồ sơ người cao tuổi • chỉ đọc',fields:[['BCARE_USERNAME','Tài khoản dịch vụ'],['BCARE_PASSWORD','Mật khẩu','secret']]},
  {id:'ai',icon:'✨',title:'Trợ lý AI',desc:'Hồ sơ trợ lý và Gemini',fields:[['AI_ENABLED','Bật trợ lý AI','toggle'],['AI_DISPLAY_NAME','Tên trợ lý'],['AI_AVATAR','Biểu tượng trợ lý','avatar'],['AI_GREETING','Lời chào','text'],['GEMINI_MODEL','Model Gemini'],['GEMINI_API_KEY','API key Gemini','secret'],['AI_TEMPERATURE','Độ biến thiên (0–0.5)'],['AI_MAX_TOKENS','Token tối đa (256–3000)'],['AI_CLEAN_ENABLED','Cho phép AI chỉnh câu từ','toggle']]},
  {id:'voice',icon:'🎙️',title:'Giọng nói',desc:'Nhận dạng trình duyệt hoặc ghi âm qua STT',fields:[['VOICE_ENABLED','Bật nhập giọng nói','toggle'],['VOICE_STT_MODE','Phương thức','mode'],['STT_API_URL','Địa chỉ STT','stt'],['STT_MODEL','Model STT'],['STT_API_KEY','API key STT','secret']]},
  {id:'telegram',icon:'🔔',title:'Telegram',desc:'Cảnh báo biến động đỏ',fields:[['TELEGRAM_ALERTS_ENABLED','Bật thông báo','toggle'],['TELEGRAM_BOT_TOKEN','Bot token','secret'],['TELEGRAM_ALERT_CHAT_ID','Chat ID']]},
  {id:'sync',icon:'🔄',title:'Tích hợp & đồng bộ',desc:'Kế hoạch kết nối BCare New',fields:[]}
];
export default function System(){
  const [tab,setTab]=useState('bcare'),[data,setData]=useState(null),[draft,setDraft]=useState({}),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[result,setResult]=useState(null);
  async function reload(){setBusy(true);setError('');try{setData((await api.settings()).data);setDraft({});setMessage('')}catch(e){setError(e.status===404?'API Settings chưa có trên backend đang chạy. Vui lòng triển khai đúng phiên bản và khởi động lại dịch vụ ShiftCare.':e.message)}finally{setBusy(false)}}
  useEffect(()=>{reload()},[]);
  const section=sections.find(x=>x.id===tab);
  async function save(e){e.preventDefault();if(busy)return;setBusy(true);setError('');setMessage('');try{const values=Object.fromEntries(section.fields.filter(([key])=>Object.hasOwn(draft,key)).map(([key])=>[key,draft[key]]));setData((await api.saveSettings(values)).data);setDraft(current=>Object.fromEntries(Object.entries(current).filter(([key])=>!Object.hasOwn(values,key))));setMessage('Đã lưu cấu hình.')}catch(e){setError(e.message)}finally{setBusy(false)}}
  async function test(type){setBusy(true);setError('');setResult(null);try{setResult((await api.testSettings(type)).data)}catch(e){setError(e.message)}finally{setBusy(false)}}
  const current=key=>draft[key]??(typeof data?.values?.[key]==='string'?data.values[key]:'');
  return <section className="sc-settings">
    <header className="page-head"><div><h1>⚙️ Cài đặt hệ thống</h1><p>Quản trị kết nối và cấu hình dịch vụ ShiftCare</p></div><span className="sc-admin-tag">🔒 Chỉ Admin</span></header>
    <nav className="sc-setting-tabs">{sections.map(x=><button type="button" className={tab===x.id?'active':'secondary'} key={x.id} onClick={()=>{setTab(x.id);setResult(null);setMessage('');setError('')}}>{x.icon} {x.title}</button>)}</nav>
    {data?.warning&&<div className="error">{data.warning}</div>}{error&&<div className="error" role="alert">{error}</div>}{message&&<div className="sc-success" role="status">{message}</div>}
    {!data?<div className="panel">{busy?'Đang tải cấu hình…':<button onClick={reload}>Tải lại</button>}</div>:<form className="panel sc-setting-panel" onSubmit={save}>
      <h2>{section.icon} {section.title}</h2><p>{section.desc}</p>
      {tab==='bcare'&&<div className="sc-setting-note">🌐 {data.values.BCARE_BASE_URL}<br/>Nguồn hiện tại: BCare Legacy • Không ghi dữ liệu ngược.</div>}
      {tab==='voice'&&<div className="sc-setting-note">🎙️ Trình duyệt cần HTTPS và quyền micro. Chế độ STT gửi đoạn ghi âm đến nhà cung cấp đã cấu hình; chỉ bật khi được phép xử lý dữ liệu chăm sóc.</div>}
      {tab==='ai'&&<div className="sc-setting-note">AI chỉ gợi ý câu chữ, không tự thay số liệu hoặc lưu hồ sơ. Dữ liệu gửi nhà cung cấp cần được tổ chức cho phép.</div>}
      {tab==='sync'?<div className="sc-setting-grid"><div className="sc-setting-note">✅ BCare Legacy: đọc dữ liệu qua adapter hiện có.</div><div className="sc-setting-note">🔒 BCare New: chưa kích hoạt. Chờ đặc tả API và quy tắc mapping TMA.</div></div>:<>
      <div className="sc-setting-grid">{section.fields.map(([key,label,type])=><label key={key}>{label}
      {type==='toggle'?<select value={current(key)} onChange={e=>setDraft({...draft,[key]:e.target.value})}><option value="true">Bật</option><option value="false">Tắt</option></select>:type==='avatar'?<select value={current(key)} onChange={e=>setDraft({...draft,[key]:e.target.value})}>{['🤖','🩺','💚','🌿','✨'].map(x=><option key={x} value={x}>{x}</option>)}</select>:type==='mode'?<select value={current(key)} onChange={e=>setDraft({...draft,[key]:e.target.value})}><option value="browser">Nhận dạng trực tiếp trình duyệt</option><option value="external">Ghi âm qua STT máy chủ</option></select>:type==='stt'?<select value={current(key)} onChange={e=>setDraft({...draft,[key]:e.target.value})}><option value="">Chưa cấu hình</option>{(data.allowedStt||[]).map(x=><option value={x} key={x}>{x}</option>)}</select>:type==='text'?<textarea maxLength={1000} value={current(key)} onChange={e=>setDraft({...draft,[key]:e.target.value})}/>:<input type={type==='secret'?'password':'text'} autoComplete="off" maxLength={1000} placeholder={type==='secret'?(data.values[key]?.configured?'Đã lưu • nhập để đổi':'Chưa cấu hình'):''} value={current(key)} onChange={e=>setDraft({...draft,[key]:e.target.value})}/>}
      </label>)}</div>
      <div className="sc-setting-actions"><button disabled={busy} type="submit">💾 Lưu cấu hình</button><button disabled={busy} type="button" className="secondary" onClick={reload}>↻ Tải lại</button>{['bcare','ai'].includes(tab)&&<button type="button" disabled={busy} className="secondary" onClick={()=>test(tab)}>🔍 Kiểm tra kết nối đã lưu</button>}</div>
      </>}
      {result&&<div className="sc-setting-note">{result.ok?'✅ Kết nối thành công':'⚠️ Kết nối chưa thành công'}{result.message&&<p>{result.message}</p>}{result.steps?.map(x=><p key={x.step}>{x.ok?'✓':'✗'} {x.step}{x.totalItem!=null?' • '+x.totalItem+' hồ sơ':''}</p>)}</div>}
    </form>}
  </section>
}
