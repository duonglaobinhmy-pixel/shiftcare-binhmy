/* Pure form-state helpers. Secrets are never written to localStorage or prefilled. */
export function settingsSnapshot(response){
  const data=response?.data;
  if(response?.success!==true||!data?.values||typeof data.values!=='object'||Array.isArray(data.values)){
    throw new Error('Phản hồi API Settings chưa đúng định dạng. Kiểm tra phiên bản backend.');
  }
  return data;
}
export function settingsFieldValue(data,draft,key){
  if(Object.hasOwn(draft,key))return draft[key];
  return typeof data?.values?.[key]==='string'?data.values[key]:'';
}
export function settingsChanges(fields,draft){
  return Object.fromEntries(fields.filter(([key,typeLabel,type])=>Object.hasOwn(draft,key)&&!(type==='secret'&&!draft[key].trim())).map(([key])=>[key,draft[key]]));
}
export function settingsWritable(data,connected){
  return connected===true&&!!data?.values&&data.writable!==false&&!data.warning;
}
export function describeSettingsError(error){
  if(error.status===404)return 'Backend đang phục vụ chưa có API Settings (HTTP 404). Form vẫn hiển thị; chưa thể lưu. Hãy chạy deploy R6 để restart đúng dịch vụ, rồi bấm Tải cấu hình.';
  if(error.status===401||error.status===403)return 'Phiên đăng nhập không hợp lệ hoặc không có quyền Admin. Đăng nhập lại với tài khoản quản trị.';
  if(error.status===503)return 'Backend chưa sẵn sàng (HTTP 503). Chờ dịch vụ khởi động rồi tải lại.';
  return error.message||'Không đọc được API Settings.';
}
