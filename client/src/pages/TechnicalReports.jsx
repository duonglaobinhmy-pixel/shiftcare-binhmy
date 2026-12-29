import {useEffect,useState} from 'react';
import {api} from '../services/api';
import '../styles/settings.css';
const labels={AI_CHAT:'Hỏi trợ lý',AI_REPORT:'Báo cáo AI',AI_TRANSCRIPT_CLEAN:'Chỉnh câu từ',AI_AUDIO_TRANSCRIBE:'Chép lời'};
export default function TechnicalReports(){
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function load(){setBusy(true);setError('');try{setData((await api.technicalReport()).data)}catch(e){setError(e.status===404?'API Settings chưa có trên backend đang chạy. Vui lòng triển khai đúng phiên bản và khởi động lại dịch vụ ShiftCare.':e.message)}finally{setBusy(false)}}
  useEffect(()=>{load()},[]);
  const count=(data?.ai||[]).reduce((n,x)=>n+Number(x.count),0),totals=(data?.integration||[]).reduce((n,x)=>n+Number(x.total),0),failed=(data?.integration||[]).reduce((n,x)=>n+Number(x.failed),0);
  return <section className="sc-settings"><header className="page-head"><div><h1>📊 Báo cáo kỹ thuật</h1><p>Hoạt động AI và đồng bộ trong 30 ngày gần nhất</p></div><button disabled={busy} onClick={load}>↻ Tải lại</button></header>{error&&<div className="error">{error}</div>}
  {data&&<>{!data.available?<div className="panel">Chưa có nguồn PostgreSQL để đọc báo cáo.</div>:<><div className="sc-metrics">{[['✨ Lượt AI ghi nhận',count],['🔗 Lượt đọc BCare',totals],['⚠️ Lỗi BCare',failed]].map(([label,n])=><div className="panel" key={label}><small>{label}</small><strong>{n}</strong></div>)}</div>
  <div className="panel"><h2>✨ Sử dụng AI</h2><p>Thống kê từ nhật ký thành công; không phải tổng token hoặc chi phí.</p><div className="table-wrap"><table><thead><tr><th>Chức năng</th><th>Chế độ</th><th>Lượt</th></tr></thead><tbody>{data.ai.map(x=><tr key={x.action+x.mode}><td>{labels[x.action]||x.action}</td><td>{x.mode}</td><td>{x.count}</td></tr>)}</tbody></table></div>{!data.ai.length&&<p>Chưa có lượt sử dụng.</p>}</div>
  <div className="panel"><h2>🔄 Kết nối BCare cũ</h2><div className="table-wrap"><table><thead><tr><th>Hoạt động</th><th>Thành công</th><th>Lỗi</th><th>TB (ms)</th><th>Gần nhất</th></tr></thead><tbody>{data.integration.map(x=><tr key={x.operation}><td>{x.operation}</td><td>{x.successful}</td><td>{x.failed}</td><td>{x.avg_ms??'—'}</td><td>{new Date(x.last_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</td></tr>)}</tbody></table></div>{!data.integration.length&&<p>Chưa có nhật ký đồng bộ.</p>}</div></>}</>}
  </section>
}
