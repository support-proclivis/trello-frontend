import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useActionFeedback } from "./ActionFeedback.jsx";

export default function ArchivedBoards({ onRestored, initialOpen = false }) {
  const navigate = useNavigate();
  const { runAction, isPending, notify } = useActionFeedback();
  const [open, setOpen] = useState(initialOpen);
  const [boards, setBoards] = useState(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const headingRef = useRef(null);
  const triggerRef = useRef(null);
  const restoring = isPending("restore-board");

  useEffect(() => {
    if (open) headingRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setBoards(null);
    setError("");
    api("/api/archived-boards", { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setBoards(items); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [open, retry]);

  function closeArchive() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  async function restoreBoard(board) {
    await runAction({
      key: "restore-board",
      pending: "Restoring board…",
      success: "Board restored.",
    }, async () => {
      await api(`/api/boards/${board.id}/archive?restore=true`, { method: "POST" });
      setBoards((items) => items?.filter((item) => item.id !== board.id) ?? null);
      try {
        await onRestored();
      } catch (failure) {
        notify("error", `The board was restored, but the workspace could not refresh. ${failure.message}`);
      }
    });
  }

  return (
    <>
      <button ref={triggerRef} className="btn ghost small" type="button" onClick={() => setOpen(true)}>Archived boards</button>
      {open && createPortal(
        <div className="modal-backdrop" onClick={closeArchive}>
          <div
            className="modal archived-boards-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="archived-boards-title"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => { if (event.key === "Escape") closeArchive(); }}
          >
            <div className="h-row">
              <h2 id="archived-boards-title" ref={headingRef} tabIndex={-1}>Archived boards</h2>
              <button className="btn ghost small" type="button" onClick={closeArchive}>Close</button>
            </div>
            {error && (
              <>
                <p className="error" role="alert">{error}</p>
                <button className="btn ghost small" type="button" onClick={() => setRetry((count) => count + 1)}>Try again</button>
              </>
            )}
            {boards === null && !error && <p className="muted" role="status">Loading archived boards…</p>}
            {boards?.length === 0 && <p className="muted">No archived boards to restore.</p>}
            {!!boards?.length && (
              <div className="archived-board-list">
                {boards.map((board) => (
                  <div className="archived-board-row" key={board.id}>
                    <div>
                      <strong>{board.name}</strong>
                      <div className="muted">{board.workspace_name}</div>
                    </div>
                    <div className="archived-board-actions">
                      <button className="btn ghost small" type="button" aria-label={`View ${board.name}`} disabled={restoring} onClick={() => navigate(`/board/${board.id}/archived`)}>
                        View
                      </button>
                      <button className="btn ghost small" type="button" aria-label={`Restore ${board.name}`} disabled={restoring} onClick={() => restoreBoard(board)}>
                        Restore
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
