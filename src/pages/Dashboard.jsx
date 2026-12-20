import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Link } from "react-router-dom";
import { api } from "../api";
import { sortAlphabetically } from "../sorting.js";
import { istToday, parseServerDate } from "../dates";
import Topbar from "../components/Topbar.jsx";
import ArchivedBoards from "../components/ArchivedBoards.jsx";
import MemberDashboard from "./MemberDashboard.jsx";
import { useActionFeedback } from "../components/ActionFeedback.jsx";
import { CardModal } from "./BoardPage.jsx";

const DEFAULT_BOARD_BACKGROUND = "#0d7377";

function toColorPickerValue(background) {
  const hex = background.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (!hex) return DEFAULT_BOARD_BACKGROUND;
  return `#${hex.length === 3 ? hex.replace(/./g, (digit) => digit + digit) : hex}`.toLowerCase();
}

export default function Dashboard({ user }) {
  const { runAction, isPending, notify } = useActionFeedback();
  const nav = useNavigate();
  const { state } = useLocation();
  const [workspaces, setWorkspaces] = useState([]);
  const [users, setUsers] = useState([]);
  const [showWs, setShowWs] = useState(false);
  const [showBoard, setShowBoard] = useState(null);
  const [editingBoard, setEditingBoard] = useState(null);
  const [searchWorkspace, setSearchWorkspace] = useState(null);
  const [cardSearchQuery, setCardSearchQuery] = useState("");
  const [cardSearchMemberId, setCardSearchMemberId] = useState("");
  const [cardSearchResults, setCardSearchResults] = useState(null);
  const [cardSearchTotal, setCardSearchTotal] = useState(0);
  const [cardSearchLoading, setCardSearchLoading] = useState(false);
  const [cardSearchError, setCardSearchError] = useState("");
  const [form, setForm] = useState({ name: "", code: "", description: "" });
  const [boardForm, setBoardForm] = useState({ name: "", description: "", background: DEFAULT_BOARD_BACKGROUND });
  const [error, setError] = useState("");
  const [workspacesLoaded, setWorkspacesLoaded] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [dueTodayOpen, setDueTodayOpen] = useState(false);
  const [dueTodayCards, setDueTodayCards] = useState([]);
  const [dueTodayLoading, setDueTodayLoading] = useState(false);
  const [dueTodayError, setDueTodayError] = useState("");
  const [openingCardId, setOpeningCardId] = useState(null);
  const [selectedCard, setSelectedCard] = useState(null);
  const [cardDetailError, setCardDetailError] = useState("");
  const [moduleWorkspace, setModuleWorkspace] = useState(null);
  const [workspaceModules, setWorkspaceModules] = useState([]);
  const [moduleName, setModuleName] = useState("");
  const [editingModuleId, setEditingModuleId] = useState(null);
  const [editingModuleName, setEditingModuleName] = useState("");
  const [moduleLoading, setModuleLoading] = useState(false);
  const [moduleSaving, setModuleSaving] = useState(false);
  const [moduleError, setModuleError] = useState("");

  function displayDueDate(value) {
    const date = parseServerDate(value);
    if (!date || Number.isNaN(date.getTime())) return "No due date";
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  }

  async function load() {
    const ws = await api("/api/workspaces");
    setWorkspaces(ws);
    setWorkspacesLoaded(true);
    if (ws.some((workspace) => workspace.is_admin)) {
      setUsers(await api("/api/users"));
    } else {
      setUsers([]);
    }
  }
  useEffect(() => {
    load().catch((e) => {
      setError(e.message);
      setWorkspacesLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (!moduleWorkspace) return undefined;
    let active = true;
    setModuleLoading(true);
    setModuleError("");
    api(`/api/workspaces/${moduleWorkspace.id}/modules`)
      .then((modules) => {
        if (active) setWorkspaceModules(modules);
      })
      .catch((e) => {
        if (active) setModuleError(e.message);
      })
      .finally(() => {
        if (active) setModuleLoading(false);
      });
    return () => {
      active = false;
    };
  }, [moduleWorkspace]);

  useEffect(() => {
    if (!dueTodayOpen) return;
    let active = true;
    const today = istToday();
    setDueTodayLoading(true);
    setDueTodayError("");
    api(`/api/member-dashboard/cards?due_date_from=${today}&due_date_to=${today}&include_excluded_lists=true`)
      .then((cards) => {
        if (active) {
          setDueTodayCards(cards.filter((card) =>
            card.status !== "done" && card.due_state === "today"
          ));
        }
      })
      .catch((e) => {
        if (active) setDueTodayError(e.message);
      })
      .finally(() => {
        if (active) setDueTodayLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dueTodayOpen]);

  async function loadDueTodayCard(boardId, cardId, refreshing = false) {
    const board = await api(`/api/boards/${boardId}`);
    const card = board.lists.flatMap((list) => list.cards).find((item) => item.id === cardId);
    if (!card) throw new Error("This card is no longer available.");
    setSelectedCard((current) => !refreshing || current?.card.id === cardId ? { board, card } : current);
  }

  async function createWorkspaceModule(event) {
    event.preventDefault();
    if (!moduleWorkspace || !moduleName.trim() || moduleSaving) return;
    setModuleSaving(true);
    setModuleError("");
    try {
      const created = await api(`/api/workspaces/${moduleWorkspace.id}/modules`, {
        method: "POST",
        body: JSON.stringify({ name: moduleName.trim() }),
      });
      setWorkspaceModules((current) => sortAlphabetically([...current, created], (module) => module.name));
      setModuleName("");
    } catch (e) {
      setModuleError(e.message);
    } finally {
      setModuleSaving(false);
    }
  }

  async function updateWorkspaceModule(event) {
    event.preventDefault();
    if (!editingModuleId || !editingModuleName.trim() || moduleSaving) return;
    setModuleSaving(true);
    setModuleError("");
    try {
      const updated = await api(`/api/modules/${editingModuleId}`, {
        method: "PUT",
        body: JSON.stringify({ name: editingModuleName.trim() }),
      });
      setWorkspaceModules((current) => sortAlphabetically(
        current.map((module) => module.id === updated.id ? updated : module),
        (module) => module.name,
      ));
      setEditingModuleId(null);
      setEditingModuleName("");
    } catch (e) {
      setModuleError(e.message);
    } finally {
      setModuleSaving(false);
    }
  }

  async function deleteWorkspaceModule(module) {
    if (!moduleWorkspace || moduleSaving) return;
    if (!window.confirm(`Delete "${module.name}"? Its tag will be removed from all assigned cards.`)) return;
    setModuleSaving(true);
    setModuleError("");
    try {
      await api(`/api/modules/${module.id}`, { method: "DELETE" });
      setWorkspaceModules((current) => current.filter((item) => item.id !== module.id));
      if (editingModuleId === module.id) {
        setEditingModuleId(null);
        setEditingModuleName("");
      }
    } catch (e) {
      setModuleError(e.message);
    } finally {
      setModuleSaving(false);
    }
  }

  async function openDueTodayCard(card) {
    if (openingCardId !== null) return;
    setOpeningCardId(card.id);
    setCardDetailError("");
    try {
      await runAction({ key: "due-today-open-card", pending: "Opening card…", onError: setCardDetailError }, () => (
        loadDueTodayCard(card.board_id, card.id)
      ));
    } finally {
      setOpeningCardId(null);
    }
  }

  async function refreshDueTodayCard(updated) {
    if (!selectedCard) return;
    if (updated) {
      setSelectedCard((current) => current?.card.id === updated.id ? { ...current, card: updated } : current);
    } else {
      await loadDueTodayCard(selectedCard.board.id, selectedCard.card.id, true);
    }
    void refreshDueTodayRows();
  }

  async function refreshDueTodayRows() {
    try {
      const today = istToday();
      const cards = await api(
        `/api/member-dashboard/cards?due_date_from=${today}&due_date_to=${today}&include_excluded_lists=true`,
      );
      setDueTodayCards(cards.filter((card) =>
        card.status !== "done" && card.due_state === "today"
      ));
    } catch (e) {
      setCardDetailError(e.message);
      notify("error", `Couldn't refresh today's cards. ${e.message}`, "due-today-refresh");
    }
  }

  async function archiveDueTodayCard() {
    if (!selectedCard) return;
    await api(`/api/cards/${selectedCard.card.id}/archive`, { method: "POST" });
    setSelectedCard(null);
    setCardDetailError("");
    setDueTodayCards((cards) => cards.filter((card) => card.id !== selectedCard.card.id));
  }

  async function createWorkspace(e) {
    e.preventDefault();
    await api("/api/workspaces", { method: "POST", body: JSON.stringify(form) });
    setShowWs(false);
    setForm({ name: "", code: "", description: "" });
    load();
  }

  async function createBoard(e) {
    e.preventDefault();
    try {
      if (editingBoard) {
        await api(`/api/boards/${editingBoard.id}`, {
          method: "PUT",
          body: JSON.stringify(boardForm),
        });
        setEditingBoard(null);
        setBoardForm({ name: "", description: "", background: DEFAULT_BOARD_BACKGROUND });
        await load();
      } else {
        const b = await api("/api/boards", {
          method: "POST",
          body: JSON.stringify({ ...boardForm, workspace_id: showBoard }),
        });
        nav(`/board/${b.id}`);
      }
    } catch (e) {
      setError(e.message);
    }
  }

  function editBoard(e, board) {
    e.stopPropagation();
    setEditingBoard(board);
    setShowBoard(null);
    setBoardForm({ name: board.name, description: board.description, background: board.background ?? DEFAULT_BOARD_BACKGROUND });
  }

  function changeBoardBackground(event) {
    const background = event.target.value;
    setBoardForm((current) => ({ ...current, background }));
  }

  async function deleteBoard(e, board) {
    e.stopPropagation();
    if (!window.confirm(`Delete "${board.name}" and all of its lists and cards? This cannot be undone.`)) return;
    try {
      await api(`/api/boards/${board.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function archiveBoard(event, board) {
    event.stopPropagation();
    const result = await runAction({
      key: `archive-board:${board.id}`,
      pending: "Archiving board…",
      success: "Board archived. You can restore it from Archived boards.",
    }, () => api(`/api/boards/${board.id}/archive`, { method: "POST" }));
    if (!result) return;

    setWorkspaces((current) => current.map((workspace) => {
      if (!workspace.boards.some((item) => item.id === board.id)) return workspace;
      const boards = workspace.boards.filter((item) => item.id !== board.id);
      return { ...workspace, boards, board_count: boards.length };
    }));
  }

  function closeBoardForm() {
    setShowBoard(null);
    setEditingBoard(null);
    setBoardForm({ name: "", description: "", background: DEFAULT_BOARD_BACKGROUND });
  }

  async function addMember(wsId, userId) {
    await api(`/api/workspaces/${wsId}/members`, { method: "POST", body: JSON.stringify({ user_id: Number(userId), role: "member" }) });
    load();
  }

  function openCardSearch(ws) {
    setSearchWorkspace(ws);
    setCardSearchQuery("");
    setCardSearchMemberId("");
    setCardSearchResults(null);
    setCardSearchTotal(0);
    setCardSearchError("");
  }

  async function searchCards(e) {
    e.preventDefault();
    const query = cardSearchQuery.trim();
    if (!query && !cardSearchMemberId) {
      setCardSearchError("Enter a card number or title, or select a member.");
      return;
    }

    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (cardSearchMemberId) params.set("member_id", cardSearchMemberId);
    setCardSearchLoading(true);
    setCardSearchError("");
    try {
      const response = await api(`/api/workspaces/${searchWorkspace.id}/cards/search?${params}`);
      setCardSearchResults(response.results);
      setCardSearchTotal(response.total);
    } catch (e) {
      setCardSearchError(e.message);
    } finally {
      setCardSearchLoading(false);
    }
  }

  const hasWorkspaceAdminRole = workspaces.some((ws) =>
    ["workspace_admin", "board_admin"].includes(ws.role),
  );
  const isAdminDashboard = workspaces.some((ws) => ws.is_admin);
  const canViewPerformance = isAdminDashboard && workspaces.some((ws) => ws.role === "workspace_admin");
  const hasMemberWorkspaceRole = workspaces.some((ws) => ws.role === "member");
  const viewMembers = Array.from(
    workspaces
      .flatMap((workspace) => (workspace.members || []).filter((member) => member.status === "active"))
      .reduce((membersById, member) => {
        if (!membersById.has(member.id)) membersById.set(member.id, member);
        return membersById;
      }, new Map())
      .values(),
  );
  const useMemberDashboard = workspacesLoaded
    && workspaces.length > 0
    && (hasMemberWorkspaceRole || (!hasWorkspaceAdminRole && workspaces.every((ws) => !ws.is_admin)));

  if (dueTodayOpen) {
    const memberViewExtra = isAdminDashboard ? (
      <>
        <button
          type="button"
          className="nav-link top-due-button"
          onClick={() => setDueTodayOpen(false)}
        >
          Back to dashboard
        </button>
        <select
          className="search member-view-select"
          aria-label="View dashboard as member"
          title="View dashboard as member"
          value=""
          onChange={(event) => {
            if (event.target.value) setSelectedMemberId(event.target.value);
            setDueTodayOpen(false);
          }}
        >
          <option value="">Admin view</option>
          {sortAlphabetically(
            viewMembers,
            (member) => [member.first_name, member.last_name].filter(Boolean).join(" ") || member.username,
          ).map((member) => (
            <option key={member.id} value={member.id}>
              {member.member_category
                ? `[${member.member_category.charAt(0).toUpperCase() + member.member_category.slice(1)}] `
                : "[Unassigned] "}
              {[member.first_name, member.last_name].filter(Boolean).join(" ") || member.username}
            </option>
          ))}
        </select>
      </>
    ) : null;

    return (
      <div className="app-shell">
        <Topbar
          user={user}
          extra={memberViewExtra}
        />
        <main className="page member-dashboard-page">
          <div className="member-dashboard-heading">
            <div>
              <h1>Due Today</h1>
              <p className="muted">All cards due today across your administered workspaces.</p>
            </div>
          </div>
          {dueTodayError && <div className="error member-dashboard-error">{dueTodayError}</div>}
          <section className="panel member-task-resource" aria-labelledby="due-today-title">
            <div className="member-task-resource-heading">
              <h2 id="due-today-title">Cards due today</h2>
              <span className="badge">
                {dueTodayCards.length} {dueTodayCards.length === 1 ? "card" : "cards"}
              </span>
            </div>
            {dueTodayLoading && <div className="muted member-task-message">Loading cards...</div>}
            {!dueTodayLoading && !dueTodayError && !dueTodayCards.length && (
              <div className="muted member-task-message">No cards are due today.</div>
            )}
            {!!dueTodayCards.length && (
              <div className="member-task-table-wrap">
                <table className="member-task-table">
                  <thead>
                    <tr>
                      <th scope="col">Sr. No.</th>
                      <th scope="col">Card Number</th>
                      <th scope="col">Workspace</th>
                      <th scope="col">Board Name</th>
                      <th scope="col">List Name</th>
                      <th scope="col">Member Name</th>
                      <th scope="col">Card Title</th>
                      <th scope="col">Due Date</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dueTodayCards.map((card, index) => (
                      <tr key={card.id}>
                        <td>{index + 1}</td>
                        <td><span className="badge">{card.card_uid}</span></td>
                        <td>{card.workspace_name || "-"}</td>
                        <td>{card.board_name}</td>
                        <td>{card.list_name}</td>
                        <td>{card.member_name || "Unassigned"}</td>
                        <td>
                          <button
                            type="button"
                            className="member-task-title"
                            onClick={() => openDueTodayCard(card)}
                            disabled={openingCardId === card.id}
                          >
                            {card.title}
                          </button>
                        </td>
                        <td>
                          <span className="badge member-task-due is-today">
                            Today · {displayDueDate(card.due_date)}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn small"
                            onClick={() => openDueTodayCard(card)}
                            disabled={openingCardId === card.id}
                          >
                            {openingCardId === card.id ? "Opening..." : "View Card Details"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </main>
        {selectedCard && (
          <CardModal
            card={selectedCard.card}
            board={selectedCard.board}
            user={user}
            error={cardDetailError}
            onError={setCardDetailError}
            onClose={() => {
              setSelectedCard(null);
              setCardDetailError("");
            }}
            onChange={refreshDueTodayCard}
            onArchive={archiveDueTodayCard}
            onTransferComplete={() => {
              setSelectedCard(null);
              setCardDetailError("");
              void refreshDueTodayRows();
            }}
            showStatus
          />
        )}
      </div>
    );
  }

  if (selectedMemberId && hasWorkspaceAdminRole) {
    const selectedMember = viewMembers.find((member) => String(member.id) === String(selectedMemberId));
    if (selectedMember) {
      const memberViewExtra = (
        <>
          {isAdminDashboard && (
            <button
              type="button"
              className="nav-link top-due-button"
              onClick={() => setDueTodayOpen(true)}
            >
              Due Today
            </button>
          )}
          <select
            className="search member-view-select"
            aria-label="View dashboard as member"
            title="View dashboard as member"
            value={selectedMemberId}
            onChange={(event) => setSelectedMemberId(event.target.value)}
          >
            <option value="">Admin view</option>
            {sortAlphabetically(
              viewMembers,
              (member) => [member.first_name, member.last_name].filter(Boolean).join(" ") || member.username,
            ).map((member) => (
              <option key={member.id} value={member.id}>
                {member.member_category
                  ? `[${member.member_category.charAt(0).toUpperCase() + member.member_category.slice(1)}] `
                  : "[Unassigned] "}
                {[member.first_name, member.last_name].filter(Boolean).join(" ") || member.username}
              </option>
            ))}
          </select>
        </>
      );
      return (
        <MemberDashboard
          user={user}
          viewedMember={selectedMember}
          memberViewExtra={memberViewExtra}
        />
      );
    }
  }

  if (useMemberDashboard) {
    return <MemberDashboard user={user} memberViewExtra={<ArchivedBoards onRestored={load} initialOpen={state?.openArchivedBoards === true} />} />;
  }

  if (!workspacesLoaded) {
    return (
      <div className="app-shell">
        <Topbar
          user={user}
          extra={isAdminDashboard ? (
            <>
              <button
                type="button"
                className="nav-link top-due-button"
                onClick={() => setDueTodayOpen(true)}
              >
                Due Today
              </button>
              <select
                className="search member-view-select"
                aria-label="View dashboard as member"
                title="View dashboard as member"
                value={selectedMemberId}
                onChange={(event) => setSelectedMemberId(event.target.value)}
              >
                <option value="">Admin view</option>
                {sortAlphabetically(
                  viewMembers,
                  (member) => [member.first_name, member.last_name].filter(Boolean).join(" ") || member.username,
                ).map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.member_category
                      ? `[${member.member_category.charAt(0).toUpperCase() + member.member_category.slice(1)}] `
                      : "[Unassigned] "}
                    {[member.first_name, member.last_name].filter(Boolean).join(" ") || member.username}
                  </option>
                ))}
              </select>
            </>
          ) : null}
        />
        <div className="page muted">Loading workspaces...</div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Topbar
        user={user}
        extra={(
          <>
            {canViewPerformance && <Link className="nav-link" to="/member-performance">Member performance</Link>}
            {isAdminDashboard && (
              <>
                <button
                  type="button"
                  className="nav-link top-due-button"
                  onClick={() => setDueTodayOpen(true)}
                >
                  Due Today
                </button>
                <select
                  className="search member-view-select"
                  aria-label="View dashboard as member"
                  title="View dashboard as member"
                  value={selectedMemberId}
                  onChange={(event) => setSelectedMemberId(event.target.value)}
                >
                  <option value="">Admin view</option>
                  {sortAlphabetically(
                    viewMembers,
                    (member) => [member.first_name, member.last_name].filter(Boolean).join(" ") || member.username,
                  ).map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.member_category
                        ? `[${member.member_category.charAt(0).toUpperCase() + member.member_category.slice(1)}] `
                        : "[Unassigned] "}
                      {[member.first_name, member.last_name].filter(Boolean).join(" ") || member.username}
                    </option>
                  ))}
                </select>
              </>
            )}
          </>
        )}
      />
      <div className="page">
        <div className="h-row">
          <div>
            <h1 style={{ margin: 0 }}>Workspaces</h1>
            <div className="muted">Organize boards, people, and delivery work.</div>
          </div>
          <div className="workspace-actions">
            <ArchivedBoards onRestored={load} initialOpen={state?.openArchivedBoards === true} />
            <button className="btn" onClick={() => setShowWs(true)}>New workspace</button>
          </div>
        </div>
        {error && <div className="error">{error}</div>}
        {workspaces.map((ws) => {
          const canCreateBoard = ["workspace_admin", "board_admin", "member"].includes(ws.role);
          return (
            <div key={ws.id} className="panel" style={{ marginBottom: 18 }}>
              <div className="h-row">
                <div>
                  <strong>{ws.name}</strong> <span className="badge">{ws.code}</span>
                  <div className="muted">{ws.description}</div>
                </div>
                <div className="workspace-actions">
                  {ws.role === "workspace_admin" && (
                    <>
                      <button className="btn ghost small" onClick={() => openCardSearch(ws)}>Search cards</button>
                      <button
                        className="btn ghost small"
                        onClick={() => {
                          setModuleWorkspace(ws);
                          setWorkspaceModules([]);
                          setModuleName("");
                          setEditingModuleId(null);
                          setEditingModuleName("");
                          setModuleError("");
                        }}
                      >
                        Module master
                      </button>
                      <Link className="btn ghost small" to={`/workspaces/${ws.id}/members`}>Manage members</Link>
                    </>
                  )}
                  {canCreateBoard && (
                    <button className="btn small" onClick={() => setShowBoard(ws.id)}>New board</button>
                  )}
                </div>
              </div>
              <div className="grid cards-3">
                {ws.boards.map((b) => (
                  <div key={b.id} className="board-tile" style={{ background: b.background }} onClick={() => nav(`/board/${b.id}`)}>
                    <div className="board-tile-heading">
                      <div>{b.name} {b.visibility === "private" && <span className="badge">Private</span>}</div>
                      {(b.can_manage || b.can_archive) && (
                        <div className="board-tile-actions">
                          {b.can_manage && <button className="btn ghost small" onClick={(e) => editBoard(e, b)}>Edit</button>}
                          {b.can_archive && (
                            <button className="btn ghost small board-tile-archive" type="button" aria-label={`Archive ${b.name}`} disabled={isPending(`archive-board:${b.id}`)} onClick={(event) => archiveBoard(event, b)}>
                              Archive
                            </button>
                          )}
                          {b.can_manage && <button className="btn danger small" onClick={(e) => deleteBoard(e, b)}>Delete</button>}
                        </div>
                      )}
                    </div>
                    <div className="board-tile-details">
                      {b.description && <div className="board-tile-description">{b.description}</div>}
                      <span className="board-tile-count">
                        {b.card_count} {b.card_count === 1 ? "card" : "cards"} · {b.overdue_count} overdue
                      </span>
                    </div>
                  </div>
                ))}
                {!ws.boards.length && <div className="muted">No boards yet.</div>}
              </div>
              <div style={{ marginTop: 14 }}>
                <div className="muted" style={{ marginBottom: 8 }}>Members</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {ws.members.map((m) => (
                    <span key={m.id} className="badge">{m.first_name || m.username} · {m.role.replace("_", " ")}</span>
                  ))}
                  {ws.role === "workspace_admin" && (
                    <select className="search" defaultValue="" onChange={(e) => { if (e.target.value) addMember(ws.id, e.target.value); e.target.value = ""; }}>
                      <option value="">Add member</option>
                      {sortAlphabetically(
                        users.filter((u) => !ws.members.some((m) => m.id === u.id)),
                        (u) => [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username,
                      ).map((u) => (
                        <option key={u.id} value={u.id}>{u.first_name} {u.last_name} ({u.email})</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {searchWorkspace && (
        <div className="modal-backdrop" onClick={() => setSearchWorkspace(null)}>
          <div
            className="modal workspace-card-search"
            role="dialog"
            aria-modal="true"
            aria-labelledby="workspace-card-search-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="workspace-card-search-title">Search cards in {searchWorkspace.name}</h2>
            <form onSubmit={searchCards}>
              <div className="workspace-card-search-fields">
                <div className="field">
                  <label htmlFor="card-search-query">Card number or title</label>
                  <input
                    id="card-search-query"
                    value={cardSearchQuery}
                    onChange={(e) => setCardSearchQuery(e.target.value)}
                    placeholder="For example, CARD-123 or release plan"
                  />
                </div>
                <div className="field">
                  <label htmlFor="card-search-member">Assigned member</label>
                  <select
                    id="card-search-member"
                    className="search"
                    value={cardSearchMemberId}
                    onChange={(e) => setCardSearchMemberId(e.target.value)}
                  >
                    <option value="">All members</option>
                    {sortAlphabetically(
                      searchWorkspace.members.filter((member) => member.status === "active"),
                      (member) => [member.first_name, member.last_name].filter(Boolean).join(" ") || member.username,
                    ).map((member) => (
                      <option key={member.id} value={member.id}>
                        {[member.first_name, member.last_name].filter(Boolean).join(" ") || member.username}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="workspace-card-search-actions">
                <button className="btn" type="submit" disabled={cardSearchLoading}>
                  {cardSearchLoading ? "Searching..." : "Search"}
                </button>
                <button className="btn ghost" type="button" onClick={() => setSearchWorkspace(null)}>Close</button>
              </div>
            </form>
            {cardSearchError && <div className="error" role="alert">{cardSearchError}</div>}
            {cardSearchResults && (
              <div className="workspace-card-search-results" aria-live="polite">
                <div className="muted" style={{ marginBottom: 8 }}>
                  {cardSearchTotal} {cardSearchTotal === 1 ? "card found" : "cards found"}
                  {cardSearchTotal > cardSearchResults.length && `; showing first ${cardSearchResults.length}`}
                </div>
                {cardSearchResults.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    className="workspace-card-search-result"
                    onClick={() => {
                      setSearchWorkspace(null);
                      nav(`/board/${card.board_id}`, { state: { openCardId: card.id } });
                    }}
                  >
                    <span><strong>{card.title}</strong> <span className="muted">{card.card_uid}</span></span>
                    <span className="muted">{card.board_name} · {card.list_name}</span>
                  </button>
                ))}
                {!cardSearchResults.length && <div className="muted">No matching cards found.</div>}
              </div>
            )}
          </div>
        </div>
      )}

      {showWs && (
        <div className="modal-backdrop" onClick={() => setShowWs(false)}>
          <form className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()} onSubmit={createWorkspace}>
            <h2>Create workspace</h2>
            <div className="field"><label>Name</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="field"><label>Code</label><input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></div>
            <div className="field"><label>Description</label><textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <button className="btn">Create</button>
          </form>
        </div>
      )}
      {(showBoard || editingBoard) && (
        <div className="modal-backdrop" onClick={closeBoardForm}>
          <form className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()} onSubmit={createBoard}>
            <h2>{editingBoard ? "Edit board" : "Create board"}</h2>
            {!editingBoard && workspaces.find((ws) => ws.id === showBoard)?.role !== "workspace_admin" && (
              <p className="muted">Boards you create here are private and visible only to you.</p>
            )}
            <div className="field"><label>Name</label><input required value={boardForm.name} onChange={(e) => setBoardForm({ ...boardForm, name: e.target.value })} /></div>
            <div className="field"><label>Description</label><textarea value={boardForm.description} onChange={(e) => setBoardForm({ ...boardForm, description: e.target.value })} /></div>
            <div className="field">
              <label htmlFor="board-background">Background</label>
              <div className="board-background-picker">
                <input id="board-background" value={boardForm.background} onChange={changeBoardBackground} />
                <input
                  type="color"
                  aria-label="Choose background color"
                  value={toColorPickerValue(boardForm.background)}
                  onChange={changeBoardBackground}
                />
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn">{editingBoard ? "Save changes" : "Create"}</button>
              <button type="button" className="btn ghost" onClick={closeBoardForm}>Cancel</button>
            </div>
          </form>
        </div>
      )}
      {moduleWorkspace && (
        <div className="modal-backdrop" onClick={() => setModuleWorkspace(null)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="module-master-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="h-row">
              <div>
                <h2 id="module-master-title">Module master</h2>
                <div className="muted">{moduleWorkspace.name} · available on its boards</div>
              </div>
              <button className="btn ghost small" type="button" onClick={() => setModuleWorkspace(null)}>Close</button>
            </div>
            <form onSubmit={createWorkspaceModule}>
              <div className="field">
                <label htmlFor="module-master-name">Module name</label>
                <input
                  id="module-master-name"
                  value={moduleName}
                  onChange={(event) => setModuleName(event.target.value)}
                  maxLength={120}
                  required
                />
              </div>
              <button className="btn" type="submit" disabled={moduleSaving || !moduleName.trim()}>
                {moduleSaving ? "Creating..." : "Create module"}
              </button>
            </form>
            {moduleError && <div className="error" role="alert">{moduleError}</div>}
            <h3>Available modules</h3>
            {moduleLoading ? (
              <div className="muted">Loading modules...</div>
            ) : workspaceModules.length ? (
              <div className="module-master-list">
                {workspaceModules.map((module) => (
                  <div className="module-master-item" key={module.id}>
                    {editingModuleId === module.id ? (
                      <form className="module-master-edit" onSubmit={updateWorkspaceModule}>
                        <input
                          aria-label={`Module name for ${module.name}`}
                          value={editingModuleName}
                          onChange={(event) => setEditingModuleName(event.target.value)}
                          maxLength={120}
                          required
                          autoFocus
                        />
                        <button className="btn small" type="submit" disabled={moduleSaving || !editingModuleName.trim()}>
                          {moduleSaving ? "Saving..." : "Save"}
                        </button>
                        <button
                          className="btn ghost small"
                          type="button"
                          disabled={moduleSaving}
                          onClick={() => {
                            setEditingModuleId(null);
                            setEditingModuleName("");
                            setModuleError("");
                          }}
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <>
                        <span className="module-tag">{module.name}</span>
                        <button
                          className="btn ghost small"
                          type="button"
                          aria-label={`Edit ${module.name}`}
                          disabled={moduleSaving}
                          onClick={() => {
                            setEditingModuleId(module.id);
                            setEditingModuleName(module.name);
                            setModuleError("");
                          }}
                        >
                          Edit
                        </button>
                        <button
                          className="btn danger small"
                          type="button"
                          aria-label={`Delete ${module.name}`}
                          disabled={moduleSaving}
                          onClick={() => void deleteWorkspaceModule(module)}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted">No modules have been created yet.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
