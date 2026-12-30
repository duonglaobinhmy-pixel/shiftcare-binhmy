// Read-only preflight against the same configured DB as ShiftCare.
import { getPool } from '../src/services/db.service.js';
import { attentionProgress } from '../src/utils/attention-progress.js';
const pool=getPool();
if(!pool)throw new Error('R11: DATABASE_URL chưa cấu hình; không triển khai trên PostgreSQL.');
let client;
try {
  client=await pool.connect();
  await client.query('BEGIN READ ONLY');
  await client.query("SET LOCAL statement_timeout='20s'");
  const {rows:[db]}=await client.query('SELECT current_database() AS db, current_schema() AS schema');
  const {rows}=await client.query(`SELECT column_name,data_type,is_nullable,column_default FROM information_schema.columns
    WHERE table_schema='public' AND table_name='care_records' AND column_name IN
    ('id','intervention','attention_level','attention_status','attention_resolved_at','attention_resolved_by','deleted')`);
  const cols=Object.fromEntries(rows.map(r=>[r.column_name,r]));
  if(rows.length!==7||cols.intervention?.data_type!=='text'||cols.intervention?.is_nullable!=='NO'||cols.attention_status?.data_type!=='text'||cols.deleted?.data_type!=='boolean')
    throw new Error('R11: schema care_records không đúng; dừng deploy, kiểm tra migration hiện có.');
  const {rows:[bad]}=await client.query(`SELECT COUNT(*)::int AS n FROM public.care_records
    WHERE NOT deleted AND (attention_status NOT IN ('OPEN','RESOLVED') OR attention_level NOT IN ('RED','YELLOW'))`);
  if(bad.n)throw new Error('R11: phát hiện '+bad.n+' bản ghi có mã cảnh báo ngoài hợp đồng cũ; cần kiểm tra trước khi deploy.');
  // Scan only active yellow alerts in bounded batches. Never print notes or identifiers.
  const counts={PENDING:0,MONITORING:0,RESOLVED:0};
  await client.query(`DECLARE r11_cursor NO SCROLL CURSOR FOR SELECT attention_level AS "attentionLevel",attention_status AS "attentionStatus",intervention
    FROM public.care_records WHERE NOT deleted AND attention_level='YELLOW'`);
  for(;;){
    const {rows:batch}=await client.query('FETCH FORWARD 500 FROM r11_cursor');
    for(const row of batch)counts[attentionProgress(row)]++;
    if(batch.length<500)break;
  }
  await client.query('CLOSE r11_cursor');
  await client.query('ROLLBACK');
  console.log(JSON.stringify({ok:true,...db,readOnly:true,yellowRecords:counts}));
} catch(error) {
  if(client)await client.query('ROLLBACK').catch(()=>{});
  console.error('R11 DB check failed:',error.message);process.exitCode=1;
} finally {client?.release();await pool.end();}
