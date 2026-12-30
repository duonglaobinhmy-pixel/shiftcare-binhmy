// Fetch every page before mutating the local roster. The provider is read-only.
export async function collectShiftRoster(shift, getResidents, {liveOnly = true, allowEmpty = false} = {}) {
  const pageSize = 100;
  const items = [];
  let totalPages, totalItems;
  const seenPages = new Set();
  for (let page = 1; ; page++) {
    const result = await getResidents({
      pageIndex: page, pageSize, branchId: shift.branchId, roomId: shift.roomId || '', status: 1,
      liveOnly
    });
    if (!Array.isArray(result?.items) || (liveOnly && (result.mock || result.items.some(r => r?._mock)))) {
      throw new Error('BCare không trả dữ liệu thật hợp lệ.');
    }
    const advertisedCount = result.totalItem == null ? null : Number(result.totalItem);
    const pages = Number(result.totalPage ?? (advertisedCount == null ? NaN : Math.ceil(advertisedCount / pageSize)));
    const pageCount = pages === 0 && result.items.length === 0 ? 1 : pages;
    if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 200 ||
        (advertisedCount != null && (!Number.isInteger(advertisedCount) || advertisedCount < 0))) {
      throw new Error('Phân trang BCare không hợp lệ; chưa thay danh sách NCT.');
    }
    if (page === 1) { totalPages = pageCount; totalItems = advertisedCount; }
    if (pageCount !== totalPages || advertisedCount !== totalItems ||
        (result.pageIndex != null && Number(result.pageIndex) !== page) ||
        (!result.items.length && totalPages > 1)) {
      throw new Error('Danh sách BCare thay đổi trong khi tải hoặc thiếu trang. Hãy đồng bộ lại.');
    }
    if (liveOnly && result.items.some(row => !row?.id || !row.branchId || !String(row.fullName || '').trim())) {
      throw new Error('BCare trả hồ sơ thiếu mã, cơ sở hoặc tên; giữ danh sách hiện tại.');
    }
    const fingerprint = JSON.stringify(result.items.map(row => String(row?.id ?? '')).sort());
    if (liveOnly && seenPages.has(fingerprint)) throw new Error('BCare trả trang trùng lặp; giữ danh sách hiện tại.');
    seenPages.add(fingerprint);
    items.push(...result.items);
    if (page >= totalPages) break;
  }
  if (totalItems != null && items.length !== totalItems) throw new Error('Số hồ sơ BCare không khớp với tổng phân trang.');
  const seen = new Set();
  const roster = items.filter(row => {
    if (!row?.id) return false;
    if (row.branchId && String(row.branchId) !== String(shift.branchId)) return false;
    if (shift.areaId && String(row.areaId || '') !== String(shift.areaId)) return false;
    if (shift.roomId && String(row.roomId || '') !== String(shift.roomId)) return false;
    if (seen.has(String(row.id))) return false;
    seen.add(String(row.id));
    return true;
  });
  // An empty live snapshot may be a faulty filter or a temporary provider failure.
  if (!allowEmpty && !roster.length) throw new Error('BCare trả 0 NCT đúng phạm vi. Chưa thay danh sách hiện tại; kiểm tra cơ sở và kết nối.');
  return roster;
}

export function applyRosterSnapshot(store, shift, items, makeId) {
  const incoming = new Set(items.map(row => String(row.id)));
  const referenced = new Set([...store.changeLogs, ...store.toiletingLogs]
    .filter(row => row.shiftId === shift.id).map(row => String(row.residentId)));
  store.shiftResidents = store.shiftResidents.filter(row =>
    row.shiftId !== shift.id || incoming.has(String(row.residentId)) || referenced.has(String(row.residentId)));
  for (const row of store.shiftResidents) {
    if (row.shiftId === shift.id && !incoming.has(String(row.residentId))) row.bcareRosterState = 'RETAINED';
  }
  const existing = new Map(store.shiftResidents.filter(row => row.shiftId === shift.id)
    .map(row => [String(row.residentId), row]));
  for (const row of items) {
    const snapshot = {
      code: row.code || '', fullName: row.fullName || '',
      branchId: String(row.branchId || shift.branchId), branchName: row.branchName || shift.branchName,
      areaId: row.areaId || null, areaName: row.areaName || '', roomId: row.roomId || null,
      roomName: row.roomName || '', bedName: row.bedName || '', image: row.image || ''
    };
    const current = existing.get(String(row.id));
    if (current) { Object.assign(current, snapshot); delete current.bcareRosterState; }
    else store.shiftResidents.push({id: makeId(), shiftId: shift.id, residentId: String(row.id), ...snapshot, derivedStatus: 'NO_RECORDED_CHANGE'});
  }
  return store.shiftResidents.filter(row => row.shiftId === shift.id).length;
}
