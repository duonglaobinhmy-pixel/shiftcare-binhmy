import {getPool,hasDatabase} from '../src/services/db.service.js';
if(!hasDatabase())throw new Error('DATABASE_URL chưa được cấu hình; không thể kiểm tra schema production.');
const db=getPool();
try{
 const {rows:[row]}=await db.query("SELECT to_regclass('public.shiftcare_operations') IS NOT NULL AS active, to_regclass('shiftcare_archive.shiftcare_operations') IS NOT NULL AS archived");
 console.log(JSON.stringify(row));
 if(row.active&&row.archived)throw new Error('Cả hai bảng cùng tồn tại; cần kiểm tra thủ công trước khi triển khai.');
 if(!row.active&&!row.archived)throw new Error('Không tìm thấy bảng Operations; cần xác minh migration trước khi triển khai.');
 console.log(row.archived?'Archive: CSKH đọc dữ liệu chăm sóc hiện hành, không ghi vào archive.':'Operations public: giữ nguyên dữ liệu hiện hữu.');
}finally{await db.end()}
