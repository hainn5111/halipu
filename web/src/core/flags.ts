// Cờ build. Bản deploy từ main KHÔNG đặt VITE_ENABLE_PROBE → công cụ dò và thao tác GHI chưa kiểm chứng bị tắt.
export const PREVIEW_TOOLS = import.meta.env.VITE_ENABLE_PROBE === '1' || import.meta.env.DEV;
/** Thao tác ghi lên Fonda (sửa/xoá/tạo template). Hiện chỉ bật ở bản preview cho tới khi được kiểm chứng. */
export const WRITE_ENABLED = PREVIEW_TOOLS;
/** Thêm/sửa/xoá template (model, loại cột) — có ở mọi bản. Phần thử nghiệm (ô tự sinh, bỏ qua kiểm tra, sửa JSON trực tiếp) vẫn chỉ ở bản preview (PREVIEW_TOOLS). */
export const TEMPLATE_WRITE = true;
