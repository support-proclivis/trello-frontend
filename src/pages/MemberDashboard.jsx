import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { defaultTimeOnDateChange, parseServerDate } from "../dates";
import Topbar from "../components/Topbar.jsx";
import { CardModal } from "./BoardPage.jsx";
import { useActionFeedback } from "../components/ActionFeedback.jsx";

const EXCLUDED_LIST_NAMES = new Set(["deployed in prod", "tested ok"]);
const QA_LIST_NAME = "deployed in qa";

function normalizeListName(name) {
  return String(name || "").trim().toLowerCase();
}

function isDefaultTaskList(name, category) {
  const normalized = normalizeListName(name);
  if (category === "tester") return normalized === QA_LIST_NAME;
  if (normalized === QA_LIST_NAME || EXCLUDED_LIST_NAMES.has(normalized)) return false;
  return normalized !== "done" || category === "frontend" || category === "backend";
}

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

export default function MemberDashboard({ user, viewedMember = null, memberViewExtra = null }) {
  const { runAction, isPending } = useActionFeedback();
  const [cards, setCards] = useState([]);
  const [query, setQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [listOptions, setListOptions] = useState([]);
  const [selectedListNames, setSelectedListNames] = useState(null);
  const [moduleOptions, setModuleOptions] = useState([]);
  const [selectedModuleNames, setSelectedModuleNames] = useState([]);
  const [listOptionsLoading, setListOptionsLoading] = useState(true);
  const [listOptionsError, setListOptionsError] = useState("");
  const [showListFilter, setShowListFilter] = useState(false);
  const [showModuleFilter, setShowModuleFilter] = useState(false);
  const listFilterRef = useRef(null);
  const moduleFilterRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [openingCardId, setOpeningCardId] = useState(null);
  const [selectedCard, setSelectedCard] = useState(null);
  const [detailError, setDetailError] = useState("");
  const [showCreateCard, setShowCreateCard] = useState(false);
  const [createBoards, setCreateBoards] = useState([]);
  const [createBoardsLoading, setCreateBoardsLoading] = useState(false);
  const [createBoardId, setCreateBoardId] = useState("");
  const [createListId, setCreateListId] = useState("");
  const [newCardTitle, setNewCardTitle] = useState("");
  const [newCardDescription, setNewCardDescription] = useState("");
  const [newCardDueDate, setNewCardDueDate] = useState("");
  const [createCardError, setCreateCardError] = useState("");
  const creatingCard = isPending("member-create-card");
  const includeExcludedLists = (selectedListNames || []).some((name) => (
    EXCLUDED_LIST_NAMES.has(normalizeListName(name))
  ));

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (dateFrom) params.set("due_date_from", dateFrom);
      if (dateTo) params.set("due_date_to", dateTo);
      if (viewedMember?.id) params.set("view_as_member_id", String(viewedMember.id));
      if (includeExcludedLists) params.set("include_excluded_lists", "true");
      const search = params.toString();
      try {
        const result = await api(`/api/member-dashboard/cards${search ? `?${search}` : ""}`);
        if (active) setCards(result);
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        if (active) setLoading(false);
      }
    }, query.trim() ? 250 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, dateFrom, dateTo, refreshKey, includeExcludedLists, viewedMember?.id]);

  useEffect(() => {
    let active = true;
    setListOptionsLoading(true);
    setListOptionsError("");
    setSelectedListNames(null);
    const params = viewedMember?.id
      ? `?view_as_member_id=${encodeURIComponent(viewedMember.id)}`
      : "";
    api(`/api/accessible-boards${params}`)
      .then((boards) => {
        if (!active) return;
        const listDefaults = new Map();
        for (const board of boards) {
          for (const list of board.lists || []) {
            const name = list.name?.trim();
            if (!name) continue;
            listDefaults.set(name, Boolean(listDefaults.get(name)) || isDefaultTaskList(name, board.member_category));
          }
        }
        const modulesByName = new Map();
        for (const module of boards.flatMap((board) => board.modules || [])) {
          const name = module.name?.trim();
          if (name && !modulesByName.has(name.toLowerCase())) {
            modulesByName.set(name.toLowerCase(), name);
          }
        }
        setListOptions([...listDefaults].sort(([left], [right]) => left.localeCompare(right)));
        setModuleOptions([...modulesByName.values()].sort((left, right) => left.localeCompare(right)));
        setSelectedModuleNames([]);
      })
      .catch((e) => {
        if (active) setListOptionsError(e.message);
      })
      .finally(() => {
        if (active) setListOptionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [viewedMember?.id]);

  useEffect(() => {
    if (!showListFilter) return undefined;
    function closeOnOutsideClick(event) {
      if (!listFilterRef.current?.contains(event.target)) setShowListFilter(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [showListFilter]);

  useEffect(() => {
    if (!showModuleFilter) return undefined;
    function closeOnOutsideClick(event) {
      if (!moduleFilterRef.current?.contains(event.target)) setShowModuleFilter(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [showModuleFilter]);

  async function loadSelectedBoard(boardId, cardId, refreshing = false) {
    const params = viewedMember?.id
      ? `?view_as_member_id=${encodeURIComponent(viewedMember.id)}`
      : "";
    const board = await api(`/api/boards/${boardId}${params}`);
    const card = board.lists.flatMap((list) => list.cards).find((item) => item.id === cardId);
    if (!card) throw new Error("This card is no longer available.");
    setSelectedCard((current) => !refreshing || current?.card.id === cardId ? { board, card } : current);
  }

  async function openCard(card) {
    if (openingCardId !== null) return;
    setOpeningCardId(card.id);
    setDetailError("");
    try {
      await runAction({ key: "member-open-card", pending: "Opening card…", onError: setDetailError }, () => (
        loadSelectedBoard(card.board_id, card.id)
      ));
    } finally {
      setOpeningCardId(null);
    }
  }

  async function refreshSelectedCard(updated) {
    if (!selectedCard) return;
    const { board, card } = selectedCard;
    if (updated) {
      setSelectedCard((current) => current?.card.id === updated.id ? { ...current, card: updated } : current);
    } else {
      await loadSelectedBoard(board.id, card.id, true);
    }
    setRefreshKey((key) => key + 1);
  }

  async function archiveSelectedCard() {
    if (!selectedCard) return;
    await api(`/api/cards/${selectedCard.card.id}/archive`, { method: "POST" });
    setSelectedCard(null);
    setDetailError("");
    setRefreshKey((key) => key + 1);
  }

  async function completeTransfer() {
    setSelectedCard(null);
    setDetailError("");
    setRefreshKey((key) => key + 1);
  }

  async function openCreateCard() {
    setShowCreateCard(true);
    setCreateBoardsLoading(true);
    setCreateCardError("");
    setCreateBoards([]);
    setCreateBoardId("");
    setCreateListId("");
    setNewCardTitle("");
    setNewCardDescription("");
    setNewCardDueDate("");
    try {
      const params = viewedMember?.id
        ? `?view_as_member_id=${encodeURIComponent(viewedMember.id)}`
        : "";
      const boards = await api(`/api/accessible-boards${params}`);
      const writableBoards = boards.filter((board) => board.writable && board.lists?.length);
      setCreateBoards(writableBoards);
      setCreateBoardId(String(writableBoards[0]?.id || ""));
      setCreateListId(String(writableBoards[0]?.lists[0]?.id || ""));
    } catch (e) {
      setCreateCardError(e.message);
    } finally {
      setCreateBoardsLoading(false);
    }
  }

  async function createCard(event) {
    event.preventDefault();
    if (!newCardTitle.trim() || !createListId || !newCardDueDate || creatingCard) return;
    setCreateCardError("");
    const createdCard = await runAction({
      key: "member-create-card", pending: "Adding card…", success: "Card added successfully.", onError: setCreateCardError,
    }, () => api("/api/cards", {
        method: "POST",
        body: JSON.stringify({
          title: newCardTitle.trim(),
          description: newCardDescription,
          due_date: new Date(newCardDueDate).toISOString(),
          list_id: Number(createListId),
        }),
      }));
    if (!createdCard) return;
    setShowCreateCard(false);
    setRefreshKey((key) => key + 1);
    setDetailError("");
    await runAction({ key: "member-open-card", pending: "Opening new card…", onError: setDetailError }, async () => {
      try {
        await loadSelectedBoard(createdCard.board_id, createdCard.id);
      } catch (error) {
        throw new Error(`Card added, but its details could not open. ${error.message}`);
      }
    });
  }

  const resourceName = viewedMember
    ? [viewedMember.first_name, viewedMember.last_name].filter(Boolean).join(" ") || viewedMember.username || "Member"
    : [user?.first_name, user?.last_name].filter(Boolean).join(" ") || user?.username || "Member";
  const selectedBoard = createBoards.find((board) => String(board.id) === createBoardId);
  const activeListNames = selectedListNames ?? listOptions.filter(([, selected]) => selected).map(([name]) => name);
  const visibleCards = cards.filter((card) => (
    query.trim() || dateFrom || dateTo || (selectedListNames === null
      ? isDefaultTaskList(card.list_name, card.member_category)
      : selectedListNames.includes(card.list_name.trim()))
  ) && (
    !selectedModuleNames.length
    || (card.modules || []).some((module) => selectedModuleNames.includes(module.name.toLowerCase()))
  ));
  const cardCount = visibleCards.filter((card) => card.counts_toward_workload !== false).length;
  const showingWorkload = Boolean(viewedMember?.member_category || cards.some((card) => card.member_category));

  return (
    <div className="app-shell">
      <Topbar user={user} extra={memberViewExtra} />
      <main className="page member-dashboard-page">
        <div className="member-dashboard-heading">
          <div>
            <h1>My Tasks</h1>
            <p className="muted">Cards assigned to you, organized by resource.</p>
          </div>
          <button type="button" className="btn" onClick={openCreateCard}>Create card</button>
        </div>

        <section className="panel member-dashboard-controls" aria-label="Task filters">
          <label className="member-task-search">
            <span>Search cards</span>
            <input
              type="search"
              className="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search card number, title, board, or list"
            />
          </label>
          <label className="member-task-date">
            <span>Due date from</span>
            <input type="date" className="search" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </label>
          <label className="member-task-date">
            <span>Due date to</span>
            <input type="date" className="search" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </label>
          <div className="member-task-list-filter" ref={listFilterRef}>
            <span>List name</span>
            <button
              type="button"
              className="search member-filter-trigger"
              aria-label="Filter cards by list name"
              aria-expanded={showListFilter}
              aria-haspopup="listbox"
              onClick={() => setShowListFilter((open) => !open)}
            >
              {listOptionsLoading
                ? "Loading lists..."
                : `Lists (${activeListNames.length}/${listOptions.length})`}
              <span aria-hidden="true">{showListFilter ? "▴" : "▾"}</span>
            </button>
            {showListFilter && (
              <div className="member-filter-options" role="listbox" aria-label="Filter cards by list name" aria-multiselectable="true">
                {listOptionsLoading && <div className="member-filter-empty">Loading list names...</div>}
                {listOptionsError && <div className="member-filter-empty">List names unavailable.</div>}
                {!listOptionsLoading && !listOptionsError && listOptions.map(([name]) => (
                  <label className="member-filter-option" key={name}>
                    <input
                      type="checkbox"
                      checked={activeListNames.includes(name)}
                      onChange={() => setSelectedListNames((selected) => {
                        const current = selected ?? activeListNames;
                        return current.includes(name)
                          ? current.filter((selectedName) => selectedName !== name)
                          : [...current, name];
                      })}
                    />
                    <span>{name}</span>
                  </label>
                ))}
                {!listOptionsLoading && !listOptionsError && !listOptions.length && (
                  <div className="member-filter-empty">No lists available.</div>
                )}
              </div>
            )}
          </div>
          <div className="member-task-list-filter" ref={moduleFilterRef}>
            <span>Module name</span>
            <button
              type="button"
              className="search member-filter-trigger"
              aria-label="Filter cards by module name"
              aria-expanded={showModuleFilter}
              aria-haspopup="listbox"
              onClick={() => setShowModuleFilter((open) => !open)}
            >
              {listOptionsLoading
                ? "Loading modules..."
                : `Modules (${selectedModuleNames.length}/${moduleOptions.length})`}
              <span aria-hidden="true">{showModuleFilter ? "▴" : "▾"}</span>
            </button>
            {showModuleFilter && (
              <div className="member-filter-options" role="listbox" aria-label="Filter cards by module name" aria-multiselectable="true">
                {listOptionsLoading && <div className="member-filter-empty">Loading module names...</div>}
                {listOptionsError && <div className="member-filter-empty">Module names unavailable.</div>}
                {!listOptionsLoading && !listOptionsError && moduleOptions.map((name) => (
                  <label className="member-filter-option" key={name}>
                    <input
                      type="checkbox"
                      checked={selectedModuleNames.includes(name.toLowerCase())}
                      onChange={() => setSelectedModuleNames((selected) => (
                        selected.includes(name.toLowerCase())
                          ? selected.filter((selectedName) => selectedName !== name.toLowerCase())
                          : [...selected, name.toLowerCase()]
                      ))}
                    />
                    <span>{name}</span>
                  </label>
                ))}
                {!listOptionsLoading && !listOptionsError && !moduleOptions.length && (
                  <div className="member-filter-empty">No modules available.</div>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            className="btn ghost member-task-reset"
            onClick={() => {
              setQuery("");
              setDateFrom("");
              setDateTo("");
              setSelectedModuleNames([]);
              setSelectedListNames(null);
            }}
          >
            Clear filters
          </button>
        </section>

        {error && <div className="error member-dashboard-error">{error}</div>}
        {listOptionsError && <div className="error member-dashboard-error">Could not load board filters: {listOptionsError}</div>}
        {detailError && <div className="error member-dashboard-error">{detailError}</div>}
        <section className="panel member-task-resource" aria-labelledby="member-task-resource-title">
          <div className="member-task-resource-heading">
            <h2 id="member-task-resource-title">
              {resourceName}
              {viewedMember?.member_category && (
                <span className="badge" style={{ marginLeft: 8 }}>
                  {viewedMember.member_category.charAt(0).toUpperCase() + viewedMember.member_category.slice(1)}
                </span>
              )}
            </h2>
            <span className="badge">{cardCount} {showingWorkload ? "pending " : ""}{cardCount === 1 ? "card" : "cards"}</span>
          </div>
          {loading && <div className="muted member-task-message">Loading cards...</div>}
          {!loading && !error && !visibleCards.length && (
            <div className="muted member-task-message">
              {query.trim() ? "No matching cards found." : "No assigned cards found."}
            </div>
          )}
          {!!visibleCards.length && (
            <div className="member-task-table-wrap">
              <table className="member-task-table">
                <thead>
                  <tr>
                    <th scope="col">Sr. No.</th>
                    <th scope="col">Card Number</th>
                    <th scope="col">Board Name</th>
                    <th scope="col">List Name</th>
                    <th scope="col">Card Title</th>
                    <th scope="col">Due Date</th>
                    <th scope="col">Action</th>
                    <th scope="col">Assigned User Name</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleCards.map((card, index) => (
                    <tr key={card.id}>
                      <td>{index + 1}</td>
                      <td><span className="badge">{card.card_uid}</span></td>
                      <td>{card.board_name}</td>
                      <td>{card.list_name}</td>
                      <td>
                        <button
                          type="button"
                          className="member-task-title"
                          onClick={() => openCard(card)}
                          disabled={openingCardId === card.id}
                        >
                          {card.title}
                        </button>
                      </td>
                      <td>
                        <span className={`badge member-task-due is-${card.due_state}`}>
                          {card.due_state === "overdue" ? "Overdue · " : ""}
                          {card.due_state === "today" ? "Today · " : ""}
                          {displayDueDate(card.due_date)}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => openCard(card)}
                          disabled={openingCardId === card.id}
                        >
                          {openingCardId === card.id ? "Opening..." : "View Card Details"}
                        </button>
                      </td>
                      <td>{card.member_name || "Unassigned"}</td>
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
          user={viewedMember || user}
          error={detailError}
          onError={setDetailError}
          onClose={() => {
            setSelectedCard(null);
            setDetailError("");
          }}
          onChange={refreshSelectedCard}
          onArchive={archiveSelectedCard}
          onTransferComplete={completeTransfer}
          showStatus
        />
      )}
      {showCreateCard && (
        <div className="modal-backdrop" onClick={() => !creatingCard && setShowCreateCard(false)}>
          <form
            className="modal member-card-create-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="member-create-card-title"
            onClick={(event) => event.stopPropagation()}
            onSubmit={createCard}
          >
            <div className="h-row">
              <h2 id="member-create-card-title">Create card</h2>
              <button
                type="button"
                className="btn ghost small"
                disabled={creatingCard}
                onClick={() => setShowCreateCard(false)}
              >
                Close
              </button>
            </div>
            {createCardError && <div className="error" role="alert">{createCardError}</div>}
            {createBoardsLoading ? (
              <p className="muted">Loading writable boards...</p>
            ) : createBoards.length ? (
              <>
                <div className="field">
                  <label htmlFor="member-create-board">Board</label>
                  <select
                    id="member-create-board"
                    className="search"
                    value={createBoardId}
                    onChange={(event) => {
                      const board = createBoards.find((item) => String(item.id) === event.target.value);
                      setCreateBoardId(event.target.value);
                      setCreateListId(String(board?.lists[0]?.id || ""));
                    }}
                  >
                    {createBoards.map((board) => (
                      <option key={board.id} value={board.id}>{board.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="member-create-list">List</label>
                  <select
                    id="member-create-list"
                    className="search"
                    value={createListId}
                    onChange={(event) => setCreateListId(event.target.value)}
                    required
                  >
                    {(selectedBoard?.lists || []).map((list) => (
                      <option key={list.id} value={list.id}>{list.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="member-create-title">Title</label>
                  <input
                    id="member-create-title"
                    value={newCardTitle}
                    onChange={(event) => setNewCardTitle(event.target.value)}
                    required
                    autoFocus
                  />
                </div>
                <div className="field">
                  <label htmlFor="member-create-description">Description</label>
                  <textarea
                    id="member-create-description"
                    value={newCardDescription}
                    onChange={(event) => setNewCardDescription(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="member-create-due-date">Due date</label>
                  <input
                    id="member-create-due-date"
                    type="datetime-local"
                    value={newCardDueDate}
                    onChange={(event) => setNewCardDueDate(defaultTimeOnDateChange(newCardDueDate, event.target.value))}
                    required
                  />
                </div>
                <div className="workspace-card-search-actions">
                  <button
                    type="submit"
                    className="btn"
                    disabled={creatingCard || !newCardTitle.trim() || !createListId || !newCardDueDate}
                  >
                    {creatingCard ? "Creating..." : "Create card"}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={creatingCard}
                    onClick={() => setShowCreateCard(false)}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              !createCardError && <p className="muted">No writable boards with active lists are available.</p>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
