import { normalizeCareText, hasInitialAction } from './attention-progress.js';
export { normalizeCareText };
const blank=/[\p{White_Space}\p{Cf}\p{Cc}\p{M}]/gu;
export function validateCareText(input={}, {partial=false,allowPending=false}={}){
 const data={...input},errors={};
 for(const [key,label] of [['content','01 · Ghi nhận'],['intervention','02 · Xử lý / hành động đã thực hiện']]){
  if(partial&&!Object.prototype.hasOwnProperty.call(input,key))continue;
  const raw=input[key],text=normalizeCareText(raw);
  if(text.length>2000)errors[key]=`${label}: tối đa 2000 ký tự.`;
  else if((typeof raw!=='string'&&!(key==='intervention'&&allowPending&&raw===undefined)) || (key==='content'&&!text.replace(blank,'')) || (key==='intervention'&&!allowPending&&!hasInitialAction(text)))errors[key]=`${label}: cần nhập nội dung thực tế, không chỉ khoảng trắng hoặc nội dung giữ chỗ.`;
  data[key]=text;
 }
 return {data,errors,valid:!Object.keys(errors).length};
}
export function requireCareText(input,options){
 const result=validateCareText(input,options);
 if(!result.valid){const error=new Error(Object.values(result.errors).join(' '));error.status=422;error.fields=result.errors;throw error}
 return result.data;
}
