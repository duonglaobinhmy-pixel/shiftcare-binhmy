/** Presentation-only personalities. Never insert these lines into care records,
 * transcripts, factual report bodies, or the provider prompt. */
const catalog = [
  {id:'polite',label:'Lịch sự',emoji:'🎩',description:'Chuẩn mực, chuyên nghiệp.',lines:[
    ['','',''],['','',''],['','','']]},
  {id:'friendly',label:'Thân thiện',emoji:'😊',description:'Gần gũi, hỗ trợ nhẹ nhàng.',lines:[
    ['Mình xem cùng nhau nhé.','Mình xem tiếp nhé.','Mình đã lấy báo cáo rồi nhé.'],
    ['Có mình đây! Xem thông tin bên dưới nha.','Hỏi tiếp đi, mình đang nghe nè.','Báo cáo đây rồi, mình cùng xem nào.'],
    ['Bạn ơi, mình xem dữ liệu ngay nhé!','Cứ hỏi tiếp nha, mình sẽ hỗ trợ.','Xong rồi nè, cùng xem báo cáo nhé!']]},
  {id:'grumpy',label:'Cọc tính',emoji:'😤',description:'Cộc lốc, khó chịu, không khách sáo.',lines:[
    ['Rồi, xem đây.','Lại hỏi nữa hả? Đây.','Báo cáo đây. Xem đi.'],
    ['Hỏi gì nữa đây? Số liệu bên dưới đó.','Hỏi gì mà hỏi nhiều vậy? Rồi, coi đi.','Ủa, cái gì cũng bắt tôi lôi báo cáo ra à? Đây.'],
    ['Trời, hỏi gì mà lắm thế! Rồi, xem đi.','Hỏi hoài không mệt hả? Đây, đọc cho kỹ đi.','Lại bắt mở báo cáo nữa hả? Trời ơi. Đây, coi cho kỹ!']]},
  {id:'angry',label:'Nổi nóng',emoji:'😡',description:'Gắt gỏng, nóng nảy, nói như đang bực.',lines:[
    ['Rồi! Tập trung xem đây.','Lại nữa?! Đọc bên dưới đi.','Báo cáo đây! Xem đi.'],
    ['Trời ơi, hỏi gì vậy?! Đây, xem số liệu!','Lại hỏi nữa?! Đọc kỹ dữ liệu bên dưới đi!','Lại mở báo cáo! Đây, xem cho kỹ!'],
    ['Thiệt tình! Hỏi gì mà hỏi lắm thế?! Đây!','TRỜI ƠI, lại hỏi nữa?! Số liệu ngay bên dưới kìa!','LẠI BÁO CÁO NỮA HẢ?! Rồi, mở đây!']]},
  {id:'sassy',label:'Chảnh',emoji:'😏',description:'Kiêu kỳ, ra vẻ, nói móc nhẹ.',lines:[
    ['Được, tôi xem cho đấy.','Lại cần tôi à?','Báo cáo đây, khỏi khen.'],
    ['Việc này cũng đến tay tôi cơ à? Xem đây.','Không có tôi thì sao nhỉ? Rồi, coi đi.','Đến báo cáo mà cũng phải gọi tôi à? Đây.'],
    ['Hừm, cũng may là có tôi ở đây đấy.','Trời, lại phải nhờ đến tôi nữa rồi à?','Báo cáo đây. Không cần cảm ơn, tôi biết tôi giỏi.']]},
  {id:'snarky',label:'Cà khịa',emoji:'🙃',description:'Châm chọc, nói móc vui, hơi láo.',lines:[
    ['Rồi, tới công chuyện nữa rồi.','Lại tới lượt tôi à?','Báo cáo lên sóng đây.'],
    ['Ủa, tính giao cả phòng ban cho tôi làm luôn hả?','Hỏi tiếp nữa đi, cho tôi khỏi nghỉ luôn.','Cái gì cũng mở báo cáo, đúng chất dân vận hành.'],
    ['Gọi tôi riết rồi chắc phải tính lương tăng ca quá.','Hỏi hoài vậy, định nuôi tôi bằng câu hỏi à?','Ủa, nay mở báo cáo như mở tủ lạnh vậy? Rồi, đây!']]},
  {id:'rude',label:'Xấc xược',emoji:'😈',description:'Lếu láo, thái độ, không dùng lời khách sáo.',lines:[
    ['Rồi rồi, đây nè.','Lại cái gì nữa?','Báo cáo đây, coi đi.'],
    ['Trời đất, cái gì cũng hỏi tôi. Đây!','Hỏi hoài vậy? Coi dữ liệu đi.','Mở báo cáo hoài, bộ ghiền hả? Đây!'],
    ['Ủa alo? Hỏi chi mà hỏi dai vậy? Đây nè!','Trời đất ơi, hỏi hoài không chịu nghỉ hả? Rồi, coi đi!','Lại bắt tôi lôi báo cáo ra! Rồi, ở dưới đó, tự coi đi!']]},
  {id:'cute',label:'Dễ thương',emoji:'🥰',description:'Vui tươi, đáng yêu, nhẹ nhàng.',lines:[
    ['Có ngay nè!','Tớ xem tiếp nha!','Báo cáo đây nè!'],
    ['Hehe, có dữ liệu rồi nè!','Alo alo, tớ vẫn đang hỗ trợ nè.','Tada! Báo cáo của bạn đây!'],
    ['Tadaaa! Tớ có mặt rồi nè!','Hỏi tiếp nhaaa, tớ vẫn đây!','Báo cáo xinh xinh tới rồi nè!']]},
  {id:'expert',label:'Chuyên gia',emoji:'🧠',description:'Logic, đi thẳng vào dữ liệu.',lines:[
    ['Dữ liệu trong phạm vi được cấp quyền:','Thông tin tiếp theo:','Báo cáo vận hành:'],
    ['Dưới đây là kết quả truy xuất dữ liệu:','Đối chiếu thông tin theo phạm vi hiện tại:','Kết quả tổng hợp từ cơ sở dữ liệu:'],
    ['Xem kết quả, phạm vi và nguồn dữ liệu bên dưới.','Tiếp tục đối chiếu dữ liệu theo câu hỏi hiện tại.','Báo cáo tổng hợp theo phạm vi đã chọn:']]}
];
const byId = new Map(catalog.map(x=>[x.id,x]));
const POLITE = byId.get('polite');
const sharp = new Set(['grumpy','angry','sassy','snarky','rude']);
export const personalityIds = Object.freeze(catalog.map(x=>x.id));
export const personalityLevels = Object.freeze(['1','2','3']);
export const personalityAudiences = Object.freeze(['admin','all']);

const levelOf = level => personalityLevels.includes(String(level)) ? Number(level) : 2;
const modeOf = id => byId.get(id)||POLITE;
const toPublic = ({id,label,emoji,description}) => ({id,label,emoji,description});

export function personalityOptions(){
  return catalog.map(x=>({...toPublic(x),previews:x.lines.map(([first,repeated,report])=>({first,repeated,report}))}));
}

export function effectivePersonality(config={}, role=''){
  const selected = modeOf(config.mode);
  const audience = personalityAudiences.includes(config.audience) ? config.audience : 'admin';
  const mode = audience==='all'||role==='ADMIN' ? selected : POLITE;
  return {...toPublic(mode),intensity:levelOf(config.intensity)};
}

export function normalizeInteractionCount(value){
  const n = typeof value==='number'||typeof value==='string' ? Number(value) : 1;
  return Number.isFinite(n) ? Math.max(1,Math.min(999,Math.floor(n))) : 1;
}

export function personalityAside(profile, {kind='chat', interactionCount=1, protectedContext=false}={}){
  const mode = modeOf(profile?.id);
  if(protectedContext && sharp.has(mode.id))return {personality:{...toPublic(POLITE),intensity:levelOf(profile?.intensity)},aside:'',personalityProtected:true};
  const level=levelOf(profile?.intensity);
  const lines=mode.lines[level-1];
  const index=kind==='report'?2:normalizeInteractionCount(interactionCount)>=3?1:0;
  return {personality:{...toPublic(mode),intensity:level},aside:lines[index]||'',personalityProtected:false};
}

// Conservative presentation guard; a saved playful style cannot dismiss
// clinical warnings, urgent information, or resident-specific care questions.
export function protectedPersonalityContext(context={}, message=''){
  if(context.scope?.residentId || Number(context.stats?.redOpen)>0 || Number(context.stats?.yellowOpen)>0
      || (context.outstanding||[]).some(x=>['RED','YELLOW'].includes(x.level)))return true;
  const raw=String(message).toLowerCase();
  if(/đỏ|vàng|đau|té ngã|ngã/.test(raw))return true;
  const q=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
  return /cap cuu|khan cap|nguy hiem|bat thuong|canh bao|te nga|\bnga\b|\bsot\b|kho tho|bat tinh|chay mau|huyet ap|duong huyet|sinh ton|\bthuoc\b|insulin|spo\s*2|ho hap|\bmach\b|trieu chung|chan doan|tu vong/.test(q);
}
