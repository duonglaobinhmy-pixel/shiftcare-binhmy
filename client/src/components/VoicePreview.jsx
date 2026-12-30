import {useEffect,useRef,useState} from 'react';
import {createVoicePlayback} from '../utils/voice-playback';
import CareIcon from './CareIcon';
export default function VoicePreview({rate,pitch,disabled}){
  const [playing,setPlaying]=useState(null),[message,setMessage]=useState('');
  const player=useRef(null);
  if(!player.current)player.current=createVoicePlayback({onState:setPlaying,onError:setMessage});
  useEffect(()=>()=>player.current.stop(),[]);
  return <div className="sc-setting-note">
    <strong>Giọng đọc của trợ lý</strong>
    <p>Sử dụng giọng tiếng Việt có sẵn trên thiết bị, không gửi báo cáo sang dịch vụ tổng hợp giọng nói. Tự đọc mặc định nên tắt tại khu vực chăm sóc chung.</p>
    <button type="button" className="secondary" disabled={disabled} onClick={()=>playing?player.current.stop():player.current.speak('Em chào anh chị! Em là trợ lý ShiftCare. Chúc anh chị một ca chăm sóc thật thuận lợi.',1,{ttsRate:rate,ttsPitch:pitch})}><CareIcon name={playing?'stop':'volume'}/> {playing?'Dừng nghe thử':'Nghe thử tiếng Việt'}</button>
    {message&&<p role="alert">{message}</p>}
  </div>
}
