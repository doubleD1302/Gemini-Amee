import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CircleHelp, TriangleAlert } from 'lucide-react';
import { t } from '../i18n';
import './ConfirmDialog.css';

type Confirm = (action: string, message: string, danger?: boolean) => Promise<boolean>;
const ConfirmContext = createContext<Confirm>(async () => false);
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<{ action: string; message: string; danger: boolean } | null>(null);
  const pending = useRef<((answer: boolean) => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useCallback<Confirm>((action, message, danger = false) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise(resolve => {
      pending.current = resolve;
      setRequest({ action, message, danger });
    });
  }, []);
  useLayoutEffect(() => { if (request) dialog.current?.showModal(); }, [request]);
  useEffect(() => () => { pending.current?.(false); pending.current = null; }, []);
  function finish(answer: boolean) {
    dialog.current?.close();
    setRequest(null);
    pending.current?.(answer);
    pending.current = null;
  }

  return <ConfirmContext.Provider value={confirm}>
    {children}
    {request && <dialog ref={dialog} className={'amee-confirm' + (request.danger ? ' danger' : '')}
      aria-labelledby="amee-confirm-title" aria-describedby="amee-confirm-body" role="alertdialog"
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => { event.preventDefault(); finish(false); }}>
      <div className="amee-confirm-content">
        <span className="amee-confirm-icon" aria-hidden="true">{request.danger ? <TriangleAlert size={20} /> : <CircleHelp size={20} />}</span>
        <div><h2 id="amee-confirm-title">{t(request.action)}</h2><p id="amee-confirm-body">{request.message}</p></div>
      </div>
      <div className="amee-confirm-actions">
        <button type="button" autoFocus onClick={() => finish(false)}>{t('Hủy')}</button>
        <button type="button" className="primary" onClick={() => finish(true)}>{t(request.action)}</button>
      </div>
    </dialog>}
  </ConfirmContext.Provider>;
}
