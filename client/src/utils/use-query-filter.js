import {useEffect,useMemo,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
export function useQueryFilter(defaults,delay=350){
  const [params,setParams]=useSearchParams();
  const key=params.toString(),defaultKey=JSON.stringify(defaults);
  const applied=useMemo(()=>Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,params.get(k)??v])),[key,defaultKey]);
  const [draft,setDraft]=useState(applied);
  useEffect(()=>setDraft(applied),[applied]);
  const draftKey=JSON.stringify(draft),appliedKey=JSON.stringify(applied);
  useEffect(()=>{
    if(draftKey===appliedKey)return;
    const timer=setTimeout(()=>{const next=new URLSearchParams(params);for(const [k,v] of Object.entries(draft)){if(v!==''&&v!=null)next.set(k,String(v));else next.delete(k)}setParams(next,{replace:true})},delay);
    return()=>clearTimeout(timer);
  },[draftKey,appliedKey,key,delay]);
  return [draft,setDraft,applied];
}
