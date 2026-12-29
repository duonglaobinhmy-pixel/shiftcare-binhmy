import {createHash} from 'node:crypto';

export const MAX_AVATAR_BYTES=256*1024;
export const MAX_AVATAR_DIMENSION=512;
const PREFIX='data:image/jpeg;base64,';

// The browser re-encodes the selected image to a square JPEG. The server
// independently rejects other types, oversize data, invalid headers/dimensions.
function jpegDimensions(bytes){
  if(bytes.length<20||bytes[0]!==0xff||bytes[1]!==0xd8||bytes.at(-2)!==0xff||bytes.at(-1)!==0xd9)return null;
  let i=2,dimensions=null;
  while(i<bytes.length-2){
    if(bytes[i++]!==0xff)return null;
    while(i<bytes.length&&bytes[i]===0xff)i++;
    const marker=bytes[i++];
    if(marker===0xd9||marker===0xd8||marker===0x00)return null;
    if(i+2>bytes.length)return null;
    const length=bytes.readUInt16BE(i);
    if(length<2||i+length>bytes.length-2)return null;
    if(marker===0xc0||marker===0xc2){
      if(length<8||bytes[i+2]!==8)return null;
      dimensions={height:bytes.readUInt16BE(i+3),width:bytes.readUInt16BE(i+5)};
    }
    if(marker===0xda)return dimensions;
    i+=length;
  }
  return null;
}

export function validateAssistantAvatar(image){
  if(typeof image!=='string'||!image.startsWith(PREFIX))throw new Error('Ảnh phải được nén thành JPEG trước khi gửi.');
  const encoded=image.slice(PREFIX.length);
  if(encoded.length>4*Math.ceil(MAX_AVATAR_BYTES/3))throw new Error('Ảnh sau nén vượt quá 256 KB.');
  if(!encoded||encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw new Error('Dữ liệu ảnh không hợp lệ.');
  const bytes=Buffer.from(encoded,'base64');
  if(bytes.toString('base64')!==encoded)throw new Error('Dữ liệu ảnh không hợp lệ.');
  if(bytes.length>MAX_AVATAR_BYTES)throw new Error('Ảnh sau nén vượt quá 256 KB.');
  const dimensions=jpegDimensions(bytes);
  if(!dimensions||dimensions.width<1||dimensions.width!==dimensions.height||dimensions.width>MAX_AVATAR_DIMENSION)throw new Error('Chỉ chấp nhận ảnh JPEG vuông tối đa 512 × 512.');
  return {image,meta:{configured:true,bytes:bytes.length,revision:createHash('sha256').update(bytes).digest('hex').slice(0,24),...dimensions}};
}
