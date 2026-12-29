import {useRef,useState} from 'react';
import {api} from '../services/api';
import {settingsSnapshot} from '../utils/settings-form';
import {compressAssistantAvatar} from '../utils/assistant-avatar';
import AIAvatar,{useAssistantAvatar,AI_PROFILE_UPDATED} from './AIAvatar';
import CareIcon from './CareIcon';

export default function AIAvatarEditor({data,canWrite,busy,onSaved,setBusy}){
  const meta=data?.assistantAvatar,stored=useAssistantAvatar(meta);
  const [draft,setDraft]=useState(null),[processing,setProcessing]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const input=useRef(null);
  const supported=meta!=null,disabled=busy||processing||!canWrite||!supported;
  function clearDraft(){setDraft(null);if(input.current)input.current.value=''}
  async function select(event){
    const file=event.target.files?.[0];if(!file)return;
    setProcessing(true);setError('');setNotice('');setDraft(null);
    try{setDraft(await compressAssistantAvatar(file))}
    catch(e){setError(e.message);if(input.current)input.current.value=''}
    finally{setProcessing(false)}
  }
  async function change(remove){
    if(disabled||(!remove&&!draft))return;
    setBusy(true);setError('');setNotice('');
    try{
      const response=remove?await api.removeAssistantAvatar():await api.saveAssistantAvatar(draft.image);
      onSaved(settingsSnapshot(response));
      clearDraft();
      setNotice(remove?'Đã xóa ảnh đại diện.':'Đã lưu ảnh đại diện trên máy chủ.');
      window.dispatchEvent(new Event(AI_PROFILE_UPDATED));
    }catch(e){setError(e.message)}
    finally{setBusy(false)}
  }
  return <section className="sc-ai-avatar-editor" aria-label="Ảnh đại diện trợ lý">
    <AIAvatar image={draft?.image||stored.image} emoji={data?.values?.AI_AVATAR||'🤖'} className="sc-ai-avatar-preview"/>
    <div className="sc-avatar-editor-controls">
      <h3>Ảnh đại diện trợ lý</h3>
      <p>PNG, JPEG, WebP · tối đa 10 MB · tự cắt vuông và nén dưới 256 KB.</p>
      <label htmlFor="assistant-avatar-file" className="sc-avatar-file-label">Chọn ảnh</label>
      <input id="assistant-avatar-file" ref={input} aria-label="Chọn ảnh đại diện" type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={select}/>
      <small role="status">{processing?'Đang nén ảnh…':draft?`Xem trước · ${Math.ceil(draft.bytes/1024)} KB · ${draft.width} × ${draft.height} px`:meta?.configured?`Ảnh đã lưu · ${Math.ceil(meta.bytes/1024)} KB`:'Đang dùng biểu tượng mặc định.'}</small>
      <div className="sc-avatar-editor-actions">
        <button type="button" disabled={disabled||!draft} onClick={()=>change(false)}><CareIcon name="save" size={18}/> Lưu ảnh</button>
        <button type="button" className="secondary" disabled={disabled||!meta?.configured} onClick={()=>change(true)}>Xóa ảnh</button>
        <button type="button" className="secondary" disabled={disabled||!draft} onClick={()=>{clearDraft();setError('');setNotice('')}}>Hủy</button>
      </div>
      {!supported&&<small>Cần triển khai backend R4 để lưu ảnh.</small>}
      {(error||stored.error&&!draft)&&<div className="error" role="alert">{error||stored.error}</div>}
      {notice&&<small className="sc-avatar-notice" role="status">{notice}</small>}
    </div>
  </section>
}
