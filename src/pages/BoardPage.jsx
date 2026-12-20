import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { api, apiDownload } from "../api";
import { defaultTimeOnDateChange, formatISTDateTime, parseServerDate, toLocalInputValue } from "../dates";
import { sortAlphabetically } from "../sorting.js";
import Topbar from "../components/Topbar.jsx";
import ArchivedCardDetails from "../components/ArchivedCardDetails.jsx";
import { useActionFeedback } from "../components/ActionFeedback.jsx";

const PRIOS = ["critical", "high", "medium", "low", "none"];
const MEMBER_ROLE_GROUPS = [
  { value: "frontend", label: "Frontend" },
  { value: "backend", label: "Backend" },
  { value: "tester", label: "Tester" },
  { value: "", label: "Unassigned" },
];
const CARD_COMPLETION_TEAMS = [
  { field: "frontend_completed", label: "Frontend" },
  { field: "backend_completed", label: "Backend" },
];
const LIST_DRAG_TYPE = "application/x-boardly-list";
const EXPORT_COLUMNS = [
  { key: "card_uid", label: "Card ID" },
  { key: "title", label: "Title" },
  { key: "description", label: "Description" },
  { key: "status", label: "Status" },
  { key: "list", label: "Board column" },
  { key: "priority", label: "Priority" },
  { key: "start_date", label: "Start date" },
  { key: "due_date", label: "Due date" },
  { key: "labels", label: "Labels" },
  { key: "members", label: "Members" },
  { key: "created_at", label: "Created" },
  { key: "updated_at", label: "Updated" },
  { key: "location", label: "Location" },
];
const DATE_FIELDS = sortAlphabetically([
  { value: "due_date", label: "Due date" },
  { value: "start_date", label: "Start date" },
  { value: "created_at", label: "Created date" },
  { value: "updated_at", label: "Updated date" },
], (field) => field.label);
const BOARD_MEMBER_ROLES = sortAlphabetically([
  { value: "member", label: "Member" },
  { value: "viewer", label: "Viewer" },
  { value: "board_admin", label: "Board admin" },
], (role) => role.label);

function initials(u) {
  return ((u?.first_name?.[0] || u?.username?.[0] || "?") + (u?.last_name?.[0] || "")).toUpperCase();
}

function getBoardTextColor(background) {
  const hex = background?.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (!hex) return "#fff";

  const value = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255);
  const luminance = channels
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);

  return luminance > 0.179 ? "#111" : "#fff";
}

function dueLabel(due) {
  if (!due) return null;
  const d = parseServerDate(due);
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date();
  const same = d.toDateString() === today.toDateString();
  const overdue = d < today && !same;
  return {
    text: d.toLocaleDateString(),
    shortText: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    overdue,
    today: same,
  };
}

function formatSystemCommentBody(body) {
  return body.replace(/\bat (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC$/, (_, date, time) => {
    const formatted = formatISTDateTime(`${date}T${time}:00Z`);
    return formatted ? `at ${formatted}` : `at ${date} ${time} UTC`;
  });
}

function formatActivityMessage(activity, members) {
  const actor = activity.actor?.username || "A user";
  const team = CARD_COMPLETION_TEAMS.find(({ field }) => field === activity.field);
  if (activity.action === "update" && team) {
    return activity.new_value === "True"
      ? `${actor} marked ${team.label} as complete`
      : `${actor} reopened ${team.label}`;
  }
  if (activity.action === "update" && activity.field === "status") {
    if (activity.new_value === "done") return `${actor} marked as completed`;
    if (activity.old_value === "done" && activity.new_value === "open") {
      return `${actor} marked as not completed`;
    }
  }
  const oldValue = formatActivityValue(activity.field, activity.old_value, members);
  const newValue = formatActivityValue(activity.field, activity.new_value, members);
  return `${actor} ${activity.action} ${activity.field} ${oldValue ? `${oldValue} -> ${newValue}` : newValue}`;
}

function CardCompletionButtons({ card, disabled, onToggle }) {
  return (
    <div className="card-completion-buttons" role="group" aria-label={`Team completion for ${card.title}`}>
      {CARD_COMPLETION_TEAMS.map((team) => {
        const completed = card[team.field] ?? (card.status === "done");
        return (
          <button
            key={team.field}
            type="button"
            className={`card-completion${completed ? " is-completed" : ""}`}
            aria-pressed={completed}
            disabled={disabled}
            title={completed ? `Reopen ${team.label}` : `Mark ${team.label} as complete`}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(team, !completed);
            }}
            onDragStart={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
          >
            <span className="card-completion-check" aria-hidden="true">{completed ? "✓" : ""}</span>
            {team.label}
          </button>
        );
      })}
    </div>
  );
}

function useMemberWorkloads(boardId, enabled, source) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    setResult(null);
    if (!enabled) return undefined;
    const controller = new AbortController();
    api(`/api/boards/${boardId}/member-workloads`, { signal: controller.signal })
      .then((counts) => { if (!controller.signal.aborted) setResult({ counts }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ error: true }); });
    return () => controller.abort();
  }, [boardId, enabled, source]);

  return result;
}

function MemberWorkloadCount({ count }) {
  if (!Number.isInteger(count)) return null;
  return (
    <span className="badge member-workload-count" title="Pending cards on boards you can both access">
      {count} pending
    </span>
  );
}

async function saveTeamCompletion(cardId, field, completed) {
  const updated = await api(`/api/cards/${cardId}`, {
    method: "PUT",
    body: JSON.stringify({ [field]: completed }),
  });
  if (typeof updated?.[field] !== "boolean") {
    throw new Error("Update the backend to enable team completion.");
  }
  if (updated[field] !== completed) {
    throw new Error("The server did not confirm the completion change. Refresh the card and try again.");
  }
  return updated;
}

function formatActivityValue(field, value, members) {
  if (value == null) return "";
  if (field === "member") {
    const memberId = Number(value);
    if (Number.isInteger(memberId) && memberId > 0) {
      return members.find((member) => member.id === memberId)?.username || value;
    }
    return value;
  }
  if (field !== "description") return value;
  return new DOMParser().parseFromString(String(value), "text/html").body.textContent || "";
}

function getPastedImages(clipboardData) {
  return Array.from(clipboardData?.items || [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter(Boolean);
}

function CardAttachment({ attachment, onPreview, onDelete, deletingId }) {
  const [objectUrl, setObjectUrl] = useState("");
  const [loadError, setLoadError] = useState(false);
  // The uploads endpoint determines the served image type from the stored extension.
  const isImage = /\.(png|jpe?g|gif|webp)$/i.test(attachment.url);
  const deleting = deletingId === attachment.id;

  useEffect(() => {
    let cancelled = false;
    let createdUrl = "";
    setObjectUrl("");
    setLoadError(false);
    apiDownload(attachment.url)
      .then((blob) => {
        createdUrl = URL.createObjectURL(blob);
        if (cancelled) URL.revokeObjectURL(createdUrl);
        else setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [attachment.id, attachment.url]);

  const label = loadError ? `${attachment.file_name} unavailable` : attachment.file_name;
  const content = (
    <>
      {isImage && objectUrl && !loadError ? (
        <img src={objectUrl} alt="" onError={() => setLoadError(true)} />
      ) : (
        <span className="attachment-file-icon" aria-hidden="true">{loadError ? "!" : "↗"}</span>
      )}
      <span className="attachment-name">{loadError ? "Attachment unavailable" : attachment.file_name}</span>
    </>
  );

  return (
    <div className="attachment-item">
      {isImage ? (
        <button
          type="button"
          className="attachment-preview-trigger"
          disabled={!objectUrl || loadError || deleting}
          aria-label={loadError ? label : `Preview ${label}`}
          aria-haspopup="dialog"
          onClick={() => onPreview({ url: objectUrl, name: attachment.file_name })}
        >
          {content}
        </button>
      ) : (
        <a className="attachment-download" href={!deleting && objectUrl ? objectUrl : undefined} download={attachment.file_name} aria-label={label}>
          {content}
        </a>
      )}
      {onDelete && (
        <button
          type="button"
          className="btn ghost small attachment-delete"
          aria-label={`Delete ${attachment.file_name}`}
          disabled={deletingId !== null}
          onClick={() => onDelete(attachment)}
        >
          {deleting ? "Deleting…" : "Delete"}
        </button>
      )}
    </div>
  );
}

export default function BoardPage({ user, archivedView = false }) {
  const { id } = useParams();
  const { runAction, isPending } = useActionFeedback();
  const boardRequest = useRef(0);
  const reportRequest = useRef(0);
  const location = useLocation();
  const navigate = useNavigate();
  const boardSwitcherRef = useRef(null);
  const cardFilterInputRef = useRef(null);
  const memberFilterRef = useRef(null);
  const moduleFilterRef = useRef(null);
  const [board, setBoard] = useState(null);
  const [accessibleBoards, setAccessibleBoards] = useState([]);
  const [boardSwitcherError, setBoardSwitcherError] = useState("");
  const [showBoardSwitcher, setShowBoardSwitcher] = useState(false);
  const [filter, setFilter] = useState("");
  const [prio, setPrio] = useState("");
  const [labelId, setLabelId] = useState("");
  const [memberFilterIds, setMemberFilterIds] = useState([]);
  const [moduleFilterIds, setModuleFilterIds] = useState([]);
  const [showMemberFilter, setShowMemberFilter] = useState(false);
  const [showModuleFilter, setShowModuleFilter] = useState(false);
  const [card, setCard] = useState(null);
  const [newList, setNewList] = useState("");
  const [error, setError] = useState("");
  const [cardActionError, setCardActionError] = useState("");
  const [draggingListId, setDraggingListId] = useState(null);
  const [dragOverListId, setDragOverListId] = useState(null);
  const [notes, setNotes] = useState([]);
  const [report, setReport] = useState(null);
  const [showExport, setShowExport] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showArchivedCards, setShowArchivedCards] = useState(false);
  const [showBoardMembers, setShowBoardMembers] = useState(false);
  const readOnly = archivedView && board?.writable !== true;
  const showMemberWorkloads = board?.is_workspace_admin === true && board.writable === true
    && board.members.some((member) => member.member_category);
  const memberWorkloads = useMemberWorkloads(board?.id, showMemberFilter && showMemberWorkloads, board);

  useEffect(() => {
    if (!showBoardSwitcher) return undefined;
    function closeOnOutsideClick(event) {
      if (!boardSwitcherRef.current?.contains(event.target)) setShowBoardSwitcher(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [showBoardSwitcher]);

  useEffect(() => {
    if (!showMemberFilter) return undefined;
    function closeOnOutsideClick(event) {
      if (!memberFilterRef.current?.contains(event.target)) setShowMemberFilter(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [showMemberFilter]);

  useEffect(() => {
    if (!showModuleFilter) return undefined;
    function closeOnOutsideClick(event) {
      if (!moduleFilterRef.current?.contains(event.target)) setShowModuleFilter(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [showModuleFilter]);

  function refreshReport() {
    if (archivedView) return;
    const request = ++reportRequest.current;
    api(`/api/reports/board/${id}`).then((result) => {
      if (request === reportRequest.current) setReport(result);
    }).catch(() => {
      if (request === reportRequest.current) setReport(null);
    });
  }

  async function load() {
    const request = ++boardRequest.current;
    refreshReport();
    const b = await api(`/api/boards/${id}${archivedView ? "/archived-view" : ""}`);
    if (request !== boardRequest.current) return;
    setBoard(b);
    const requestedCardId = location.state?.openCardId;
    if (requestedCardId != null) {
      const requestedCard = b.lists.flatMap((list) => list.cards).find((item) => item.id === Number(requestedCardId));
      if (requestedCard) {
        setCard(requestedCard);
      } else {
        setError("The searched card is no longer available on this board.");
      }
      navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
    } else {
      setCard((current) => current && (b.lists.flatMap((list) => list.cards).find((item) => item.id === current.id) || current));
    }
  }
  useEffect(() => {
    setCard(null);
    setReport(null);
    setError("");
    load().catch((e) => setError(e.message));
    api("/api/accessible-boards")
      .then((items) => {
        setAccessibleBoards(items);
        setBoardSwitcherError("");
      })
      .catch((e) => setBoardSwitcherError(e.message));
    api("/api/notifications").then(setNotes).catch(() => {});
  }, [id, archivedView]);

  function backToBoards() {
    navigate("/", archivedView ? { state: { openArchivedBoards: true } } : undefined);
  }

  const lists = board?.lists || [];
  const hasActiveFilters = Boolean(filter || prio || labelId || memberFilterIds.length || moduleFilterIds.length);
  const filteredLists = useMemo(() => {
    return lists.map((l) => ({
      ...l,
      cards: l.cards.filter((c) => {
        if (filter && !(`${c.title} ${c.card_uid}`.toLowerCase().includes(filter.toLowerCase()))) return false;
        if (prio && c.priority !== prio) return false;
        if (labelId && !c.labels.some((x) => String(x.id) === String(labelId))) return false;
        if (memberFilterIds.length && !c.members.some((member) => memberFilterIds.includes(member.id))) return false;
        if (moduleFilterIds.length && !(c.modules || []).some((module) => moduleFilterIds.includes(module.id))) return false;
        return true;
      }),
    }));
  }, [lists, filter, prio, labelId, memberFilterIds, moduleFilterIds]);

  function clearBoardFilters() {
    setFilter("");
    setPrio("");
    setLabelId("");
    setMemberFilterIds([]);
    setModuleFilterIds([]);
    setShowMemberFilter(false);
    setShowModuleFilter(false);
    cardFilterInputRef.current?.focus();
  }

  const summary = useMemo(() => {
    if (!archivedView && !memberFilterIds.length) return report;

    const now = Date.now();
    const counts = { total: 0, overdue: 0 };
    for (const list of filteredLists) {
      if (list.archived) continue;
      counts.total += list.cards.length;
      for (const card of list.cards) {
        if (card.status !== "done" && parseServerDate(card.due_date)?.getTime() < now) {
          counts.overdue += 1;
        }
      }
    }
    return counts;
  }, [archivedView, filteredLists, memberFilterIds.length, report]);

  async function addList(e) {
    e.preventDefault();
    if (!newList.trim()) return;
    try {
      await api("/api/lists", { method: "POST", body: JSON.stringify({ name: newList, board_id: Number(id) }) });
      setNewList("");
      setError("");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function editList(listId, name) {
    try {
      await api(`/api/lists/${listId}`, { method: "PUT", body: JSON.stringify({ name }) });
      setError("");
      await load();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  async function deleteList(list) {
    if (!window.confirm(`Delete "${list.name}" and all cards in it? This cannot be undone.`)) return false;
    try {
      await api(`/api/lists/${list.id}`, { method: "DELETE" });
      setError("");
      await load();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  async function reorderList(listId, position) {
    try {
      await api(`/api/lists/${listId}/move?position=${position}`, { method: "POST" });
      setError("");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  function applyCard(updated) {
    setBoard((current) => {
      if (!current || current.id !== updated.board_id) return current;
      return {
        ...current,
        lists: current.lists.map((list) => {
          const belongsHere = !updated.archived && list.id === updated.list_id;
          const index = list.cards.findIndex((item) => item.id === updated.id);
          if (!belongsHere && index < 0) return list;
          if (!belongsHere) return { ...list, cards: list.cards.filter((item) => item.id !== updated.id) };
          const cards = index < 0
            ? [...list.cards, updated]
            : list.cards.map((item) => item.id === updated.id ? updated : item);
          return { ...list, cards: cards.sort((first, second) => first.position - second.position) };
        }),
      };
    });
    setCard((current) => current?.id === updated.id ? (updated.archived ? null : updated) : current);
  }

  async function addCard(listId, title, dueDate) {
    const created = await runAction({ key: `create-card:${listId}`, pending: "Adding card…", success: "Card added successfully." }, () => api("/api/cards", {
      method: "POST",
      body: JSON.stringify({
        title,
        list_id: listId,
        due_date: new Date(dueDate).toISOString(),
      }),
    }));
    if (!created) return false;
    applyCard(created);
    refreshReport();
    return true;
  }

  async function moveCard(cardId, listId) {
    const moved = await runAction({ key: `board-card:${cardId}`, pending: "Moving card…", success: "Card moved successfully." }, () => (
      api(`/api/cards/${cardId}/move`, { method: "POST", body: JSON.stringify({ list_id: listId }) })
    ));
    if (moved) {
      applyCard(moved);
      refreshReport();
    }
  }

  async function toggleCardCompletion(card, { field, label }, completed) {
    const updated = await runAction({
      key: `board-card:${card.id}`,
      pending: `Updating ${label} completion…`,
      success: completed ? `${label} marked complete.` : `${label} reopened.`,
    }, () => saveTeamCompletion(card.id, field, completed));
    if (updated) {
      applyCard(updated);
      if (updated.status !== card.status) refreshReport();
    }
  }

  async function archiveBoard() {
    const result = await runAction({
      key: `archive-board:${board.id}`,
      pending: "Archiving board…",
      success: "Board archived. You can restore it from Archived boards.",
    }, () => api(`/api/boards/${board.id}/archive`, { method: "POST" }));
    if (result) navigate("/", { replace: true });
  }

  async function dropList(draggedListId, targetListId, afterTarget) {
    setDragOverListId(null);
    const draggedIndex = lists.findIndex((list) => list.id === draggedListId);
    const targetIndex = lists.findIndex((list) => list.id === targetListId);
    if (draggedIndex < 0 || draggedListId === targetListId || targetIndex < 0) return;
    const position = targetIndex + (afterTarget ? 1 : 0) - (draggedIndex < targetIndex ? 1 : 0);
    await reorderList(draggedListId, position);
  }

  if (!board || board.id !== Number(id)) return (
    <div className="page">
      {error ? (
        <>
          <p role="alert">{error}</p>
          <div className="workspace-actions">
            <button className="btn" onClick={() => { setError(""); load().catch((failure) => setError(failure.message)); }}>Try again</button>
            <button type="button" className="btn ghost" onClick={backToBoards}>{archivedView ? "Back to archived boards" : "Back to boards"}</button>
          </div>
        </>
      ) : <div className="action-loading" role="status"><span className="action-spinner" aria-hidden="true" />Loading board…</div>}
    </div>
  );

  const visibleLists = filteredLists.filter((list) => !list.archived);

  return (
    <div className="app-shell">
      <Topbar
        user={user}
        extra={
          <>
            <input ref={cardFilterInputRef} className="search" aria-label="Filter cards" placeholder="Filter cards" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <select className="search" aria-label="Filter cards by priority" value={prio} onChange={(e) => setPrio(e.target.value)}>
              <option value="">All priorities</option>
              {sortAlphabetically(PRIOS).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className="search" aria-label="Filter cards by label" value={labelId} onChange={(e) => setLabelId(e.target.value)}>
              <option value="">All labels</option>
              {sortAlphabetically(board.labels, (label) => label.name).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <div className="member-filter" ref={moduleFilterRef}>
              <button
                type="button"
                className="search member-filter-trigger module-filter-trigger"
                aria-label="Filter cards by module"
                aria-expanded={showModuleFilter}
                aria-haspopup="listbox"
                onClick={() => setShowModuleFilter((open) => !open)}
              >
                {moduleFilterIds.length
                  ? `${moduleFilterIds.length} module${moduleFilterIds.length === 1 ? "" : "s"}`
                  : "All modules"}
                <span aria-hidden="true">{showModuleFilter ? "▴" : "▾"}</span>
              </button>
              {showModuleFilter && (
                <div className="member-filter-options" role="listbox" aria-label="Filter cards by module" aria-multiselectable="true">
                  {sortAlphabetically(board.modules || [], (module) => module.name).map((module) => (
                    <label className="member-filter-option" key={module.id}>
                      <input
                        type="checkbox"
                        checked={moduleFilterIds.includes(module.id)}
                        onChange={() => setModuleFilterIds((selected) => (
                          selected.includes(module.id)
                            ? selected.filter((moduleId) => moduleId !== module.id)
                            : [...selected, module.id]
                        ))}
                      />
                      <span>{module.name}</span>
                    </label>
                  ))}
                  {!(board.modules || []).length && (
                    <div className="member-filter-empty">No modules available.</div>
                  )}
                  {!!moduleFilterIds.length && (
                    <button className="btn ghost small member-filter-clear" type="button" aria-label="Clear module selection" onClick={() => setModuleFilterIds([])}>
                      Clear selection
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="member-filter" ref={memberFilterRef}>
              <button
                type="button"
                className="search member-filter-trigger"
                aria-label="Filter cards by members"
                aria-expanded={showMemberFilter}
                aria-haspopup="listbox"
                onClick={() => setShowMemberFilter((open) => !open)}
              >
                {memberFilterIds.length
                  ? `${memberFilterIds.length} member${memberFilterIds.length === 1 ? "" : "s"}`
                  : "All members"}
                <span aria-hidden="true">{showMemberFilter ? "▴" : "▾"}</span>
              </button>
              {showMemberFilter && (
                <div className="member-filter-options" role="listbox" aria-label="Filter cards by members" aria-multiselectable="true">
                  {showMemberWorkloads && !memberWorkloads?.counts && (
                    <div className="member-filter-empty" role="status">
                      {memberWorkloads?.error ? "Pending card counts unavailable." : "Loading pending card counts…"}
                    </div>
                  )}
                  {sortAlphabetically(board.members, (member) => member.first_name || member.username).map((member) => (
                    <label className="member-filter-option" key={member.id}>
                      <input
                        type="checkbox"
                        checked={memberFilterIds.includes(member.id)}
                        onChange={() => setMemberFilterIds((selected) => (
                          selected.includes(member.id)
                            ? selected.filter((memberId) => memberId !== member.id)
                            : [...selected, member.id]
                        ))}
                      />
                      <span className="member-filter-name">
                        {member.member_category
                          ? `[${member.member_category.charAt(0).toUpperCase() + member.member_category.slice(1)}] `
                          : ""}
                        {member.first_name || member.username}
                      </span>
                      {showMemberWorkloads && <MemberWorkloadCount count={memberWorkloads?.counts?.[member.id]} />}
                    </label>
                  ))}
                  {!board.members.length && <div className="member-filter-empty">No board members available.</div>}
                  {!!memberFilterIds.length && (
                    <button className="btn ghost small member-filter-clear" type="button" aria-label="Clear member selection" onClick={() => setMemberFilterIds([])}>
                      Clear selection
                    </button>
                  )}
                </div>
              )}
            </div>
            {hasActiveFilters && (
              <button className="btn ghost small board-clear-filters" type="button" onClick={clearBoardFilters}>
                Clear filters
              </button>
            )}
          </>
        }
      />
      <div
        className="board-page"
        style={{
          background: `linear-gradient(180deg, ${board.background}, var(--board-page-end))`,
          "--board-text-color": getBoardTextColor(board.background),
        }}
      >
        <div className="board-bar">
          <div>
            <h2 style={{ margin: 0 }}>{board.name}</h2>
            <div className="muted">
              {board.description}
              {archivedView && <span className="board-summary">{readOnly ? "Archived · Read-only" : "Archived"}</span>}
              {summary && (
                <span className="board-summary">
                  · {summary.total} cards · {summary.overdue} overdue
                </span>
              )}
            </div>
          </div>
          <div className="board-actions">
            {archivedView && (
              <button type="button" className="btn ghost small" onClick={backToBoards}>Back to archived boards</button>
            )}
            {!readOnly && (
              <>
                {board.can_manage_board_members && (
                  <button className="btn ghost small" onClick={() => setShowBoardMembers(true)}>Manage members</button>
                )}
                {board.can_manage_archived_cards && (
                  <button className="btn ghost small" onClick={() => setShowArchivedCards(true)}>Archived cards</button>
                )}
                {!archivedView && board.can_archive && (
                  <button type="button" className="btn ghost small" disabled={isPending(`archive-board:${board.id}`)} onClick={archiveBoard}>
                    Archive board
                  </button>
                )}
                <button className="btn ghost small" onClick={() => setShowImport(true)}>Import Excel</button>
                <button className="btn ghost small" onClick={() => setShowExport(true)}>Export Excel</button>
                <form onSubmit={addList} className="board-add-list">
                  <input className="search" placeholder="New list" value={newList} onChange={(e) => setNewList(e.target.value)} />
                  <button className="btn small">Add</button>
                </form>
              </>
            )}
          </div>
        </div>
        {visibleLists.length > 1 && (
          <label className="board-list-picker">
            Jump to list
            <select className="search" value="" onChange={(event) => {
              document.getElementById(`board-list-${event.target.value}`)?.scrollIntoView({ block: "nearest", inline: "start" });
            }}>
              <option value="" disabled>Choose a list</option>
              {visibleLists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
            </select>
          </label>
        )}
        {error && <div className="error" role="alert" style={{ padding: "8px 18px 0" }}>{error}</div>}
        <div
          className="lists"
          onDragOver={readOnly ? undefined : (e) => {
            if (e.dataTransfer.types.includes(LIST_DRAG_TYPE)) e.preventDefault();
          }}
          onDrop={readOnly ? undefined : (e) => {
            const movedListId = e.dataTransfer.getData(LIST_DRAG_TYPE);
            if (!movedListId) return;
            e.preventDefault();
            reorderList(Number(movedListId), lists.length - 1);
            setDragOverListId(null);
          }}
        >
          {visibleLists.map((list) => {
            const listIndex = lists.findIndex((item) => item.id === list.id);
            return (
            <ListColumn
              key={list.id}
              list={list}
              readOnly={readOnly}
              listIndex={listIndex}
              isDragging={draggingListId === list.id}
              isDropTarget={dragOverListId === list.id && draggingListId !== list.id}
              onListDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(LIST_DRAG_TYPE, String(list.id));
                setDraggingListId(list.id);
              }}
              onListDragEnd={() => {
                setDraggingListId(null);
                setDragOverListId(null);
              }}
              onListDragOver={() => setDragOverListId(list.id)}
              onListDrop={(draggedListId, afterTarget) => dropList(draggedListId, list.id, afterTarget)}
              onAdd={(t, due) => addCard(list.id, t, due)}
              addingCard={isPending(`create-card:${list.id}`)}
              cardBusy={(cardId) => isPending(`board-card:${cardId}`)}
              canEditCards={board.writable !== false}
              onOpen={setCard}
              onToggleCompletion={toggleCardCompletion}
              onDropCard={(cardId) => moveCard(cardId, list.id)}
              onEdit={editList}
              onDelete={deleteList}
              onReorder={(position) => reorderList(list.id, position)}
            />
            );
          })}
        </div>
      </div>
      {!readOnly && showExport && (
        <BoardExportModal
          boardId={board.id}
          boardName={board.name}
          lists={filteredLists}
          allLists={lists}
          filter={filter}
          priority={prio}
          labelId={labelId}
          onClose={() => setShowExport(false)}
        />
      )}
      {!readOnly && showImport && (
        <BoardImportModal
          boardId={board.id}
          boardName={board.name}
          onClose={() => setShowImport(false)}
          onComplete={load}
        />
      )}
      {!readOnly && showArchivedCards && (
        <ArchivedCardsModal
          boardId={board.id}
          onClose={() => setShowArchivedCards(false)}
          onRestored={load}
        />
      )}
      {!readOnly && showBoardMembers && (
        <BoardMembersModal
          board={board}
          onClose={() => setShowBoardMembers(false)}
          onChanged={load}
        />
      )}
      {readOnly && card && <ArchivedCardDetails card={card} onClose={() => setCard(null)} />}
      {!readOnly && card && <CardModal
        card={card}
        board={board}
        user={user}
        error={cardActionError}
        onError={setCardActionError}
        onClose={() => { setCard(null); setCardActionError(""); }}
        onChange={async (updated) => {
          if (!updated || (!board.can_manage_archived_cards && !updated.members.some((member) => member.id === user?.id))) {
            await load();
            return;
          }
          if (updated.due_date !== card.due_date || updated.status !== card.status) refreshReport();
          applyCard(updated);
        }}
        onArchive={async () => {
          await api(`/api/cards/${card.id}/archive`, { method: "POST" });
          applyCard({ ...card, archived: true });
          setCardActionError("");
          refreshReport();
        }}
        onTransferComplete={async (result) => {
          setCard(null);
          setCardActionError("");
          if (result.mode === "move") {
            navigate(`/board/${result.board_id}`);
          } else {
            try {
              await load();
            } catch (e) {
              setError(e.message);
            }
          }
        }}
      />}
      <div className="board-switcher" ref={boardSwitcherRef}>
        <button className="btn board-switcher-trigger" onClick={() => setShowBoardSwitcher((open) => !open)}>
          Switch boards <span aria-hidden="true">▾</span>
        </button>
        {showBoardSwitcher && (
          <div className="board-switcher-menu">
            <strong>Accessible boards</strong>
            {boardSwitcherError && <span className="error">{boardSwitcherError}</span>}
            {accessibleBoards.length === 0 && <span className="muted">No boards available</span>}
            {sortAlphabetically(accessibleBoards, (item) => item.name).map((item) => (
              <button
                key={item.id}
                className={`board-switcher-option${String(item.id) === String(id) ? " is-current" : ""}`}
                onClick={() => {
                  setShowBoardSwitcher(false);
                  if (String(item.id) !== String(id)) navigate(`/board/${item.id}`);
                }}
              >
                <span className="board-switcher-color" style={{ background: item.background }} />
                <span>{item.name}</span>
                {!item.writable && <span className="muted">View only</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function BoardExportModal({ boardId, boardName, lists, allLists, filter, priority, labelId, onClose }) {
  const exportableLists = allLists.filter((list) => !list.archived);
  const statuses = [...new Set(exportableLists.flatMap((list) => list.cards.map((item) => item.status ?? "")))].sort();
  const [selectedColumns, setSelectedColumns] = useState(EXPORT_COLUMNS.map((column) => column.key));
  const [selectedStatuses, setSelectedStatuses] = useState(statuses);
  const [selectedListIds, setSelectedListIds] = useState(exportableLists.map((list) => list.id));
  const [dateField, setDateField] = useState("due_date");
  const [startDateTime, setStartDateTime] = useState("");
  const [endDateTime, setEndDateTime] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const filteredLists = lists.filter((list) => !list.archived && selectedListIds.includes(list.id));
  const startTimestamp = startDateTime ? new Date(startDateTime).getTime() : null;
  const endTimestamp = endDateTime ? new Date(endDateTime).getTime() : null;
  const invalidDateRange = startTimestamp !== null && endTimestamp !== null && startTimestamp > endTimestamp;
  const matchingCount = filteredLists.reduce(
    (count, list) => count + list.cards.filter((item) => {
      if (!selectedStatuses.includes(item.status ?? "")) return false;
      if (!startDateTime && !endDateTime) return true;
      const value = item[dateField];
      if (!value) return false;
      const cardTimestamp = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`);
      if (Number.isNaN(cardTimestamp)) return false;
      return (startTimestamp === null || cardTimestamp >= startTimestamp)
        && (endTimestamp === null || cardTimestamp <= endTimestamp);
    }).length,
    0,
  );

  function toggleSelection(value, selected, setSelected) {
    setSelected(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]);
  }

  async function download() {
    if (!selectedColumns.length || !matchingCount) return;
    setExporting(true);
    setError("");
    try {
      const file = await apiDownload(`/api/boards/${boardId}/export`, {
        method: "POST",
        body: JSON.stringify({
          columns: selectedColumns,
          statuses: selectedStatuses,
          list_ids: selectedListIds,
          search: filter,
          priority,
          label_id: labelId ? Number(labelId) : null,
          date_field: dateField,
          start_datetime: startDateTime ? new Date(startDateTime).toISOString() : null,
          end_datetime: endDateTime ? new Date(endDateTime).toISOString() : null,
        }),
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      const safeBoardName = boardName.trim().replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "board";
      link.href = url;
      link.download = `${safeBoardName}-cards.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onClose();
    } catch (downloadError) {
      setError(downloadError.message || "The Excel file could not be downloaded.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal export-modal" role="dialog" aria-modal="true" aria-labelledby="export-title" onClick={(event) => event.stopPropagation()}>
        <div className="h-row">
          <div>
            <h2 id="export-title">Export board to Excel</h2>
            <div className="muted">Choose the fields, statuses, and board columns to include.</div>
          </div>
          <button className="btn ghost small" onClick={onClose} disabled={exporting}>Close</button>
        </div>
        <p className="muted export-filter-note">
          Current card search, priority, and label filters will also be applied.
        </p>
        <section className="export-section">
          <h3>Date and time range</h3>
          <div className="export-date-range">
            <label>
              <span>Date to filter</span>
              <select value={dateField} onChange={(event) => setDateField(event.target.value)}>
                {DATE_FIELDS.map((field) => <option key={field.value} value={field.value}>{field.label}</option>)}
              </select>
            </label>
            <label>
              <span>Start date and time</span>
              <input type="datetime-local" value={startDateTime} onChange={(event) => setStartDateTime(defaultTimeOnDateChange(startDateTime, event.target.value))} />
            </label>
            <label>
              <span>End date and time</span>
              <input type="datetime-local" value={endDateTime} onChange={(event) => setEndDateTime(defaultTimeOnDateChange(endDateTime, event.target.value))} />
            </label>
          </div>
          {invalidDateRange && <div className="error" role="alert">Start date/time must be before or equal to end date/time.</div>}
        </section>
        <section className="export-section">
          <div className="h-row">
            <h3>Fields</h3>
            <div className="export-actions">
              <button className="btn ghost small" onClick={() => setSelectedColumns(EXPORT_COLUMNS.map((column) => column.key))}>Select all</button>
              <button className="btn ghost small" onClick={() => setSelectedColumns([])}>Clear</button>
            </div>
          </div>
          <div className="export-options">
            {EXPORT_COLUMNS.map((column) => (
              <label className="export-option" key={column.key}>
                <input
                  type="checkbox"
                  checked={selectedColumns.includes(column.key)}
                  onChange={() => toggleSelection(column.key, selectedColumns, setSelectedColumns)}
                />
                {column.label}
              </label>
            ))}
          </div>
        </section>
        <div className="export-filter-grid">
          <section className="export-section">
            <div className="h-row">
              <h3>Status</h3>
              <div className="export-actions">
                <button className="btn ghost small" onClick={() => setSelectedStatuses(statuses)}>All</button>
                <button className="btn ghost small" onClick={() => setSelectedStatuses([])}>None</button>
              </div>
            </div>
            {statuses.length ? statuses.map((status) => (
              <label className="export-option" key={status || "unspecified"}>
                <input
                  type="checkbox"
                  checked={selectedStatuses.includes(status)}
                  onChange={() => toggleSelection(status, selectedStatuses, setSelectedStatuses)}
                />
                {status || "Unspecified"}
              </label>
            )) : <div className="muted">No card statuses are available.</div>}
          </section>
          <section className="export-section">
            <div className="h-row">
              <h3>Board columns</h3>
              <div className="export-actions">
                <button className="btn ghost small" onClick={() => setSelectedListIds(exportableLists.map((list) => list.id))}>All</button>
                <button className="btn ghost small" onClick={() => setSelectedListIds([])}>None</button>
              </div>
            </div>
            {exportableLists.map((list) => (
              <label className="export-option" key={list.id}>
                <input
                  type="checkbox"
                  checked={selectedListIds.includes(list.id)}
                  onChange={() => toggleSelection(list.id, selectedListIds, setSelectedListIds)}
                />
                {list.name}
              </label>
            ))}
          </section>
        </div>
        {error && <div className="error" role="alert">{error}</div>}
        <div className="h-row export-footer">
          <span className="muted">{matchingCount} {matchingCount === 1 ? "card" : "cards"} will be exported</span>
          <button className="btn" onClick={download} disabled={exporting || invalidDateRange || !matchingCount || !selectedColumns.length}>
            {exporting ? "Preparing Excel file..." : "Download .xlsx"}
          </button>
        </div>
      </div>
    </div>
  );
}

function BoardImportModal({ boardId, boardName, onClose, onComplete }) {
  const [file, setFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function downloadTemplate() {
    setDownloadingTemplate(true);
    setError("");
    try {
      const template = await apiDownload(`/api/boards/${boardId}/import-template`);
      const url = URL.createObjectURL(template);
      const link = document.createElement("a");
      const safeBoardName = boardName.trim().replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "board";
      link.href = url;
      link.download = `${safeBoardName}-card-import-template.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      setError(downloadError.message || "The template could not be downloaded.");
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function upload(event) {
    event.preventDefault();
    if (!file || importing) return;
    setImporting(true);
    setError("");
    setResult(null);
    try {
      const form = new FormData();
      form.append("file", file, file.name);
      const importResult = await api(`/api/boards/${boardId}/import`, { method: "POST", body: form });
      setResult(importResult);
      if (!importResult.errors.length) {
        try {
          await onComplete();
        } catch (refreshError) {
          setError(`Cards were imported, but the board could not be refreshed: ${refreshError.message}`);
        }
      }
    } catch (uploadError) {
      setError(uploadError.message || "The Excel file could not be imported.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={() => !importing && !downloadingTemplate && onClose()}>
      <div className="modal import-modal" role="dialog" aria-modal="true" aria-labelledby="import-title" onClick={(event) => event.stopPropagation()}>
        <div className="h-row">
          <div>
            <h2 id="import-title">Bulk import cards</h2>
            <div className="muted">Create new cards or update existing cards on this board.</div>
          </div>
          <button className="btn ghost small" onClick={onClose} disabled={importing || downloadingTemplate}>Close</button>
        </div>
        <div className="import-guidance">
          <p><strong>Blank Card ID</strong> creates a card; an existing Card ID (for example, CARD-107) updates that card.</p>
          <p>Blank cells keep existing values on updates. Use <code>__CLEAR__</code> to clear dates, members, labels, description, location, or cover.</p>
          <p>Use board column names exactly as shown. Enter member names, usernames, or emails, and label names separated by semicolons. Dates can be Excel dates or <code>YYYY-MM-DD HH:MM</code>.</p>
          <p>Uploads are limited to 5 MB and 500 card rows. If any row is invalid, the entire upload is rejected and no cards are changed.</p>
        </div>
        <button className="btn ghost small" type="button" onClick={downloadTemplate} disabled={downloadingTemplate || importing}>
          {downloadingTemplate ? "Preparing template..." : "Download Excel template"}
        </button>
        <form onSubmit={upload} className="import-form">
          <label className="field">
            <span>Excel workbook (.xlsx)</span>
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={importing}
              onChange={(event) => {
                const selected = event.target.files?.[0] || null;
                setFile(selected);
                setResult(null);
                setError(selected && selected.size > 5 * 1024 * 1024 ? "Excel file must be 5 MB or smaller." : "");
              }}
            />
          </label>
          {error && <div className="error" role="alert">{error}</div>}
          {result && result.errors.length === 0 && (
            <div className="import-success" role="status">
              Import complete: {result.created} {result.created === 1 ? "card created" : "cards created"} and {result.updated} {result.updated === 1 ? "card updated" : "cards updated"}.
            </div>
          )}
          {result?.errors.length > 0 && (
            <div className="import-error-list" role="alert">
              <strong>No changes were made. Fix these rows and upload the workbook again:</strong>
              <ul>
                {result.errors.map((item) => <li key={`${item.row}-${item.message}`}>Row {item.row}: {item.message}</li>)}
              </ul>
            </div>
          )}
          <div className="h-row import-footer">
            <span className="muted">{file ? file.name : "No file selected"}</span>
            <button className="btn" type="submit" disabled={importing || !file || Boolean(error)}>
              {importing ? "Importing cards..." : "Upload and import"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ListColumn({
  list,
  readOnly,
  listIndex,
  isDragging,
  isDropTarget,
  onListDragStart,
  onListDragEnd,
  onListDragOver,
  onListDrop,
  onAdd,
  addingCard,
  cardBusy,
  canEditCards,
  onOpen,
  onToggleCompletion,
  onDropCard,
  onEdit,
  onDelete,
  onReorder,
}) {
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [name, setName] = useState(list.name);
  const [editing, setEditing] = useState(false);
  const [sortOrder, setSortOrder] = useState("due-priority");
  const [showListMenu, setShowListMenu] = useState(false);
  const listActionsRef = useRef(null);
  const over = list.wip_limit && list.cards.length >= list.wip_limit;

  useEffect(() => {
    setName(list.name);
  }, [list.name]);

  useEffect(() => {
    if (!showListMenu) return undefined;
    function closeOnOutsideClick(event) {
      if (!listActionsRef.current?.contains(event.target)) setShowListMenu(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [showListMenu]);

  const sortedCards = [...list.cards].sort((a, b) => {
    if (sortOrder === "default") return 0;
    if (sortOrder === "name") return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });

    if (sortOrder === "due-priority") {
      const aDue = parseServerDate(a.due_date)?.getTime();
      const bDue = parseServerDate(b.due_date)?.getTime();
      const aHasDue = Number.isFinite(aDue);
      const bHasDue = Number.isFinite(bDue);
      if (aHasDue !== bHasDue) return aHasDue ? -1 : 1;
      if (aHasDue && aDue !== bDue) return aDue - bDue;

      const aPriority = PRIOS.indexOf((a.priority || "").toLowerCase());
      const bPriority = PRIOS.indexOf((b.priority || "").toLowerCase());
      return (aPriority < 0 ? PRIOS.length : aPriority) - (bPriority < 0 ? PRIOS.length : bPriority);
    }

    const [field, direction] = sortOrder.split(":");
    const aDate = parseServerDate(a[field])?.getTime();
    const bDate = parseServerDate(b[field])?.getTime();
    const aValid = Number.isFinite(aDate);
    const bValid = Number.isFinite(bDate);
    if (!aValid || !bValid) return aValid === bValid ? 0 : aValid ? -1 : 1;
    return direction === "desc" ? bDate - aDate : aDate - bDate;
  });

  async function saveName(e) {
    e.preventDefault();
    if (!name.trim()) return;
    if (await onEdit(list.id, name)) setEditing(false);
  }

  return (
    <section
      className={`list${isDragging ? " is-list-dragging" : ""}${isDropTarget ? " is-list-drop-target" : ""}`}
      id={`board-list-${list.id}`}
      data-list-index={listIndex}
      onDragOver={readOnly ? undefined : (e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes(LIST_DRAG_TYPE)) onListDragOver();
      }}
      onDrop={readOnly ? undefined : (e) => {
        const draggedListId = e.dataTransfer.getData(LIST_DRAG_TYPE);
        if (draggedListId) {
          e.preventDefault();
          e.stopPropagation();
          const bounds = e.currentTarget.getBoundingClientRect();
          onListDrop(Number(draggedListId), e.clientX >= bounds.left + bounds.width / 2);
          return;
        }
        const id = e.dataTransfer.getData("cardId");
        if (id) onDropCard(Number(id));
      }}
    >
      <div className="list-head">
        {!readOnly && editing ? (
          <form onSubmit={saveName} className="list-edit-form">
            <input aria-label="List name" className="search" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <button className="btn small">Save</button>
            <button type="button" className="btn ghost small" onClick={() => { setName(list.name); setEditing(false); }}>Cancel</button>
          </form>
        ) : (
          <>
            <div className="list-title-wrap">
              {!readOnly && <span
                className="list-drag-handle"
                draggable
                role="button"
                tabIndex={0}
                aria-label={`Drag ${list.name} to reorder`}
                title="Drag to reorder"
                onDragStart={onListDragStart}
                onDragEnd={onListDragEnd}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    onReorder(listIndex + (e.key === "ArrowRight" ? 1 : -1));
                  }
                }}
              >⠿</span>}
              <h3>{list.name} <span className="muted">{list.cards.length}{list.wip_limit ? `/${list.wip_limit}` : ""}</span></h3>
            </div>
            <div className="list-actions" ref={listActionsRef}>
              <button
                type="button"
                className="btn ghost small list-menu-trigger"
                aria-label={`List actions for ${list.name}`}
                aria-expanded={showListMenu}
                aria-haspopup="true"
                onClick={() => setShowListMenu((open) => !open)}
              >
                ⋯
              </button>
              {showListMenu && (
                <div className="list-menu">
                  <strong>Sort list</strong>
                  {[
                    ["due-priority", "Due date (soonest first), then priority"],
                    ["created_at:desc", "Date created (newest first)"],
                    ["created_at:asc", "Date created (oldest first)"],
                    ["due_date:asc", "Due date (soonest first)"],
                    ["due_date:desc", "Due date (latest first)"],
                    ["updated_at:desc", "Last updated (newest first)"],
                    ["updated_at:asc", "Last updated (oldest first)"],
                    ["name", "Card name (A–Z)"],
                  ].map(([value, label]) => (
                    <button
                      type="button"
                      key={value}
                      className={sortOrder === value ? "is-selected" : ""}
                      aria-pressed={sortOrder === value}
                      onClick={() => {
                        setSortOrder(value);
                        setShowListMenu(false);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                  {!readOnly && (
                    <>
                      <div className="list-menu-divider" />
                      <button type="button" onClick={() => { setShowListMenu(false); setEditing(true); }}>Edit list</button>
                      <button type="button" className="is-danger" onClick={() => { setShowListMenu(false); onDelete(list); }}>Delete list</button>
                    </>
                  )}
                </div>
              )}
            </div>
          </>
        )}
        {over && <span className="prio high">WIP</span>}
      </div>
      <div className="list-cards">
        {sortedCards.map((c) => {
          const due = dueLabel(c.due_date);
          return (
            <article
              key={c.id}
              className="card"
              draggable={!readOnly && !cardBusy(c.id)}
              aria-busy={cardBusy(c.id) || undefined}
              onDragStart={readOnly ? undefined : (e) => e.dataTransfer.setData("cardId", String(c.id))}
              onClick={() => { if (!cardBusy(c.id)) onOpen(c); }}
            >
              <div className="labels">
                {c.labels.map((l) => <span key={l.id} className="label" style={{ background: l.color }} />)}
                {(c.modules || []).map((module) => <span key={module.id} className="module-tag">{module.name}</span>)}
              </div>
              {readOnly ? (
                <button type="button" className="card-title archived-card-title" onClick={(event) => { event.stopPropagation(); onOpen(c); }}>
                  {c.title}
                </button>
              ) : <div className="card-title">{c.title}</div>}
              <CardCompletionButtons
                card={c}
                disabled={readOnly || !canEditCards || cardBusy(c.id)}
                onToggle={(team, completed) => onToggleCompletion(c, team, completed)}
              />
              <div className="card-meta">
                <span className={`prio ${c.priority}`}>{c.priority}</span>
                <span>{c.card_uid}</span>
                <div className="avatars">
                  {c.members.map((m) => <div key={m.id} className="avatar-sm">{initials(m)}</div>)}
                </div>
              </div>
              {due && (
                <div className={`card-due-date${c.status === "done" ? " is-completed" : due.overdue ? " is-overdue" : due.today ? " is-today" : ""}`}>
                  <span aria-hidden="true">◷</span>
                  <span>{due.shortText}</span>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {!readOnly && <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim() || !dueDate || addingCard) return;
          if (await onAdd(title, dueDate)) {
            setTitle("");
            setDueDate("");
          }
        }}
        style={{ display: "grid", gap: 6, marginTop: 8 }}
      >
        <input
          className="search"
          style={{ width: "100%" }}
          placeholder="Add a card"
          value={title}
          disabled={addingCard}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
        <input
          className="search"
          type="datetime-local"
          aria-label="Due date"
          value={dueDate}
          disabled={addingCard}
          onChange={(e) => setDueDate(defaultTimeOnDateChange(dueDate, e.target.value))}
          required
        />
        <button className="btn small" disabled={addingCard || !title.trim() || !dueDate}>{addingCard ? "Adding…" : "Add"}</button>
      </form>}
    </section>
  );
}

export function CardModal({ card, board, user, error, onError, onClose, onChange, onArchive, onTransferComplete, showStatus = false }) {
  const { runAction, isPending, notify } = useActionFeedback();
  const requests = useRef(Promise.resolve());
  const actionKey = (name) => `card:${card.id}:${name}`;
  const busy = (name) => isPending(actionKey(name));
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description.replace(/<[^>]+>/g, ""));
  const [comment, setComment] = useState("");
  const [commentFiles, setCommentFiles] = useState([]);
  const [commentError, setCommentError] = useState("");
  const [mentionContext, setMentionContext] = useState(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const commentSubmitting = busy("comment");
  const [checkName, setCheckName] = useState("");
  const [itemName, setItemName] = useState("");
  const [due, setDue] = useState(toLocalInputValue(card.due_date));
  const [priority, setPriority] = useState(card.priority);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const uploadingFiles = busy("upload");
  const [deletingAttachmentId, setDeletingAttachmentId] = useState(null);
  const [attachmentDeleteError, setAttachmentDeleteError] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const updatingModules = busy("modules");
  const [showTransfer, setShowTransfer] = useState(false);
  const [showMemberOptions, setShowMemberOptions] = useState(false);
  const [showModuleOptions, setShowModuleOptions] = useState(false);
  const [transferError, setTransferError] = useState("");
  const transferring = busy("transfer");
  const updatingCompletion = busy("completion");
  const commentTextareaRef = useRef(null);
  const commentFileInputRef = useRef(null);
  const descriptionTextareaRef = useRef(null);
  const memberSelectRef = useRef(null);
  const moduleSelectRef = useRef(null);
  const imagePreviewRef = useRef(null);
  const selectedModules = card.modules || [];
  const watching = card.watchers?.includes(user?.id);
  const canAttachToComment = board.writable === true;
  const canAssignMembers = board.writable !== false;
  const showMemberWorkloads = canAssignMembers && board.members.some((member) => member.member_category);
  const memberWorkloads = useMemberWorkloads(board.id, showMemberOptions && showMemberWorkloads, card);
  const commentHasContent = Boolean(comment.trim() || commentFiles.length);
  const newestComments = useMemo(() => [...card.comments].sort((first, second) => {
    const firstTime = parseServerDate(first.created_at)?.getTime() || 0;
    const secondTime = parseServerDate(second.created_at)?.getTime() || 0;
    return secondTime - firstTime || second.id - first.id;
  }), [card.comments]);

  useLayoutEffect(() => {
    if (imagePreview && !imagePreviewRef.current.open) {
      imagePreviewRef.current.showModal();
    }
  }, [imagePreview]);

  useEffect(() => {
    if (!showMemberOptions) return undefined;
    function closeOnOutsideClick(event) {
      if (!memberSelectRef.current?.contains(event.target)) setShowMemberOptions(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [showMemberOptions]);

  useEffect(() => {
    if (!showModuleOptions) return undefined;
    function closeOnOutsideClick(event) {
      if (!moduleSelectRef.current?.contains(event.target)) setShowModuleOptions(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [showModuleOptions]);

  useLayoutEffect(() => {
    const textarea = descriptionTextareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [description]);

  useEffect(() => setTitle(card.title), [card.id, card.title]);
  useEffect(() => setDescription(card.description.replace(/<[^>]+>/g, "")), [card.id, card.description]);
  useEffect(() => setPriority(card.priority), [card.id, card.priority]);
  useEffect(() => setDue(toLocalInputValue(card.due_date)), [card.id, card.due_date]);

  function runCardAction(name, pending, success, work, onFailure) {
    return runAction({ key: actionKey(name), pending, success, onError: onFailure }, () => {
      const next = requests.current.then(work);
      requests.current = next.catch(() => {});
      return next;
    });
  }

  async function refreshCard(result) {
    try {
      await onChange(result?.id === card.id ? result : undefined);
    } catch (e) {
      notify("error", `The change was saved, but the card could not refresh. ${e.message}`, actionKey("refresh"));
    }
  }

  function mutateCard(name, pending, success, request, onFailure = onError) {
    if (onFailure === onError) onError("");
    return runCardAction(name, pending, success, async () => {
      const result = await request();
      await refreshCard(result);
      return result;
    }, onFailure);
  }

  async function save(updates) {
    const field = Object.keys(updates)[0];
    onError("");
    const updated = await mutateCard(field, "Saving card…", "Card updated successfully.", () => api(`/api/cards/${card.id}`, {
      method: "PUT",
      body: JSON.stringify(updates),
    }));
    if (!updated && field === "priority") setPriority(card.priority);
  }

  async function archiveCard() {
    if (busy("archive")) return;
    if (!window.confirm(`Archive "${card.title}"? A board admin can restore it later.`)) return;
    await runCardAction("archive", "Archiving card…", "Card archived successfully.", onArchive, onError);
  }

  async function toggleLabel(lid) {
    const has = card.labels.some((l) => l.id === lid);
    await mutateCard(`label:${lid}`, "Updating label…", has ? "Label removed." : "Label added.", () => (
      api(`/api/cards/${card.id}/labels/${lid}`, { method: has ? "DELETE" : "POST" })
    ));
  }

  async function toggleModule(moduleId) {
    if (updatingModules) return;
    const assigned = card.modules || [];
    const moduleIds = assigned.some((module) => module.id === moduleId)
      ? assigned.filter((module) => module.id !== moduleId).map((module) => module.id)
      : [...assigned.map((module) => module.id), moduleId];
    await mutateCard("modules", "Updating modules…", "Card modules updated.", () => api(`/api/cards/${card.id}/modules`, {
      method: "PUT",
      body: JSON.stringify({ module_ids: moduleIds }),
    }));
  }

  async function toggleMember(uid) {
    const has = card.members.some((m) => m.id === uid);
    await mutateCard(`member:${uid}`, "Updating assignees…", has ? "Assignee removed." : "Assignee added.", () => (
      api(`/api/cards/${card.id}/members/${uid}`, { method: has ? "DELETE" : "POST" })
    ));
  }

  async function sendComment(e) {
    e.preventDefault();
    if (!commentHasContent || commentSubmitting) return;
    setCommentError("");
    const result = await mutateCard("comment", "Posting comment…", "Comment posted.", () => {
      let path = `/api/cards/${card.id}/comments`;
      let body = JSON.stringify({ body: comment });
      if (commentFiles.length) {
        path += "/with-attachments";
        body = new FormData();
        body.append("body", comment.trim() ? comment : "");
        for (const file of commentFiles) body.append("files", file, file.name);
      }
      return api(path, { method: "POST", body });
    }, setCommentError);
    if (result) {
      setComment("");
      setCommentFiles([]);
      setMentionContext(null);
      setCommentError(result.email_warnings?.join(" ") || "");
    }
  }

  function addCommentFiles(files) {
    if (!files.length || commentSubmitting) return;
    setCommentFiles((current) => [...current, ...files]);
    setCommentError("");
  }

  function handleCommentPaste(e) {
    const images = getPastedImages(e.clipboardData);
    if (!images.length) return;
    e.preventDefault();
    e.stopPropagation();
    if (!canAttachToComment) {
      setCommentError("Comment attachments are unavailable on this server.");
      return;
    }
    addCommentFiles(images);
  }

  function updateMentionContext(value, caretPosition) {
    const textBeforeCaret = value.slice(0, caretPosition);
    const match = textBeforeCaret.match(/(^|[^\w@])@([A-Za-z0-9_.-]*)$/);
    if (!match) {
      setMentionContext(null);
      setMentionIndex(0);
      return;
    }
    const start = textBeforeCaret.length - match[0].length + match[1].length;
    setMentionContext({ start, end: caretPosition, query: match[2] });
    setMentionIndex(0);
  }

  const mentionSuggestions = mentionContext
    ? sortAlphabetically(
      (board.mentionable_users || []).filter((member) => (
        member.username.toLowerCase().startsWith(mentionContext.query.toLowerCase())
      )),
      (member) => member.username,
    ).slice(0, 6)
    : [];

  function selectMention(member) {
    if (!mentionContext) return;
    const before = comment.slice(0, mentionContext.start);
    const insertion = `@${member.username} `;
    const updatedComment = before + insertion + comment.slice(mentionContext.end);
    const nextCaret = before.length + insertion.length;
    setComment(updatedComment);
    setMentionContext(null);
    requestAnimationFrame(() => {
      commentTextareaRef.current?.focus();
      commentTextareaRef.current?.setSelectionRange(nextCaret, nextCaret);
    });
  }

  async function addChecklist(e) {
    e.preventDefault();
    if (!checkName.trim()) return;
    if (await mutateCard("checklist", "Adding checklist…", "Checklist added.", () => (
      api(`/api/cards/${card.id}/checklists`, { method: "POST", body: JSON.stringify({ name: checkName }) })
    ))) setCheckName("");
  }

  async function addItem(checklistId) {
    if (!itemName.trim()) return;
    if (await mutateCard("add-item", "Adding checklist item…", "Checklist item added.", () => (
      api(`/api/checklists/${checklistId}/items`, { method: "POST", body: JSON.stringify({ name: itemName }) })
    ))) setItemName("");
  }

  async function toggleItem(item) {
    await mutateCard(`item:${item.id}`, "Updating checklist item…", "Checklist item updated.", () => (
      api(`/api/checklist-items/${item.id}`, { method: "PUT", body: JSON.stringify({ completed: !item.completed }) })
    ));
  }

  async function uploadFiles(files) {
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length || uploadingFiles) return;
    onError("");
    await runCardAction("upload", "Uploading attachments…", "Attachments added.", async () => {
      const failures = [];
      let updated;
      let uploaded = 0;
      for (const file of selectedFiles) {
        const fd = new FormData();
        fd.append("file", file, file.name);
        try {
          updated = await api(`/api/cards/${card.id}/attachments`, { method: "POST", body: fd });
          uploaded += 1;
        } catch (e) {
          failures.push(`${file.name || "File"}: ${e.message}`);
        }
      }
      if (updated) await refreshCard(updated);
      if (failures.length) throw new Error(`${uploaded ? `${uploaded} of ${selectedFiles.length} files uploaded. ` : ""}${failures.join(" ")}`);
    }, onError);
  }

  async function deleteAttachment(attachment, commentId = null) {
    if (deletingAttachmentId !== null) return;
    const location = commentId === null ? "this card" : "this comment";
    if (!window.confirm(`Delete "${attachment.file_name}" from ${location}?`)) return;
    setDeletingAttachmentId(attachment.id);
    setAttachmentDeleteError(null);
    try {
      await mutateCard("delete-attachment", "Deleting attachment…", "Attachment deleted.", async () => {
        try {
          return await api(`/api/attachments/${attachment.id}`, { method: "DELETE" });
        } catch (error) {
          await onChange().catch(() => {});
          throw error;
        }
      }, (message) => setAttachmentDeleteError({ commentId, message }));
    } finally {
      setDeletingAttachmentId(null);
    }
  }

  function handlePaste(e) {
    const pastedImages = getPastedImages(e.clipboardData);
    if (!pastedImages.length) return;
    e.preventDefault();
    void uploadFiles(pastedImages);
  }

  function handleDrop(e) {
    e.preventDefault();
    setDraggingFiles(false);
    void uploadFiles(e.dataTransfer.files);
  }

  async function watch() {
    await mutateCard("watch", "Updating card notifications…", watching ? "Card unwatched." : "Card watched.", () => (
      api(`/api/cards/${card.id}/watch`, { method: watching ? "DELETE" : "POST" })
    ));
  }

  async function moveTo(listId) {
    await mutateCard("move", "Moving card…", "Card moved successfully.", () => (
      api(`/api/cards/${card.id}/move`, { method: "POST", body: JSON.stringify({ list_id: Number(listId) }) })
    ));
  }

  async function toggleCompletion({ field, label }, completed) {
    await mutateCard(
      "completion",
      `Updating ${label} completion…`,
      completed ? `${label} marked complete.` : `${label} reopened.`,
      () => saveTeamCompletion(card.id, field, completed),
    );
  }

  async function transfer(payload) {
    setTransferError("");
    const copying = payload.mode === "copy";
    await runCardAction("transfer", copying ? "Copying card…" : "Moving card…", copying ? "Card copied successfully." : "Card moved successfully.", async () => {
      const result = await api(`/api/cards/${card.id}/transfer`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      try {
        await onTransferComplete(result);
      } catch (error) {
        notify("error", `The card was transferred, but the board could not refresh. ${error.message}`, actionKey("refresh"));
      }
    }, setTransferError);
  }

  const dueInfo = dueLabel(card.due_date);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`modal${draggingFiles ? " is-file-dragging" : ""}`}
        onClick={(e) => e.stopPropagation()}
        onPaste={handlePaste}
        onDragOver={(e) => {
          if (Array.from(e.dataTransfer.types).includes("Files")) {
            e.preventDefault();
            setDraggingFiles(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setDraggingFiles(false);
        }}
        onDrop={handleDrop}
      >
        {error && <div className="error">{error}</div>}
        <div className="h-row modal-card-header">
          <div className="modal-card-heading">
            <div className="muted modal-card-id">{card.card_uid}</div>
            {showStatus && <span className="badge member-card-status">Status: {card.status || "Open"}</span>}
            <textarea
              className="modal-card-title-input"
              value={title}
              rows={2}
              aria-label="Card title"
              disabled={busy("title")}
              onChange={(e) => setTitle(e.target.value.replace(/[\r\n]+/g, " "))}
              onBlur={() => {
                if (title !== card.title) void save({ title });
              }}
            />
            <CardCompletionButtons
              card={card}
              disabled={board.writable === false || updatingCompletion || card.archived}
              onToggle={toggleCompletion}
            />
          </div>
          <button className="btn ghost small" onClick={onClose}>Close</button>
        </div>
        <div className="split">
          <div>
            <div className="labels" style={{ marginBottom: 10 }}>
              {card.labels.map((l) => <span key={l.id} className="label chip" style={{ background: l.color }}>{l.name}</span>)}
              {(card.modules || []).map((module) => <span key={module.id} className="module-tag">{module.name}</span>)}
              {dueInfo && (
                <span className={`badge${card.status === "done" ? " is-completed" : dueInfo.overdue ? " is-overdue" : dueInfo.today ? " is-today" : ""}`}>
                  {card.status === "done" ? dueInfo.text : dueInfo.overdue ? "Overdue" : dueInfo.today ? "Due today" : dueInfo.text}
                </span>
              )}
              <span className={`prio ${card.priority}`}>{card.priority}</span>
            </div>
            <div className="field">
              <label>Description</label>
              <textarea
                ref={descriptionTextareaRef}
                className="card-description-input"
                value={description}
                disabled={busy("description")}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => {
                  if (description !== card.description.replace(/<[^>]+>/g, "")) {
                    void save({ description: `<p>${description}</p>` });
                  }
                }}
              />
            </div>
            <section className="attachment-section">
              <h3>Attachments</h3>
              {attachmentDeleteError?.commentId === null && (
                <div className="error" role="alert">{attachmentDeleteError.message}</div>
              )}
              {card.attachments.length > 0 && (
                <div className="attachment-grid">
                  {card.attachments.map((attachment) => (
                    <CardAttachment
                      key={attachment.id}
                      attachment={attachment}
                      onPreview={setImagePreview}
                      onDelete={board.writable ? deleteAttachment : undefined}
                      deletingId={deletingAttachmentId}
                    />
                  ))}
                </div>
              )}
              <label className={`attachment-dropzone${draggingFiles ? " is-dragging" : ""}`}>
                <input
                  type="file"
                  multiple
                  hidden
                  disabled={uploadingFiles}
                  onChange={(e) => {
                    void uploadFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <strong>{uploadingFiles ? "Uploading attachments..." : "Add attachments"}</strong>
                <span>Drop files here or paste a copied image while this card is open</span>
                <span className="muted">Images and files up to 10 MB</span>
              </label>
            </section>
            {card.checklists.map((cl) => (
              <div className="checklist" key={cl.id}>
                <strong>{cl.name}</strong>
                {cl.items.map((it) => (
                  <label key={it.id} className={`check-item ${it.completed ? "done" : ""}`}>
                    <input type="checkbox" checked={it.completed} disabled={busy(`item:${it.id}`)} onChange={() => toggleItem(it)} />
                    {it.name}
                  </label>
                ))}
                <form onSubmit={(e) => { e.preventDefault(); addItem(cl.id); }} style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <input className="search" value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Add item" disabled={busy("add-item")} />
                  <button className="btn small" disabled={busy("add-item")}>Add</button>
                </form>
              </div>
            ))}
            <form onSubmit={addChecklist} style={{ display: "flex", gap: 6, marginBottom: 14 }}>
              <input className="search" value={checkName} onChange={(e) => setCheckName(e.target.value)} placeholder="Checklist name" disabled={busy("checklist")} />
              <button className="btn small" disabled={busy("checklist")}>Add checklist</button>
            </form>
            <div className="activity-panel">
              <h3>Activity</h3>
              {card.activities.slice(0, 12).map((a) => (
                <div key={a.id} className="activity">
                  <span>{formatActivityMessage(a, board.members)}</span>
                  {a.created_at && <span className="activity-time">{formatISTDateTime(a.created_at)}</span>}
                </div>
              ))}
            </div>
          </div>
          <aside className="side-actions">
            <label className="muted">Priority</label>
            <select
              className="search"
              value={priority}
              disabled={busy("priority")}
              onChange={(e) => {
                const nextPriority = e.target.value;
                setPriority(nextPriority);
                if (nextPriority !== card.priority) void save({ priority: nextPriority });
              }}
            >
              {sortAlphabetically(PRIOS).map((p) => <option key={p}>{p}</option>)}
            </select>
            <label className="muted">Due date</label>
            <input
              className="search"
              type="datetime-local"
              value={due}
              disabled={!board.can_manage_archived_cards || busy("due_date")}
              title={board.can_manage_archived_cards ? "Change due date" : "Only admins can change the due date"}
              onChange={(e) => setDue(defaultTimeOnDateChange(due, e.target.value))}
              onBlur={() => {
                if (due !== toLocalInputValue(card.due_date)) {
                  void save({ due_date: due ? new Date(due).toISOString() : null });
                }
              }}
            />
            <label className="muted">Move to</label>
            <select className="search" aria-label="Move to" value={card.list_id} disabled={busy("move")} onChange={(e) => moveTo(e.target.value)}>
              {sortAlphabetically(board.lists.filter((l) => !l.archived), (list) => list.name)
                .map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <button className="btn ghost small" onClick={() => { setTransferError(""); setShowTransfer(true); }}>Copy or move to another board</button>
            <label className="muted">Members</label>
            <div className="member-select" ref={memberSelectRef}>
              <button
                type="button"
                className="search member-select-trigger"
                aria-label="Select card members"
                aria-expanded={showMemberOptions}
                aria-haspopup="listbox"
                onClick={() => setShowMemberOptions((open) => !open)}
              >
                {card.members.length
                  ? `${card.members.length} member${card.members.length === 1 ? "" : "s"} selected`
                  : "Select members"}
                <span aria-hidden="true">{showMemberOptions ? "▴" : "▾"}</span>
              </button>
              {showMemberOptions && (
                <div className="member-select-options" role="listbox" aria-label="Card members" aria-multiselectable="true">
                  {showMemberWorkloads && !memberWorkloads?.counts && (
                    <div className="member-select-empty" role="status">
                      {memberWorkloads?.error ? "Pending card counts unavailable." : "Loading pending card counts…"}
                    </div>
                  )}
                  {MEMBER_ROLE_GROUPS.map((group) => {
                    const groupedMembers = sortAlphabetically(
                      board.members.filter((member) => (
                        String(member.member_category || "").toLowerCase() === group.value
                      )),
                      (member) => member.first_name || member.username,
                    );
                    if (!groupedMembers.length) return null;
                    return (
                      <div className="member-role-group" key={group.value || "unassigned"}>
                        <div className="member-role-heading">
                          {group.label}
                          <span>{groupedMembers.length}</span>
                        </div>
                        {groupedMembers.map((member) => {
                          const selected = card.members.some((item) => item.id === member.id);
                          return (
                            <label className="member-select-option" key={member.id}>
                              <input
                                type="checkbox"
                                checked={selected}
                                disabled={!canAssignMembers || busy(`member:${member.id}`)}
                                onChange={() => toggleMember(member.id)}
                              />
                              <span>{member.first_name || member.username}</span>
                              {showMemberWorkloads && <MemberWorkloadCount count={memberWorkloads?.counts?.[member.id]} />}
                            </label>
                          );
                        })}
                      </div>
                    );
                  })}
                  {!board.members.length && <div className="member-select-empty">No board members available.</div>}
                </div>
              )}
            </div>
            <label className="muted">Labels</label>
            {sortAlphabetically(board.labels, (label) => label.name).map((l) => (
              <button key={l.id} className="btn ghost small" style={{ borderColor: l.color }} disabled={busy(`label:${l.id}`)} onClick={() => toggleLabel(l.id)}>
                {card.labels.some((x) => x.id === l.id) ? "Remove" : "Add"} {l.name}
              </button>
            ))}
            <label className="muted">Modules</label>
            <div className="member-select" ref={moduleSelectRef}>
              <button
                type="button"
                className="search member-select-trigger"
                aria-label="Select card modules"
                aria-expanded={showModuleOptions}
                aria-haspopup="listbox"
                onClick={() => setShowModuleOptions((open) => !open)}
              >
                {selectedModules.length
                  ? `${selectedModules.length} module${selectedModules.length === 1 ? "" : "s"} selected`
                  : "Select modules"}
                <span aria-hidden="true">{showModuleOptions ? "▴" : "▾"}</span>
              </button>
              {showModuleOptions && (
                <div className="member-select-options" role="listbox" aria-label="Card modules" aria-multiselectable="true">
                  {sortAlphabetically(board.modules || [], (module) => module.name).map((module) => (
                    <label className="member-select-option" key={module.id}>
                      <input
                        type="checkbox"
                        checked={selectedModules.some((assigned) => assigned.id === module.id)}
                        disabled={updatingModules}
                        onChange={() => void toggleModule(module.id)}
                      />
                      <span>{module.name}</span>
                    </label>
                  ))}
                  {!(board.modules || []).length && (
                    <div className="member-select-empty">No modules available in this workspace.</div>
                  )}
                </div>
              )}
            </div>
            <button className="btn ghost small" disabled={busy("watch")} onClick={watch}>{watching ? "Unwatch" : "Watch"}</button>
            <button className="btn danger small" disabled={busy("archive")} onClick={archiveCard}>{busy("archive") ? "Archiving…" : "Archive card"}</button>
            <section className="comment-panel" aria-label="Comments">
              <h3>Comments</h3>
              {board.writable !== false ? <form onSubmit={sendComment} onPaste={handleCommentPaste} className="field comment-composer">
                <div className="mention-input-wrap">
                  <textarea
                    ref={commentTextareaRef}
                    value={comment}
                    onChange={(event) => {
                      setComment(event.target.value);
                      updateMentionContext(event.target.value, event.target.selectionStart);
                    }}
                    onClick={(event) => updateMentionContext(event.target.value, event.target.selectionStart)}
                    onBlur={() => setMentionContext(null)}
                    onKeyUp={(event) => {
                      if (!["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(event.key)) {
                        updateMentionContext(event.currentTarget.value, event.currentTarget.selectionStart);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (!mentionContext) return;
                      if (event.key === "ArrowDown" && mentionSuggestions.length) {
                        event.preventDefault();
                        setMentionIndex((index) => (index + 1) % mentionSuggestions.length);
                      } else if (event.key === "ArrowUp" && mentionSuggestions.length) {
                        event.preventDefault();
                        setMentionIndex((index) => (index - 1 + mentionSuggestions.length) % mentionSuggestions.length);
                      } else if (event.key === "Enter" && mentionSuggestions.length) {
                        event.preventDefault();
                        selectMention(mentionSuggestions[mentionIndex]);
                      } else if (event.key === "Escape") {
                        setMentionContext(null);
                      }
                    }}
                    placeholder="Write a comment, use @username to mention"
                    aria-label="Write a comment"
                    aria-autocomplete="list"
                    aria-expanded={Boolean(mentionContext)}
                    disabled={commentSubmitting}
                  />
                  {mentionContext && (
                    <div className="mention-suggestions" role="listbox" aria-label="Member suggestions">
                      {mentionSuggestions.length ? mentionSuggestions.map((member, index) => (
                        <button
                          type="button"
                          key={member.id}
                          role="option"
                          aria-selected={index === mentionIndex}
                          className={index === mentionIndex ? "is-active" : ""}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => selectMention(member)}
                        >
                          <strong>@{member.username}</strong>
                          {(member.first_name || member.last_name) && (
                            <span>{[member.first_name, member.last_name].filter(Boolean).join(" ")}</span>
                          )}
                        </button>
                      )) : <div className="mention-suggestions-empty">No matching members</div>}
                    </div>
                  )}
                </div>
                {commentFiles.length > 0 && (
                  <ul className="comment-file-list" aria-label="Files to attach">
                    {commentFiles.map((file, index) => (
                      <li key={`${file.name}-${index}`}>
                        <span>{file.name}</span>
                        <button
                          type="button"
                          className="btn ghost small"
                          aria-label={`Remove ${file.name}`}
                          disabled={commentSubmitting}
                          onClick={() => {
                            setCommentFiles((current) => current.filter((_, fileIndex) => fileIndex !== index));
                            setCommentError("");
                          }}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {commentError && <div className="error" role="alert">{commentError}</div>}
                <div className="comment-form-actions">
                  {canAttachToComment && (
                    <>
                      <input
                        ref={commentFileInputRef}
                        type="file"
                        multiple
                        hidden
                        onChange={(event) => {
                          addCommentFiles(Array.from(event.target.files));
                          event.target.value = "";
                        }}
                      />
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => commentFileInputRef.current.click()}
                        disabled={commentSubmitting}
                      >
                        Attach files
                      </button>
                    </>
                  )}
                  <button className="btn small" disabled={commentSubmitting || !commentHasContent}>
                    {commentSubmitting ? "Sending..." : "Comment"}
                  </button>
                </div>
              </form> : <p className="comment-empty muted">You have view-only access to comments.</p>}
              {newestComments.length ? (
                <ol className="comment-list" role="list">
                  {newestComments.map((cm) => (
                    <li key={cm.id} className="comment">
                      <div className="comment-meta">
                        <strong>{cm.author.first_name || cm.author.username}</strong>
                        {cm.created_at && <span className="comment-time">{formatISTDateTime(cm.created_at)}</span>}
                      </div>
                      {cm.body && <div className="comment-body">{cm.is_system ? formatSystemCommentBody(cm.body) : cm.body}</div>}
                      {attachmentDeleteError?.commentId === cm.id && (
                        <div className="error" role="alert">{attachmentDeleteError.message}</div>
                      )}
                      {cm.attachments?.length > 0 && (
                        <div className="attachment-grid">
                          {cm.attachments.map((attachment) => (
                            <CardAttachment
                              key={attachment.id}
                              attachment={attachment}
                              onPreview={setImagePreview}
                              onDelete={board.writable ? (item) => deleteAttachment(item, cm.id) : undefined}
                              deletingId={deletingAttachmentId}
                            />
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              ) : <p className="comment-empty muted">No comments yet.</p>}
            </section>
          </aside>
        </div>
      </div>
      <dialog
        className="attachment-preview-dialog"
        ref={imagePreviewRef}
        aria-label={imagePreview?.name}
        onClose={() => setImagePreview(null)}
        onClick={(event) => {
          event.stopPropagation();
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        {imagePreview && (
          <div className="attachment-preview-content">
            <div className="attachment-preview-header">
              <span>{imagePreview.name}</span>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => imagePreviewRef.current.close()}
              >
                Close preview
              </button>
            </div>
            <img src={imagePreview.url} alt={imagePreview.name} />
          </div>
        )}
      </dialog>
      {showTransfer && (
        <CardTransferModal
          card={card}
          currentBoardId={board.id}
          error={transferError}
          busy={transferring}
          onClose={() => setShowTransfer(false)}
          onSubmit={transfer}
        />
      )}
    </div>
  );
}

function BoardMembersModal({ board, onClose, onChanged }) {
  const [users, setUsers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedRole, setSelectedRole] = useState("member");
  const [error, setError] = useState("");
  const [savingUserId, setSavingUserId] = useState(null);
  const memberIds = new Set(board.members.map((member) => member.id));
  const availableUsers = sortAlphabetically(
    users.filter((user) => user.id !== board.owner_id && !memberIds.has(user.id)),
    (user) => `${user.first_name || user.username} (${user.email})`,
  );

  useEffect(() => {
    api("/api/users")
      .then(setUsers)
      .catch((loadError) => setError(loadError.message));
  }, []);

  async function saveMembership(userId, role) {
    setSavingUserId(userId);
    setError("");
    try {
      await api(`/api/boards/${board.id}/members/${userId}`, {
        method: "PUT",
        body: JSON.stringify({ role }),
      });
      await onChanged();
      return true;
    } catch (saveError) {
      setError(saveError.message);
      return false;
    } finally {
      setSavingUserId(null);
    }
  }

  async function addMember(event) {
    event.preventDefault();
    if (!selectedUserId) return;
    if (await saveMembership(Number(selectedUserId), selectedRole)) {
      setSelectedUserId("");
    }
  }

  async function removeMember(member) {
    setSavingUserId(member.id);
    setError("");
    try {
      await api(`/api/boards/${board.id}/members/${member.id}`, { method: "DELETE" });
      await onChanged();
    } catch (removeError) {
      setError(removeError.message);
    } finally {
      setSavingUserId(null);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal board-members-modal" role="dialog" aria-modal="true" aria-labelledby="board-members-title" onClick={(event) => event.stopPropagation()}>
        <div className="h-row">
          <div>
            <h2 id="board-members-title">Manage board members</h2>
            <div className="muted">Users outside the workspace get access to this board only.</div>
          </div>
          <button className="btn ghost small" onClick={onClose}>Close</button>
        </div>
        {error && <div className="error" role="alert">{error}</div>}
        <form className="board-member-add" onSubmit={addMember}>
          <select
            className="search"
            aria-label="Select a member to add"
            value={selectedUserId}
            onChange={(event) => setSelectedUserId(event.target.value)}
          >
            <option value="">Select a user</option>
            {availableUsers.map((user) => (
              <option key={user.id} value={user.id}>
                {user.first_name || user.username} ({user.email})
              </option>
            ))}
          </select>
          <select
            className="search"
            aria-label="Board role"
            value={selectedRole}
            onChange={(event) => setSelectedRole(event.target.value)}
          >
            {BOARD_MEMBER_ROLES.filter((role) => role.value !== "board_admin")
              .map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
          </select>
          <button className="btn small" disabled={!selectedUserId || savingUserId !== null}>Add member</button>
        </form>
        <div className="board-member-list">
          {board.members.map((member) => (
            <div className="board-member-row" key={member.id}>
              <div>
                <strong>{member.first_name || member.username}</strong>
                <div className="muted">{member.email}</div>
              </div>
              {member.id === board.owner_id ? (
                <span className="badge">Board owner</span>
              ) : (
                <div className="board-member-actions">
                  <select
                    className="search"
                    aria-label={`Role for ${member.username}`}
                    value={member.role}
                    disabled={savingUserId !== null}
                    onChange={(event) => saveMembership(member.id, event.target.value)}
                  >
                    {BOARD_MEMBER_ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
                  </select>
                  <button
                    className="btn ghost small"
                    disabled={savingUserId !== null}
                    onClick={() => removeMember(member)}
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          ))}
          {!board.members.length && <div className="muted">No board members have been added.</div>}
        </div>
      </div>
    </div>
  );
}

function ArchivedCardsModal({ boardId, onClose, onRestored }) {
  const { runAction, notify } = useActionFeedback();
  const [cards, setCards] = useState(null);
  const [error, setError] = useState("");
  const [restoringId, setRestoringId] = useState(null);

  async function loadArchivedCards() {
    setError("");
    try {
      setCards(await api(`/api/boards/${boardId}/archived-cards`));
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  useEffect(() => {
    loadArchivedCards();
  }, [boardId]);

  async function restoreCard(card) {
    setRestoringId(card.id);
    setError("");
    try {
      const restored = await runAction({
        key: `restore-card:${card.id}`, pending: "Restoring card…", success: "Card restored.", onError: setError,
      }, () => api(`/api/cards/${card.id}/restore`, { method: "POST" }));
      if (restored) {
        setCards((current) => current.filter((item) => item.id !== card.id));
        try {
          await onRestored();
        } catch (error) {
          notify("error", `The card was restored, but the board could not refresh. ${error.message}`);
        }
      }
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal archived-cards-modal" role="dialog" aria-modal="true" aria-labelledby="archived-cards-title" onClick={(event) => event.stopPropagation()}>
        <div className="h-row">
          <div>
            <h2 id="archived-cards-title">Archived cards</h2>
            <div className="muted">Only board admins can view or restore archived cards.</div>
          </div>
          <button className="btn ghost small" onClick={onClose}>Close</button>
        </div>
        {error && <div className="error" role="alert">{error}</div>}
        {cards === null ? (
          error
            ? <button className="btn ghost small" onClick={loadArchivedCards}>Try again</button>
            : <div className="action-loading muted" role="status"><span className="action-spinner" aria-hidden="true" />Loading archived cards…</div>
        ) : cards.length ? (
          <div className="archived-card-list">
            {cards.map((card) => (
              <div className="archived-card-row" key={card.id}>
                <div>
                  <strong>{card.title}</strong>
                  <div className="muted">{card.card_uid} · {card.list_name}</div>
                </div>
                <button
                  className="btn small"
                  disabled={restoringId !== null}
                  onClick={() => restoreCard(card)}
                >
                  {restoringId === card.id ? "Restoring..." : "Restore"}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="muted archived-cards-empty">No archived cards on this board.</div>
        )}
      </div>
    </div>
  );
}

function CardTransferModal({ card, currentBoardId, error, busy, onClose, onSubmit }) {
  const [mode, setMode] = useState("copy");
  const [boards, setBoards] = useState([]);
  const [boardsLoading, setBoardsLoading] = useState(true);
  const [boardsError, setBoardsError] = useState("");
  const [targetBoardId, setTargetBoardId] = useState("");
  const [targetListId, setTargetListId] = useState("");
  const [position, setPosition] = useState("1");
  const [title, setTitle] = useState(`${card.title} (copy)`);
  const [keepLabels, setKeepLabels] = useState(true);
  const [keepMembers, setKeepMembers] = useState(true);
  const [keepModules, setKeepModules] = useState(true);

  async function loadBoards() {
    setBoardsLoading(true);
    setBoardsError("");
    try {
      const items = await api("/api/accessible-boards");
      const writableBoards = items.filter((item) => item.writable && String(item.id) !== String(currentBoardId));
      setBoards(writableBoards);
      setTargetBoardId(String(writableBoards[0]?.id || ""));
      setTargetListId(String(writableBoards[0]?.lists[0]?.id || ""));
    } catch (error) {
      setBoardsError(error.message);
    } finally {
      setBoardsLoading(false);
    }
  }

  useEffect(() => {
    void loadBoards();
  }, [currentBoardId]);

  const targetBoard = boards.find((item) => String(item.id) === targetBoardId);

  function selectBoard(value) {
    const nextBoard = boards.find((item) => String(item.id) === value);
    setTargetBoardId(value);
    setTargetListId(String(nextBoard?.lists[0]?.id || ""));
  }

  function submit(e) {
    e.preventDefault();
    if (!targetBoardId || !targetListId) return;
    void onSubmit({
      mode,
      target_board_id: Number(targetBoardId),
      target_list_id: Number(targetListId),
      position: Math.max(1, Number(position) || 1),
      title: mode === "copy" ? title : null,
      keep_labels: keepLabels,
      keep_members: keepMembers,
      keep_modules: keepModules,
    });
  }

  return (
    <div className="modal-backdrop transfer-backdrop" onClick={() => !busy && onClose()}>
      <form className="modal transfer-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="h-row">
          <div>
            <h2>Copy or move card</h2>
            <div className="muted">{card.card_uid} · {card.title}</div>
          </div>
          <button type="button" className="btn ghost small" onClick={onClose} disabled={busy}>Close</button>
        </div>
        {(boardsError || error) && <div className="error" role="alert">{boardsError || error}</div>}
        {boardsLoading ? (
          <div className="action-loading muted" role="status"><span className="action-spinner" aria-hidden="true" />Loading destination boards…</div>
        ) : boardsError ? (
          <button type="button" className="btn ghost small" onClick={loadBoards}>Try again</button>
        ) : boards.length === 0 ? (
          <p className="muted transfer-empty">No other writable boards are available to you.</p>
        ) : (
          <>
            <div className="field">
              <label>Action</label>
              <select className="search" value={mode} onChange={(e) => setMode(e.target.value)}>
                {sortAlphabetically([
                  { value: "copy", label: "Copy card" },
                  { value: "move", label: "Move card" },
                ], (option) => option.label).map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Destination board</label>
              <select className="search" value={targetBoardId} onChange={(e) => selectBoard(e.target.value)}>
                {sortAlphabetically(boards, (item) => item.name).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </div>
            <div className="transfer-fields">
              <div className="field">
                <label>Destination column</label>
                <select className="search" value={targetListId} onChange={(e) => setTargetListId(e.target.value)}>
                  {sortAlphabetically(targetBoard?.lists || [], (item) => item.name)
                    .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Position</label>
                <input className="search" type="number" min="1" step="1" value={position} onChange={(e) => setPosition(e.target.value)} />
              </div>
            </div>
            {mode === "copy" && (
              <div className="field">
                <label>Copied card title</label>
                <input className="search" value={title} onChange={(e) => setTitle(e.target.value)} required />
              </div>
            )}
            <label className="transfer-check">
              <input type="checkbox" checked={keepLabels} onChange={(e) => setKeepLabels(e.target.checked)} />
              Keep matching labels
            </label>
            <label className="transfer-check">
              <input type="checkbox" checked={keepModules} onChange={(e) => setKeepModules(e.target.checked)} />
              Keep matching modules
            </label>
            <label className="transfer-check">
              <input type="checkbox" checked={keepMembers} onChange={(e) => setKeepMembers(e.target.checked)} />
              Keep members who can access the destination board
            </label>
            <div className="transfer-footer">
              <span className="muted">Comments and activity history are not copied.</span>
              <button className="btn" disabled={busy || !targetBoardId || !targetListId || (mode === "copy" && !title.trim())}>
                {busy ? "Working..." : mode === "copy" ? "Copy card" : "Move card"}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
