import { useId } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import Button from '../ui/Button';
import { useDocumentActions, type DocumentActionsInput } from '../hooks/useDocumentActions';

export default function DocumentActions(props: DocumentActionsInput) {
  const state = useDocumentActions(props);
  const id = useId();
  return (
    <div className="document-actions">
      <form className="inline-edit-form" onSubmit={(event) => void state.submit(event)}>
        <label htmlFor={id}>
          {state.creating ? 'Tên tài liệu mới' : 'Liên kết hoặc mã tài liệu'}
        </label>
        <input
          ref={state.inputRef}
          id={id}
          className="inline-edit-input"
          type="text"
          required
          value={state.value}
          onChange={(event) => state.setValue(event.target.value)}
          placeholder={
            state.creating ? 'Ví dụ Kế hoạch ra mắt' : 'Dán liên kết hoặc nhập mã tài liệu'
          }
          maxLength={state.creating ? 80 : undefined}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={!state.creating ? id + '-help' : undefined}
          aria-invalid={Boolean(state.error)}
        />
        {!state.creating && (
          <p id={id + '-help'}>
            {state.authenticated
              ? 'Bạn cần được cấp quyền để mở tài liệu.'
              : 'Dán liên kết cộng tác hoặc nhập mã đầy đủ. Tài liệu cũ có thể mở bằng tên. Mã chưa tồn tại sẽ mở một tài liệu trống.'}
          </p>
        )}
        {state.error && (
          <p className="document-action-error" role="alert">
            {state.error}
          </p>
        )}
        <Button
          variant="primary"
          type="submit"
          className="inline-edit-submit"
          disabled={!state.value.trim() || state.submitting}
        >
          {state.creating ? (
            <Plus size={16} aria-hidden="true" />
          ) : (
            <ArrowRight size={16} aria-hidden="true" />
          )}
          {state.submitting ? 'Đang xử lý…' : state.creating ? 'Tạo tài liệu' : 'Mở tài liệu'}
        </Button>
      </form>
      <Button
        variant="ghost"
        className="document-create-btn"
        disabled={state.submitting}
        onClick={state.toggle}
      >
        {state.creating ? 'Mở tài liệu' : 'Tạo tài liệu mới'}
      </Button>
    </div>
  );
}
