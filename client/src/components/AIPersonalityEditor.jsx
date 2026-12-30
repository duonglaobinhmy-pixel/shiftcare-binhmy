import '../styles/ai-personality.css';

const levels=[['1','Nhẹ'],['2','Vừa'],['3','Mạnh']];
const sharpModes=new Set(['grumpy','angry','sassy','snarky','rude']);
const exampleReport='Dữ liệu minh họa: 2 ca, 5 ghi nhận chăm sóc.';

export default function AIPersonalityEditor({data,values,onChange,disabled}){
  const options=Array.isArray(data?.personalityOptions)?data.personalityOptions:[];
  const selected=options.find(p=>p.id===values.AI_PERSONALITY)||null;
  const level=levels.some(([id])=>id===values.AI_PERSONALITY_INTENSITY)?values.AI_PERSONALITY_INTENSITY:'2';
  const preview=selected?.previews?.[Number(level)-1];
  return <div className="sc-personality-editor">
    {!options.length?<div className="sc-setting-note">Chưa nhận được danh mục tính cách từ backend. Hãy cập nhật backend R6 và tải lại cấu hình.</div>:<>
      <p className="sc-personality-intro">Chọn thái độ của trợ lý trong hội thoại. Mỗi chế độ có thể thay đổi cường độ; phần dữ liệu báo cáo luôn giữ nguyên.</p>
      <div className="sc-personality-grid" role="group" aria-label="Chọn tính cách AI">
        {options.map(option=><button key={option.id} type="button" className={'sc-personality-option '+(selected?.id===option.id?'selected':'')} aria-pressed={selected?.id===option.id} disabled={disabled} onClick={()=>onChange('AI_PERSONALITY',option.id)}>
          <span className="sc-personality-face" aria-hidden="true">{option.emoji}</span>
          <span className="sc-personality-option-text"><strong>{option.label}</strong><small>{option.description}</small></span>
          {selected?.id===option.id&&<span className="sc-personality-check" aria-label="Đã chọn">✓</span>}
        </button>)}
      </div>
      <div className="sc-personality-controls">
        <fieldset>
          <legend>Cường độ tính cách</legend>
          <div className="sc-personality-levels">
            {levels.map(([id,label])=><button key={id} type="button" aria-pressed={level===id} disabled={disabled} className={level===id?'active':'secondary'} onClick={()=>onChange('AI_PERSONALITY_INTENSITY',id)}>{id==='3'&&sharpModes.has(selected?.id)?'Cực gắt':label}</button>)}
          </div>
        </fieldset>
        <label>Áp dụng cho
          <select value={values.AI_PERSONALITY_AUDIENCE||'admin'} disabled={disabled} onChange={e=>onChange('AI_PERSONALITY_AUDIENCE',e.target.value)}>
            <option value="admin">Chỉ Admin (khuyến nghị)</option>
            <option value="all">Tất cả tài khoản sử dụng AI</option>
          </select>
        </label>
      </div>
      {preview&&<section className="sc-personality-preview" aria-label="Xem trước thái độ">
        <div className="sc-personality-preview-heading"><span aria-hidden="true">{selected.emoji}</span><div><h3>Thử tính cách · {selected.label}</h3><small>Dữ liệu minh họa, không truy vấn hồ sơ thật</small></div></div>
        <div className="sc-personality-examples">
          {[['Lần hỏi đầu',preview.first],['Hỏi liên tục (từ lần thứ 3)',preview.repeated],['Mở báo cáo',preview.report]].map(([title,aside])=><div key={title}>
            <small>{title}</small>
            {aside&&<strong>{aside}</strong>}
            <p>{exampleReport}</p>
          </div>)}
        </div>
      </section>}
      <div className="sc-setting-note">Cường độ mạnh chỉ là lời dẫn trong hội thoại, không đưa vào ghi nhận chăm sóc, số liệu, báo cáo chính thức hay câu từ chỉnh sửa bằng AI. Tự chuyển sang giọng trung lập khi có cảnh báo hoặc thông tin chăm sóc nhạy cảm.</div>
    </>}
  </div>;
}
