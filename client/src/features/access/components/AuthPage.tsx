import { useRef, type ReactNode } from 'react';
import { useInkCanvas } from '../hooks/useInkCanvas';
import '../auth-page.css';

export default function AuthPage({
  children,
  documentRestricted,
}: {
  children: ReactNode;
  documentRestricted?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useInkCanvas(canvas);
  return (
    <div className="auth-page">
      <div className="auth-page-art" aria-hidden="true">
        <canvas ref={canvas} className="auth-ink-canvas" />
        <div className="auth-art-grain" />
      </div>
      <section className="auth-page-intro" aria-labelledby="auth-intro-title">
        <h1 id="auth-intro-title">
          Một ý tưởng.
          <br />
          Muôn vàn <em>khả năng.</em>
        </h1>
        <p className="auth-intro-description">
          Cho những dòng viết đầu tiên, những cuộc cộng tác
          <br className="auth-desktop-break" /> và mọi điều bạn đang ấp ủ.
        </p>
        <div className="auth-paper-scene" aria-hidden="true">
          <div className="auth-paper-back" />
          <div className="auth-paper">
            <div className="auth-paper-heading">
              <span>GHI CHÉP CỦA CHÚNG MÌNH</span>
              <span>01 /</span>
            </div>
            <p>
              Mọi điều hay ho
              <br />
              đều bắt đầu từ đây
              <span className="auth-writing-caret" />.
            </p>
            <div className="auth-paper-rule" />
            <div className="auth-paper-rule is-short" />
            <span className="auth-paper-note">Cứ viết đi, ý tưởng sẽ đến.</span>
          </div>
          <span className="auth-collaboration-tag">
            Cùng nhau viết tiếp <span>↗</span>
          </span>
        </div>
      </section>
      <div className="auth-form-column">
        {documentRestricted && (
          <p className="access-denied-message" role="alert">
            Bạn chưa có quyền truy cập tài liệu này. Đăng nhập để kiểm tra lời mời được chia sẻ với
            bạn.
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
