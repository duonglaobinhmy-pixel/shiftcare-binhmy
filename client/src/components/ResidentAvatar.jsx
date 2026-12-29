import {useState} from 'react';
import {safeRecordImage} from '../utils/care-record-view';
export default function ResidentAvatar({name,image,size='normal'}){
  const src=safeRecordImage(image),[failed,setFailed]=useState('');
  const initials=String(name||'NCT').trim().split(/\s+/).slice(-2).map(s=>s[0]).join('').toUpperCase()||'NCT';
  return <span className={'sc-resident-avatar sc-avatar-'+size} aria-hidden="true">
    {src&&failed!==src?<img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(src)}/>:<span>{initials}</span>}
  </span>;
}
