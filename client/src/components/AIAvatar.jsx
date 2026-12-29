import {useEffect,useState} from 'react';
import {api,getToken} from '../services/api';
import '../styles/assistant-avatar.css';

export const AI_PROFILE_UPDATED='shiftcare-ai-profile-updated';
let cache;
function fetchAvatar(token,revision){
  if(cache?.token===token&&cache.revision===revision)return cache.promise;
  const entry={token,revision};
  entry.promise=api.aiAvatar().then(response=>{
    const data=response?.data;
    if(data?.revision!==revision||!data.image?.startsWith('data:image/jpeg;base64,'))throw new Error('Ảnh đã thay đổi. Hãy tải lại cấu hình.');
    return data.image;
  }).catch(error=>{if(cache===entry)cache=null;throw error});
  cache=entry;
  return entry.promise;
}
export function useAssistantAvatar(meta){
  const revision=meta?.configured?meta.revision:'';
  const [state,setState]=useState({revision:'',image:'',error:''});
  useEffect(()=>{
    let active=true;
    if(!revision){setState({revision:'',image:'',error:''});return}
    fetchAvatar(getToken(),revision).then(image=>{if(active)setState({revision,image,error:''})}).catch(e=>{if(active)setState({revision,image:'',error:e.message})});
    return()=>{active=false};
  },[revision]);
  return state.revision===revision?state:{image:'',error:'',loading:!!revision};
}
export default function AIAvatar({image,emoji='🤖',className=''}) {
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[image]);
  return <span className={'sc-ai-avatar '+className} aria-hidden="true">{image&&!failed?<img src={image} alt="" onError={()=>setFailed(true)}/>:<span>{emoji}</span>}</span>;
}
