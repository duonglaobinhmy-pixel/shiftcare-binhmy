// Browser-only adapter for recording audio. No network or application state here.
const MIME_TYPES=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'];
export function makeRecorder(stream, Recorder=globalThis.MediaRecorder){
  const type=MIME_TYPES.find(m=>Recorder.isTypeSupported?.(m));
  return type?new Recorder(stream,{mimeType:type}):new Recorder(stream);
}
export function stopMicrophone(stream){
  stream?.getTracks?.().forEach(track=>track.stop());
}
export function asAudioPayload(chunks,mimeType){
  const blob=new Blob(chunks,{type:mimeType||'audio/webm'});
  if(blob.size<100||blob.size>6*1024*1024)throw new Error('Đoạn ghi âm trống hoặc vượt 6 MB.');
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Không đọc được đoạn ghi âm.'));
    reader.onload=()=>resolve({base64:String(reader.result).split(',')[1],mimeType:blob.type});
    reader.readAsDataURL(blob);
  });
}
