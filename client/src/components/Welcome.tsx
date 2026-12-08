import { History, HardDrive, Users } from 'lucide-react';
import DocumentActions from './DocumentActions';
import { useConnectionStatus } from '../hooks/useConnectionStatus';

export default function Welcome({ onOpen, onCreate }: { onOpen: (name: string) => void; onCreate: (name: string) => void | Promise<void> }) {
  const isOnline = useConnectionStatus();
  return (
    <div className="welcome">
      <section className="welcome-intro" aria-labelledby="welcome-title">
        <h1 id="welcome-title">Ý tưởng của bạn.<br />Trang viết của <em>cả nhóm.</em></h1>
        <p>Từ ghi chú cuộc họp đến bản kế hoạch chung, đưa ý tưởng của nhóm vào cùng một trang viết.</p>
        <ul className="welcome-features">
          <li><Users size={19} aria-hidden="true" />Viết cùng lúc</li>
          <li><HardDrive size={19} aria-hidden="true" />Bản nháp trên thiết bị</li>
          <li><History size={19} aria-hidden="true" />Xem lại phiên bản</li>
        </ul>
      </section>
      <section className="welcome-actions" aria-labelledby="welcome-actions-title">
        <h2 id="welcome-actions-title">Bắt đầu trang viết của bạn</h2>
        <p>Mời đồng đội cùng viết bằng liên kết cộng tác của tài liệu.</p>
        <DocumentActions docName="" initialMode="create" onOpen={onOpen} onCreate={onCreate} />
        <p className="welcome-network" role={!isOnline ? 'status' : undefined}>{isOnline
          ? 'Lần mở tài liệu đầu tiên cần kết nối mạng.'
          : 'Bạn đang ngoại tuyến. Bạn có thể mở bản nháp đã dùng trên thiết bị này bằng liên kết hoặc mã tài liệu.'}</p>
      </section>
    </div>
  );
}
