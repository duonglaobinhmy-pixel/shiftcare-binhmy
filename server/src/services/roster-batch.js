// Pure batch orchestration: one live snapshot per branch, then each eligible shift.
export const SYNC_ZONE='Asia/Ho_Chi_Minh';
export const SYNC_TIME='18:00';
export function scheduledDate(now=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:SYNC_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
  return Number(parts.hour)>=18?`${parts.year}-${parts.month}-${parts.day}`:null;
}
export function scopeRoster(items,shift){
  return items.filter(r=>String(r.branchId)===String(shift.branchId)&&(!shift.areaId||String(r.areaId)===String(shift.areaId))&&(!shift.roomId||String(r.roomId)===String(shift.roomId)));
}
export async function executeRosterBatch(shifts,{fetchBranch,applyShift,assertHeld,onResult}){
  const groups=new Map();
  for(const shift of shifts){
    const key=String(shift.branchId||'');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(shift);
  }
  for(const [branch,group] of groups){
    let items=null;
    try{await assertHeld();if(branch)items=await fetchBranch(group[0]);}catch{}
    for(const shift of group){
      const meta={id:shift.id,branchId:shift.branchId,branchName:shift.branchName,shiftDate:shift.shiftDate,shiftType:shift.shiftType,areaName:shift.areaName};
      let result;
      try{
        await assertHeld();
        if(!items)throw new Error('Không lấy được danh sách BCare đầy đủ của cơ sở.');
        const roster=scopeRoster(items,shift);
        if(!roster.length)throw new Error('Phạm vi ca không có NCT hợp lệ; giữ nguyên danh sách.');
        result={...meta,state:'success',...await applyShift(shift,roster)};
      }catch(e){
        result={...meta,state:e.status===409?'skipped':'failed',message:e.status===409?'Ca đã khóa hoặc đổi phạm vi.':!items?'Không tải được danh sách BCare của cơ sở.':'Không cập nhật được ca; giữ nguyên dữ liệu chưa ghi.'};
      }
      await onResult(result);
    }
  }
}
