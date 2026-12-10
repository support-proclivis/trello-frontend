import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

const ActionFeedbackContext = createContext(null);

export function useActionFeedback() {
  return useContext(ActionFeedbackContext);
}

function ActionToast({ notice, onDismiss }) {
  useEffect(() => {
    if (notice.type !== "success") return;
    const timer = window.setTimeout(() => onDismiss(notice.id), 4000);
    return () => window.clearTimeout(timer);
  }, [notice, onDismiss]);

  return (
    <div className={`action-toast is-${notice.type}`}>
      <span className="action-toast-icon" aria-hidden="true">
        {notice.type === "pending" ? <span className="action-spinner" /> : notice.type === "success" ? "✓" : "!"}
      </span>
      <span role={notice.type === "error" ? "alert" : "status"}>{notice.message}</span>
      {notice.type !== "pending" && (
        <button type="button" className="btn ghost small action-toast-dismiss" aria-label="Dismiss message" onClick={() => onDismiss(notice.id)}>×</button>
      )}
    </div>
  );
}

export function ActionFeedbackProvider({ children }) {
  const [notices, setNotices] = useState([]);
  const nextId = useRef(0);
  const pendingKeys = useRef(new Set());

  const dismiss = useCallback((id) => setNotices((current) => current.filter((notice) => notice.id !== id)), []);
  const notify = useCallback((type, message, key) => {
    const id = ++nextId.current;
    setNotices((current) => [
      ...current.filter((notice) => !key || notice.key !== key),
      { id, key, type, message },
    ]);
    return id;
  }, []);

  async function runAction({ key, pending, success, onError }, work) {
    if (pendingKeys.current.has(key)) return undefined;
    pendingKeys.current.add(key);
    const noticeId = notify("pending", pending, key);
    try {
      const result = await work();
      if (success) notify("success", success, key);
      return result;
    } catch (error) {
      notify("error", error.message, key);
      onError?.(error.message);
      return undefined;
    } finally {
      pendingKeys.current.delete(key);
      dismiss(noticeId);
    }
  }

  const isPending = (key) => notices.some((notice) => notice.key === key && notice.type === "pending");
  return (
    <ActionFeedbackContext.Provider value={{ runAction, isPending, notify }}>
      {children}
      <div className="action-toasts" aria-label="Action notifications">
        {notices.map((notice) => <ActionToast key={notice.id} notice={notice} onDismiss={dismiss} />)}
      </div>
    </ActionFeedbackContext.Provider>
  );
}
