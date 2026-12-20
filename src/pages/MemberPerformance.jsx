import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import MemberPerformanceCharts, { DUE_RESULTS } from "../components/MemberPerformanceCharts.jsx";
import Topbar from "../components/Topbar.jsx";
import { formatISTDateTime, istToday } from "../dates.js";
import { sortAlphabetically } from "../sorting.js";

const PERIODS = { day: "Daily", week: "Weekly", month: "Monthly" };
const CATEGORY_LABELS = { frontend: "Frontend", backend: "Backend", tester: "Tester" };
const METRICS = [
  ["pending_assigned", "Pending assigned"],
  ["pending_due", "Pending due"],
  ...Object.entries(DUE_RESULTS),
];
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

function shiftDate(value, days) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function memberName(member) {
  return [member.first_name, member.last_name].filter(Boolean).join(" ") || member.username;
}

export default function MemberPerformance({ user }) {
  const [params, setParams] = useSearchParams();
  const [today] = useState(istToday);
  const [workspaces, setWorkspaces] = useState(null);
  const [workspaceError, setWorkspaceError] = useState("");
  const [request, setRequest] = useState(null);
  const [comparisonView, setComparisonView] = useState("workload");
  const workspace = workspaces?.find((item) => String(item.id) === params.get("workspace")) || workspaces?.[0];
  const memberId = params.get("member") || "";
  const day = params.get("day") || today;
  const requestedPeriod = params.get("period");
  const period = Object.prototype.hasOwnProperty.call(PERIODS, requestedPeriod) ? requestedPeriod : "month";

  useEffect(() => {
    const controller = new AbortController();
    api("/api/workspaces", { signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) {
          setWorkspaces(sortAlphabetically(items.filter((item) => item.role === "workspace_admin"), (item) => item.name));
        }
      })
      .catch((error) => { if (!controller.signal.aborted) setWorkspaceError(error.message); });
    return () => controller.abort();
  }, []);

  const reportParams = new URLSearchParams({ day, period });
  if (memberId) reportParams.set("member_id", memberId);
  const reportPath = workspace && `/api/workspaces/${workspace.id}/member-performance?${reportParams}`;
  useEffect(() => {
    if (!reportPath) return undefined;
    const controller = new AbortController();
    api(reportPath, { signal: controller.signal })
      .then((report) => { if (!controller.signal.aborted) setRequest({ path: reportPath, report }); })
      .catch((error) => { if (!controller.signal.aborted) setRequest({ path: reportPath, error: error.message }); });
    return () => controller.abort();
  }, [reportPath]);

  function updateFilters(changes) {
    const next = new URLSearchParams(params);
    for (const [name, value] of Object.entries(changes)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    setParams(next);
  }

  function selectMember(id) {
    updateFilters({ member: String(id) });
  }

  const currentRequest = request?.path === reportPath ? request : null;
  const loading = (!workspaces && !workspaceError) || (reportPath && !currentRequest);
  const report = currentRequest?.report;
  const error = workspaceError || currentRequest?.error;
  const periodLabel = report && dateFormat.formatRange(
    new Date(`${report.start_date}T00:00:00Z`), new Date(`${report.end_date}T00:00:00Z`),
  );

  if (workspaces?.length === 0) return <Navigate to="/" replace />;

  return (
    <div className="app-shell">
      <Topbar user={user} />
      <main className="page performance-page">
        <header className="performance-title">
          <h1>Member performance</h1>
          {report && (
            <div className="performance-pagination" aria-label="Report date range" role="group">
              <button type="button" className="btn ghost" aria-label={`Previous ${period}`} onClick={() => updateFilters({ day: shiftDate(report.start_date, -1) })}>‹</button>
              <span className="performance-range">{periodLabel} <small>IST</small></span>
              <button type="button" className="btn ghost" aria-label={`Next ${period}`} onClick={() => updateFilters({ day: shiftDate(report.end_date, 1) })}>›</button>
            </div>
          )}
        </header>

        {workspace && (
          <section className="panel performance-filters" aria-label="Report filters">
            <label>
              Workspace
              <select className="search" value={workspace.id} onChange={(event) => updateFilters({ workspace: event.target.value, member: "" })}>
                {workspaces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label>
              <span id="performance-member-label">Member</span>
              <select className="search" aria-labelledby="performance-member-label" value={memberId} onChange={(event) => updateFilters({ member: event.target.value })}>
                <option value="">All members</option>
                {sortAlphabetically(workspace.members, memberName).map((member) => {
                  const category = CATEGORY_LABELS[member.member_category];
                  return (
                    <option key={member.id} value={member.id}>
                      {memberName(member)}{category ? ` · ${category}` : ""}{member.status !== "active" ? " (inactive)" : ""}
                    </option>
                  );
                })}
              </select>
            </label>
            <div className="performance-period-filter">
              <span>Period</span>
              <div className="performance-segment" role="group" aria-label="Period">
                {Object.entries(PERIODS).map(([value, label]) => (
                  <button type="button" key={value} aria-pressed={period === value} onClick={() => updateFilters({ period: value })}>{label}</button>
                ))}
              </div>
            </div>
            <label>
              Report date
              <input className="search" type="date" value={day} onChange={(event) => updateFilters({ day: event.target.value })} />
            </label>
          </section>
        )}

        {loading && <p className="muted" role="status">Loading member performance…</p>}
        {error && <div className="error" role="alert">{error}</div>}
        {report && (
          <>
            {!!report.members.length && (
              <MemberPerformanceCharts
                members={report.members}
                comparisonView={comparisonView}
                onChangeComparisonView={setComparisonView}
                onSelectMember={memberId ? undefined : selectMember}
              />
            )}

            <section className="panel member-task-resource performance-section" aria-labelledby="performance-breakdown">
              <div className="member-task-resource-heading performance-table-heading">
                <h2 id="performance-breakdown">Member breakdown</h2>
                {!!report.members.length && <span className="performance-table-hint">Scroll for more columns</span>}
              </div>
              {!report.members.length ? <p className="muted member-task-message">No workspace members found.</p> : (
                <div className="member-task-table-wrap" tabIndex={0} role="region" aria-labelledby="performance-breakdown">
                  <table className="member-task-table performance-summary">
                    <thead>
                      <tr>
                        <th scope="col">Member</th>
                        {METRICS.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}
                        <th scope="col">On-time rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.members.map((member) => (
                        <tr key={member.member_id}>
                          <th scope="row">
                            {memberId ? member.name : (
                              <button type="button" className="member-task-title" onClick={() => selectMember(member.member_id)}>{member.name}</button>
                            )}
                            {(member.member_category || !member.active) && (
                              <div className="muted">{[CATEGORY_LABELS[member.member_category], !member.active && "Inactive"].filter(Boolean).join(" · ")}</div>
                            )}
                          </th>
                          {METRICS.map(([key]) => <td key={key}>{member[key]}</td>)}
                          <td className="performance-rate-cell">{member.on_time_rate === null ? "—" : `${member.on_time_rate}%`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {memberId && (
              <section className="panel member-task-resource performance-section" aria-labelledby="performance-cards">
                <div className="member-task-resource-heading performance-table-heading">
                  <h2 id="performance-cards">Cards in this period</h2>
                  {!!report.cards.length && <span className="performance-table-hint">Scroll for more columns</span>}
                </div>
                {!report.cards.length ? <p className="muted member-task-message">No cards assigned or due for this member in the selected period.</p> : (
                  <div className="member-task-table-wrap" tabIndex={0} role="region" aria-labelledby="performance-cards">
                    <table className="member-task-table">
                      <thead>
                        <tr>
                          <th scope="col">Card</th>
                          <th scope="col">Board</th>
                          <th scope="col">List</th>
                          <th scope="col">Assigned in period</th>
                          <th scope="col">Due date</th>
                          <th scope="col">Completed</th>
                          <th scope="col">Due result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.cards.map((card) => (
                          <tr key={card.id}>
                            <td>
                              <small className="muted">{card.card_uid}{card.archived ? " · Archived" : ""}</small>
                              <div>
                                {card.archived ? card.title : (
                                  <Link className="member-task-title" to={`/board/${card.board_id}`} state={{ openCardId: card.id }}>{card.title}</Link>
                                )}
                              </div>
                            </td>
                            <td>{card.board_name}</td>
                            <td>{card.list_name}</td>
                            <td>{formatISTDateTime(card.assigned_at) || "—"}</td>
                            <td>{formatISTDateTime(card.due_date) || "—"}</td>
                            <td>{formatISTDateTime(card.completed_at) || "—"}</td>
                            <td>{card.due_result ? (
                              <span className="performance-outcome-label performance-key-item" data-metric={card.due_result}>{DUE_RESULTS[card.due_result]}</span>
                            ) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            <p className="muted performance-note">
              Totals count shared cards once per member. Some older assignments may be missing from the history.
              Pending counts use current assignments and columns. Testers count cards in Deployed in QA.
              Developer deadline results use team completion dates when available.
            </p>
          </>
        )}
      </main>
    </div>
  );
}
