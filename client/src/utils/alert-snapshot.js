// One session-scoped snapshot. No polling and no persistence of care data.
export function createAlertSnapshotStore(){
  let token='',revision=0,initialAttempt=false,snapshot=null;
  const listeners=new Set();
  function notify(){for(const fn of listeners)fn()}
  function select(key){
    if(token===key)return;
    token=key;revision++;initialAttempt=false;snapshot=null;
  }
  return {
    subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},
    get(key){return key===token?snapshot:null},
    claimInitial(key){
      if(!key)return false;
      select(key);
      if(initialAttempt||snapshot)return false;
      initialAttempt=true;return true;
    },
    begin(key){select(key);initialAttempt=true;return ++revision},
    publish(key,version,data){
      if(!key||token!==key||revision!==version)return;
      if(!Number.isFinite(data?.openRed)||!Number.isFinite(data?.openYellow))return;
      initialAttempt=true;
      snapshot={red:data.openRed,yellow:data.openYellow,stale:false,updatedAt:Date.now()};
      notify();
    },
    invalidate(key){
      if(!key)return;
      select(key);revision++;initialAttempt=true;
      snapshot=snapshot?{...snapshot,stale:true}:{red:0,yellow:0,stale:true,updatedAt:null};
      notify();
    },
    reset(){select('');notify()}
  }
}
export function alertUserScope(user){return JSON.stringify([user?.id||user?.sub,user?.role,user?.branchId,user?.userScopes||[],user?.permissions||[]])}
export const alertSnapshot=createAlertSnapshotStore();
export function isAlertMutation(path,method){
  return !['GET','HEAD'].includes(method)&&(/^\/change-logs(?:\/|$)/.test(path)||(/^\/shifts\/[^/]+$/.test(path)&&method==='DELETE'));
}
