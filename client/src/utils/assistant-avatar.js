export const MAX_INPUT_BYTES=10*1024*1024;
export const MAX_AVATAR_BYTES=256*1024;
export const MAX_DIMENSION=512;
export async function validateAvatarInput(file){
  if(!file||file.size<1||file.size>MAX_INPUT_BYTES)throw new Error('Chọn ảnh có dung lượng tối đa 10 MB.');
  const h=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const png=[137,80,78,71,13,10,26,10].every((v,i)=>h[i]===v);
  const jpeg=h[0]===255&&h[1]===216&&h[2]===255;
  const webp=String.fromCharCode(...h.slice(0,4))==='RIFF'&&String.fromCharCode(...h.slice(8,12))==='WEBP';
  if(!png&&!jpeg&&!webp)throw new Error('Chỉ hỗ trợ ảnh PNG, JPEG hoặc WebP.');
}
function decodeImage(url){return new Promise((resolve,reject)=>{
  const image=new Image();
  image.onload=()=>resolve(image);
  image.onerror=()=>reject(new Error('Không mở được ảnh.'));
  image.src=url;
})}
function encode(canvas,quality){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Không nén được ảnh.')),'image/jpeg',quality))}
function dataUrl(blob){return new Promise((resolve,reject)=>{
  const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Không đọc được ảnh đã nén.'));reader.readAsDataURL(blob);
})}
export async function compressAssistantAvatar(file){
  await validateAvatarInput(file);
  const url=URL.createObjectURL(file);
  try{
    const source=await decodeImage(url);
    const w=source.naturalWidth,h=source.naturalHeight,side=Math.min(w,h);
    if(!side||w*h>40000000)throw new Error('Ảnh có kích thước quá lớn. Vui lòng chọn ảnh nhỏ hơn.');
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Thiết bị không hỗ trợ xử lý ảnh.');
    for(const target of [MAX_DIMENSION,384,256]){
      const size=Math.min(side,target);
      canvas.width=canvas.height=size;
      ctx.fillStyle='#f6faf8';ctx.fillRect(0,0,size,size);
      ctx.drawImage(source,(w-side)/2,(h-side)/2,side,side,0,0,size,size);
      for(const quality of [.88,.76,.64,.52,.4]){
        const blob=await encode(canvas,quality);
        if(blob.type==='image/jpeg'&&blob.size<=MAX_AVATAR_BYTES)return {image:await dataUrl(blob),bytes:blob.size,width:size,height:size};
      }
    }
    throw new Error('Không thể nén ảnh dưới 256 KB.');
  }finally{URL.revokeObjectURL(url)}
}
