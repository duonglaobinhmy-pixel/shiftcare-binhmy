import {recordPresentation} from './care-record-view.js';
export function normalizeResidentSearch(value){
  return String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/đ/g,'d').trim();
}
export function searchResidents(residents=[],query=''){
  const terms=normalizeResidentSearch(query).split(/\s+/).filter(Boolean);
  if(!terms.length)return residents;
  return residents.filter(r=>{
    const haystack=normalizeResidentSearch([r.fullName,r.code,r.areaName,r.roomName,r.bedName].filter(Boolean).join(' '));
    return terms.every(term=>haystack.includes(term));
  });
}
const keyOf=row=>row.residentId==null||row.residentId===''?null:String(row.residentId);
export function filterResidentRecords(rows=[],residents=[],query=''){
  if(!normalizeResidentSearch(query))return rows;
  const ids=new Set(residents.map(keyOf).filter(id=>id!==null));
  return rows.filter(row=>ids.has(keyOf(row)));
}
export function buildResidentRecordSummary(changes=[],carried=[]){
  const summaries=new Map();
  function collect(rows,source){
    for(const row of rows){
      const id=keyOf(row);if(id===null)continue;
      if(!summaries.has(id))summaries.set(id,{current:[],carried:[]});
      summaries.get(id)[source].push(row);
    }
  }
  collect(changes,'current');collect(carried,'carried');
  return summaries;
}
export function recordIcons(rows=[]){
  const result=new Map();
  const rank={red:3,amber:2,neutral:1,done:0};
  for(const row of rows){
    const meta=recordPresentation(row),previous=result.get(meta.icon);
    if(!previous||rank[meta.tone]>rank[previous.meta.tone]||
      (rank[meta.tone]===rank[previous.meta.tone]&&String(row.occurredAt)>String(previous.row.occurredAt))){
      result.set(meta.icon,{row,meta});
    }
  }
  return [...result.values()].sort((a,b)=>rank[b.meta.tone]-rank[a.meta.tone]);
}
