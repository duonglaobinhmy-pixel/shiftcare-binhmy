import { displayLabel } from '../utils/display-labels';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

const label = type => displayLabel('shiftType',type);
const todayVN = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const freshForm = user => ({
  shiftDate: todayVN(), shiftType: 'MORNING',
  branchId: user.branchId || '', branchName: user.branchName || '',
  areaId: '', areaName: '', roomId: '', assignedStaffIds: [], primaryRecorderId: '',
});

export default function Shifts() {
  const { user, can } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [listQuery, setListQuery] = useState({ page: 1, pageSize: 10 });
  const [pagination, setPagination] = useState({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
  const requestSequence = useRef(0);
  const branchSequence = useRef(0);
  const [branches, setBranches] = useState([]);
  const [locations, setLocations] = useState({ areas: [], rooms: [] });
  const [staffOptions, setStaffOptions] = useState([]);
  const [show, setShow] = useState(false);
  const [editingShiftId, setEditingShiftId] = useState(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [form, setForm] = useState(() => freshForm(user));
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [branchLoading, setBranchLoading] = useState(false);
  const [refreshingId, setRefreshingId] = useState('');
  const canCreate = can('SHIFT.CREATE');
  const canUpdate = can('SHIFT.UPDATE');
  const canDelete = user.role === 'ADMIN' && can('SHIFT.DELETE');
  const [deleteDialog, setDeleteDialog] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [confirmTestData, setConfirmTestData] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteSequence = useRef(0);
  const deleteInFlight = useRef(false);
  useEffect(() => () => { deleteSequence.current++; }, []);

  async function load() {
    const sequence = ++requestSequence.current;
    setLoading(true);
    try {
      setErr('');
      const r = await api.shifts(listQuery);
      if (sequence !== requestSequence.current) return;
      setRows(r.data || []);
      setPagination(r.pagination);
      if (r.pagination.page !== listQuery.page) setListQuery(current => ({ ...current, page: r.pagination.page }));
    } catch (e) {
      if (sequence === requestSequence.current) setErr(e.message);
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }

  useEffect(() => {
    load();
    return () => { requestSequence.current++; };
  }, [listQuery.page, listQuery.pageSize]);

  async function loadBranchData(branchId) {
    const sequence=++branchSequence.current;
    if (!branchId) {
      setLocations({ areas: [], rooms: [] });
      setStaffOptions([]);
      setBranchLoading(false);
      return;
    }
    setBranchLoading(true);
    try {
      setErr('');
      const [locationResult, staffResult] = await Promise.all([
        Promise.resolve({data:{areas:[],rooms:[]}}),
        api.shiftStaffOptions(branchId),
      ]);
      if(sequence!==branchSequence.current)return;
      setLocations(locationResult.data || { areas: [], rooms: [] });
      setStaffOptions(staffResult.data || []);
    } catch (e) {
      if(sequence!==branchSequence.current)return;
      setErr(e.message);
      setLocations({ areas: [], rooms: [] });
      setStaffOptions([]);
    } finally {
      if(sequence===branchSequence.current)setBranchLoading(false);
    }
  }

  useEffect(() => {
    api.branches().then(r => setBranches(r.data || [])).catch(e => setErr(e.message));
    if (form.branchId && canCreate) loadBranchData(form.branchId);
    if (canCreate && searchParams.get('create') === '1') { setShow(true); setSearchParams({}, { replace: true }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rooms = useMemo(
    () => locations.rooms.filter(r => !form.areaId || String(r.areaId || '') === String(form.areaId)),
    [locations, form.areaId]
  );

  function changeBranch(branchId) {
    setInfo('');
    setForm(f => ({ ...f, branchId, areaId: '', roomId: '', assignedStaffIds: [], primaryRecorderId: '' }));
    loadBranchData(branchId);
  }

  function toggleStaff(id) {
    setForm(f => {
      const removing = f.assignedStaffIds.includes(id);
      return {
        ...f,
        assignedStaffIds: removing ? f.assignedStaffIds.filter(x => x !== id) : [...f.assignedStaffIds, id],
        primaryRecorderId: removing && f.primaryRecorderId === id ? '' : f.primaryRecorderId,
      };
    });
  }

  async function submit(e) {
    e.preventDefault();
    if(busy||branchLoading)return;
    setErr(''); setInfo('');
    if (!form.branchId) return setErr('Phải chọn cơ sở.');
    if (form.assignedStaffIds.length < 2) return setErr('Mỗi ca phải chọn tối thiểu 2 nhân sự.');
    if (!form.primaryRecorderId || !form.assignedStaffIds.includes(form.primaryRecorderId)) return setErr('Phải chọn một người ghi chính trong số nhân sự trực ca.');
    setBusy(true);
    try {
      if (editingShiftId) {
        await api.updateShiftStaff(editingShiftId, form.assignedStaffIds, form.primaryRecorderId);
        setInfo('Đã cập nhật nhân sự trực ca.');
      } else {
        const branch = branches.find(x => String(x.id) === String(form.branchId));
        const area = locations.areas.find(x => String(x.id) === String(form.areaId));
        const r = await api.createShift({ ...form, branchName: branch?.name || form.branchName, areaName: area?.name || '' });
        if (!r?.data?.id) throw new Error('Không nhận được mã ca vừa tạo.');
        navigate(`/shifts/${encodeURIComponent(r.data.id)}`);
        return;

      }
      setShow(false); setEditingShiftId(null); setForm(freshForm(user)); setStaffOptions([]); await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function editStaff(row) {
    setEditingShiftId(row.id); setShow(true); setErr(''); setInfo('');
    setForm({
      shiftDate: row.shiftDate, shiftType: row.shiftType, branchId: row.branchId,
      branchName: row.branchName || '', areaId: row.areaId || '', areaName: row.areaName || '', roomId: row.roomId || '',
      assignedStaffIds: row.assignedStaffIds || row.assignedStaff?.map(x => x.id) || (row.assignedStaffId ? [row.assignedStaffId] : []),
      primaryRecorderId: row.primaryRecorderId || row.assignedStaffId || '',
    });
    await loadBranchData(row.branchId);
  }

  async function refreshRoster(row) {
    setRefreshingId(row.id); setErr(''); setInfo('');
    try {
      const r = await api.refreshShiftRoster(row.id);
      const count=Number(r?.data?.residentCount||0);
      setInfo(count ? `Đã nạp danh sách NCT cho ${label(row.shiftType)}: ${count} NCT (giữ NCT đã có ghi nhận).` : 'BCARE trả 0 NCT cho bộ lọc của ca này.');
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setRefreshingId('');
    }
  }

  async function removeShift(row) {
    if (!canDelete || row.status !== 'OPEN' || deleteInFlight.current) return;
    const sequence = ++deleteSequence.current;
    setDeleteDialog({row, preview:null, loading:true, error:''});
    setDeleteReason('');
    setConfirmTestData(false);
    setErr(''); setInfo('');
    try {
      const response = await api.shiftDeletePreview(row.id);
      const preview = response.data;
      if (!response.success || preview?.shift?.id !== row.id || !preview.counts) {
        throw new Error('Không nhận được thông tin kiểm tra ca.');
      }
      if (sequence === deleteSequence.current) setDeleteDialog({row, preview, loading:false, error:''});
    } catch(e) {
      if (sequence === deleteSequence.current) setDeleteDialog({row, preview:null, loading:false, error:e.message});
    }
  }

  function closeDeleteDialog() {
    if (deleteInFlight.current) return;
    deleteSequence.current++;
    setDeleteDialog(null);
  }

  async function confirmDelete(e) {
    e.preventDefault();
    const preview = deleteDialog?.preview;
    const row = deleteDialog?.row;
    const reason = deleteReason.trim();
    if (!canDelete || !row || !preview?.allowed || !reason || reason.length > 500 ||
        (preview.requiresPurge && !confirmTestData) || deleteInFlight.current) return;
    deleteInFlight.current = true;
    setDeleting(true);
    try {
      const response = await api.deleteShift(row.id, {
        reason, confirmShiftId:row.id,
        mode:preview.requiresPurge ? 'purge-test' : 'empty',
        confirmTestData:preview.requiresPurge && confirmTestData,
        expectedCounts:preview.counts
      });
      if (!response.success) throw new Error(response.message || 'Không thể xóa ca.');
      setDeleteDialog(null);
      setRows(items=>items.filter(x=>x.id!==row.id));
      setInfo('Đã xóa ca và ghi nhật ký quản trị.');
      await load();
    } catch(e) {
      setDeleteDialog(current=>current ? {...current, preview:null, error:e.message} : current);
    } finally {
      deleteInFlight.current = false;
      setDeleting(false);
    }
  }

  const today = todayVN();
  return <section>
    <header className="page-head">
      <div><h1>Ca chăm sóc</h1><p>Danh sách tất cả ca trong phạm vi được giao, gồm ca đang mở và ca đã bàn giao.</p></div>
      {canCreate && <button type="button" disabled={busy} onClick={() => { if (show) { setShow(false); setEditingShiftId(null); setForm(freshForm(user)); return; } setShow(true); setEditingShiftId(null); const next = freshForm(user); setForm(next); if (next.branchId) loadBranchData(next.branchId); }}>+ Tạo ca</button>}
    </header>

    <div className="panel actions" aria-label="Phân trang danh sách ca">
      <label>Số ca mỗi trang <select value={listQuery.pageSize} disabled={loading} onChange={e => setListQuery({ page: 1, pageSize: Number(e.target.value) })}>{[10,20,50].map(n => <option value={n} key={n}>{n} ca</option>)}</select></label>
      <span aria-live="polite">{loading ? 'Đang tải danh sách…' : `Trang ${pagination.page}/${pagination.totalPages} · ${pagination.total} ca`}</span>
      <button className="secondary" disabled={loading || pagination.page <= 1} onClick={() => setListQuery(q => ({ ...q, page: pagination.page - 1 }))}>← Trang trước</button>
      <button className="secondary" disabled={loading || pagination.page >= pagination.totalPages} onClick={() => setListQuery(q => ({ ...q, page: pagination.page + 1 }))}>Trang sau →</button>
      <button className="secondary" disabled={loading} onClick={load}>Tải lại</button>
      <Link className="button-link secondary" to="/shift-history">Báo cáo ca sáng / tối</Link>
    </div>
    {err && <div className="error" role="alert">{err}</div>}
    {info && <div className="success-note">{info}</div>}

    {show && <form className="panel shift-create-form" onSubmit={submit}>
      <h3>{editingShiftId ? 'Cập nhật nhân sự trực ca' : 'Tạo ca mới'}</h3>
      <div className="form-grid">
        <label>Ngày<input disabled={busy||!!editingShiftId} type="date" value={form.shiftDate} onChange={e => setForm({ ...form, shiftDate: e.target.value })} /></label>
        <label>Loại ca<select disabled={busy||!!editingShiftId} value={form.shiftType} onChange={e => setForm({ ...form, shiftType: e.target.value })}><option value="MORNING">Ca sáng</option><option value="NIGHT">Ca tối</option></select></label>
        <label>Cơ sở<select disabled={busy||!!editingShiftId||user.role!=='ADMIN'} value={form.branchId} onChange={e => changeBranch(e.target.value)}><option value="">Chọn cơ sở</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      </div>

      <fieldset className="staff-picker">
        <legend>Nhân sự trực ca — chọn ít nhất 2 người *</legend>
        <div className="staff-picker-head"><span>Đã chọn <b>{form.assignedStaffIds.length}</b></span><small>Không giới hạn số người</small></div>
        {branchLoading ? <div className="inline-loading"><span className="loading-spinner" />Đang tải nhân sự và khu/phòng...</div> : <>
          <div className="staff-options">{staffOptions.map(staff => <label className={`staff-option ${form.assignedStaffIds.includes(staff.id) ? 'selected' : ''}`} key={staff.id}><input type="checkbox" disabled={busy} checked={form.assignedStaffIds.includes(staff.id)} onChange={() => toggleStaff(staff.id)} /><span><b>{staff.fullName}</b><small>Mã NV: {staff.employeeCode || staff.username || '—'} • {staff.areaName || 'Toàn cơ sở'}</small></span></label>)}</div>
          {form.branchId && !staffOptions.length && <div className="empty compact">Không tìm thấy nhân sự hoạt động của cơ sở này. Kiểm tra branchId/active trong danh sách nhân viên.</div>}
        </>}
      </fieldset>

      <fieldset className="staff-picker"><legend>Người ghi chính trong ca *</legend><div className="staff-options">{staffOptions.filter(staff => form.assignedStaffIds.includes(staff.id)).map(staff => <label className={`staff-option ${form.primaryRecorderId === staff.id ? 'selected' : ''}`} key={staff.id}><input type="radio" disabled={busy} name="primaryRecorder" checked={form.primaryRecorderId === staff.id} onChange={() => setForm({ ...form, primaryRecorderId: staff.id })} /><span><b>{staff.fullName}</b><small>Mã NV: {staff.employeeCode || staff.username || '—'}</small></span></label>)}</div></fieldset>
      <div className="actions"><button disabled={busy || branchLoading || form.assignedStaffIds.length < 2 || !form.primaryRecorderId}>{busy ? 'Đang lưu...' : editingShiftId ? 'Lưu phân công' : 'Tạo ca'}</button><button type="button" className="secondary" disabled={busy} onClick={() => { setShow(false); setEditingShiftId(null); setForm(freshForm(user)); }}>Hủy</button></div>
    </form>}

    {loading ? <div className="page-loading" role="status" aria-live="polite"><div className="page-loading-card"><span className="loading-spinner"/><b>Đang tải ca chăm sóc...</b><small>Đang tải trang {listQuery.page}, tối đa {listQuery.pageSize} ca.</small></div></div> : <div className="cards">{rows.map(x => <div className={`shift-card operational ${Number(x.residentCount || 0) === 0 ? 'roster-empty' : ''}`} key={x.id}>
      <div><b>{x.shiftDate === today ? 'Hôm nay • ' : ''}{label(x.shiftType)}</b><span>{x.branchName}</span><small>{x.areaName || 'Toàn cơ sở'} • <b>{x.residentCount ?? 0} NCT</b></small><small><b>Nhân sự:</b> {(x.assignedStaff || []).length ? x.assignedStaff.map(s => `${s.fullName} (${s.employeeCode || s.username || '—'})`).join(', ') : 'Ca cũ chưa phân công'}</small><small><b>Người ghi chính:</b> {x.primaryRecorderName || x.assignedStaffName || 'Chưa chọn'}</small>{Number(x.residentCount || 0) === 0 && <small className="roster-warning">Chưa có NCT trong danh sách ca — nạp lại từ BCARE.</small>}</div>
      <div className="shift-enter"><span className={`badge ${x.status}`}>{displayLabel('shiftStatus',x.status)}</span><Link className="shift-open-link" to={`/shifts/${x.id}`}>{x.status === 'OPEN' ? 'Vào ca →' : 'Xem ca →'}</Link><Link className="button-link secondary" to={`/shift-history/${encodeURIComponent(x.id)}`}>Báo cáo chi tiết</Link>{canUpdate && x.status === 'OPEN' && <button className="secondary compact-button" disabled={refreshingId === x.id} onClick={() => refreshRoster(x)}>{refreshingId === x.id ? 'Đang nạp...' : '↻ Nạp lại NCT'}</button>}{canUpdate && x.status === 'OPEN' && <button className="secondary compact-button" onClick={() => editStaff(x)}>Sửa nhân sự</button>}{canDelete && x.status === 'OPEN' && !x.lockedAt && !x.lockedBy && <button className="danger compact-button" disabled={!!deleteDialog || deleting || busy || !!refreshingId} onClick={() => removeShift(x)}>Xóa ca</button>}</div>
    </div>)}</div>}
    {!loading && !err && !rows.length && <div className="empty shift-empty"><b>Chưa có ca trong phạm vi này.</b><span>Tạo ca, chọn tối thiểu 2 nhân sự </span></div>}
    {deleteDialog && <div className="modal" onKeyDown={e=>{if(e.key==='Escape')closeDeleteDialog();}}>
      <form className="modal-card" role="dialog" aria-modal="true" aria-labelledby="delete-shift-title" onSubmit={confirmDelete}>
        <div className="modal-head">
          <div><h2 id="delete-shift-title">Xác nhận xóa ca</h2>
            <p>{label(deleteDialog.row.shiftType)} · {deleteDialog.row.shiftDate} · {deleteDialog.row.branchName}</p></div>
          <button type="button" className="secondary" aria-label="Đóng" disabled={deleting} onClick={closeDeleteDialog}>Đóng</button>
        </div>
        <div className="modal-body">
          {deleteDialog.loading && <div role="status" className="inline-loading"><span className="loading-spinner"/>Đang kiểm tra dữ liệu ca...</div>}
          {deleteDialog.error && <div className="error" role="alert">{deleteDialog.error}</div>}
          {deleteDialog.preview && <>
            <div className="panel">
              <h3>Dữ liệu liên quan</h3>
              <p>Ghi nhận hiệu lực: <b>{deleteDialog.preview.counts.changes}</b></p>
              <p>Tiêu/tiểu hiệu lực: <b>{deleteDialog.preview.counts.toileting}</b></p>
              <p>Ghi nhận đã xóa mềm: <b>{deleteDialog.preview.counts.deletedChanges}</b></p>
              <p>Tiêu/tiểu đã xóa mềm: <b>{deleteDialog.preview.counts.deletedToileting}</b></p>
              <p>Bàn giao: <b>{deleteDialog.preview.counts.handovers}</b></p>
              <p>Ảnh đính kèm: <b>{deleteDialog.preview.counts.images}</b></p>
            </div>
            {!deleteDialog.preview.allowed ? <div className="error" role="alert">{deleteDialog.preview.message}</div> : <>
              {deleteDialog.preview.requiresPurge ? <>
                <div className="error">Chỉ dùng cho ca thử nghiệm được phép xóa. Dữ liệu đã xóa mềm sẽ bị xóa vĩnh viễn khỏi cơ sở dữ liệu; không thể khôi phục từ ứng dụng.</div>
                <label className="staff-option"><input type="checkbox" checked={confirmTestData} disabled={deleting} onChange={e=>setConfirmTestData(e.target.checked)}/><span>Tôi xác nhận đây là ca thử nghiệm, không phải hồ sơ chăm sóc cần lưu giữ.</span></label>
              </> : <p>Ca không có ghi nhận hoặc bàn giao. Xóa ca cũng sẽ xóa danh sách NCT và phân công của riêng ca này.</p>}
              <label>Lý do xóa *<textarea value={deleteReason} maxLength={500} rows={3} required disabled={deleting} onChange={e=>setDeleteReason(e.target.value)} placeholder="Nhập lý do xóa ca"/></label>
            </>}
          </>}
        </div>
        <div className="modal-footer actions">
          <button type="button" className="secondary" autoFocus disabled={deleting} onClick={closeDeleteDialog}>Hủy</button>
          {deleteDialog.error && <button type="button" className="secondary" disabled={deleting} onClick={()=>removeShift(deleteDialog.row)}>Kiểm tra lại</button>}
          {deleteDialog.preview?.allowed && <button type="submit" className="danger" disabled={deleting || !deleteReason.trim() || (deleteDialog.preview.requiresPurge && !confirmTestData)}>{deleting ? 'Đang xóa...' : deleteDialog.preview.requiresPurge ? 'Xóa vĩnh viễn ca thử nghiệm' : 'Xóa ca trống'}</button>}
        </div>
      </form>
    </div>}
  </section>;
}
