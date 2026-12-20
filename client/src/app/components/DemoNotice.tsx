/** Shared notice on both the welcome screen and document workspace. */
export default function DemoNotice({ authenticated = false }: { authenticated?: boolean }) {
  return (
    <aside className="demo-notice" aria-label="Lưu ý về dữ liệu thử nghiệm">
      <details>
        <summary>Demo công khai. Chỉ dùng dữ liệu mẫu
          <span className="demo-notice-toggle" aria-hidden="true">
            <span className="demo-notice-expand">Chi tiết</span>
            <span className="demo-notice-collapse">Thu gọn</span>
          </span>
        </summary>
        <p>{authenticated ? "Tài liệu mới chỉ dành cho chủ sở hữu. Bạn có thể cấp quyền truy cập qua email hoặc liên kết. Không nhập thông tin cá nhân hoặc bí mật trên bản demo công khai." : "Bất kỳ ai có mã tài liệu đều có thể xem, sửa và khôi phục lịch sử. Không nhập thông tin cá nhân hoặc bí mật."}</p>
      </details>
    </aside>
  );
}
