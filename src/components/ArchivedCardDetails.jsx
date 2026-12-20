import { apiDownload } from "../api";
import { formatISTDateTime } from "../dates.js";
import { useActionFeedback } from "./ActionFeedback.jsx";

function memberName(member) {
  return [member.first_name, member.last_name].filter(Boolean).join(" ") || member.username;
}

function ArchivedAttachments({ attachments }) {
  const { runAction, isPending } = useActionFeedback();
  if (!attachments.length) return null;

  async function download(attachment) {
    const blob = await runAction({
      key: `download-archived-attachment:${attachment.id}`,
      pending: "Downloading attachment…",
    }, () => apiDownload(attachment.url));
    if (!blob) return;

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = attachment.file_name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <ul className="archived-preview-attachments" aria-label="Attachments">
      {attachments.map((attachment) => (
        <li key={attachment.id}>
          <button type="button" className="btn ghost small" disabled={isPending(`download-archived-attachment:${attachment.id}`)} onClick={() => download(attachment)}>
            {attachment.file_name}
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function ArchivedCardDetails({ card, onClose }) {
  const description = (card.description || "").replace(/<[^>]+>/g, "");
  const due = formatISTDateTime(card.due_date);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="archived-card-title"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}
      >
        <div className="h-row">
          <div>
            <div className="muted">{card.card_uid}</div>
            <h2 id="archived-card-title">{card.title}</h2>
          </div>
          <button type="button" className="btn ghost small" onClick={onClose} autoFocus>Close</button>
        </div>
        <div className="archived-preview-card-content">
          <div className="labels">
            {card.labels.map((label) => <span key={label.id} className="label chip" style={{ background: label.color }}>{label.name}</span>)}
            {card.modules.map((module) => <span key={module.id} className="module-tag">{module.name}</span>)}
            <span className="badge">Frontend {card.frontend_completed ? "complete" : "pending"}</span>
            <span className="badge">Backend {card.backend_completed ? "complete" : "pending"}</span>
          </div>
          {description && <p className="comment-body">{description}</p>}
          <dl className="archived-preview-fields">
            <dt>Priority</dt><dd>{card.priority || "None"}</dd>
            {due && <><dt>Due date</dt><dd>{due}</dd></>}
            <dt>Members</dt><dd>{card.members.map(memberName).join(", ") || "Unassigned"}</dd>
          </dl>
          <ArchivedAttachments attachments={card.attachments} />
          {card.checklists.map((checklist) => (
            <section key={checklist.id} className="checklist">
              <h4>{checklist.name}</h4>
              <ul>
                {checklist.items.map((item) => <li key={item.id}>{item.completed ? <s>{item.name}</s> : item.name}</li>)}
              </ul>
            </section>
          ))}
          {!!card.comments.length && (
            <section className="archived-preview-comments" aria-label="Comments">
              <h4>Comments</h4>
              {card.comments.map((comment) => (
                <div key={comment.id}>
                  <small className="muted">{memberName(comment.author)} · {formatISTDateTime(comment.created_at)}</small>
                  <p className="comment-body">{comment.body}</p>
                  <ArchivedAttachments attachments={comment.attachments} />
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
