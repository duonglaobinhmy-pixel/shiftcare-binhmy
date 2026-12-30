// Reject outdated backend responses so the UI cannot claim fresh BCare data on R6.
export function rosterSyncMessage(response) {
  const data = response?.data;
  if (response?.success !== true || data?.source !== 'BCARE_LEGACY' ||
      !Number.isInteger(data.receivedCount) || !Number.isInteger(data.retainedCount) ||
      !Number.isInteger(data.residentCount) || data.residentCount !== data.receivedCount + data.retainedCount ||
      !data.syncedAt || !Number.isFinite(Date.parse(data.syncedAt))) {
    throw new Error('Backend chưa xác nhận đồng bộ BCare thật. Kiểm tra đã triển khai và restart bản R7.');
  }
  const time = new Date(data.syncedAt).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'});
  return `Đã đồng bộ ${data.receivedCount} NCT từ BCare lúc ${time}.${data.retainedCount ? ' Giữ '+data.retainedCount+' NCT ngoài danh sách mới vì ca đã có lịch sử ghi nhận.' : ''} Tổng trong ca: ${data.residentCount}.`;
}
