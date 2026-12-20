export const DUE_RESULTS = {
  on_time: "On time",
  late: "Completed late",
  overdue: "Overdue",
  upcoming: "Open, within deadline",
  completion_unknown: "Completion date missing",
};

const WORKLOAD_METRICS = [["pending_assigned", "Pending assigned"], ["pending_due", "Pending due"]];
const DELIVERY_METRICS = [["on_time", "On-time rate"]];
const numberFormat = new Intl.NumberFormat("en-IN");
const percentFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

function formatPercent(value) {
  return `${percentFormat.format(value)}%`;
}

function PeriodTotals({ totals, memberRate }) {
  const completed = totals.on_time + totals.late;
  const rate = completed ? formatPercent(memberRate ?? (100 * totals.on_time / completed)) : "—";
  const metrics = [
    { key: "pending_assigned", label: "Pending cards assigned", value: numberFormat.format(totals.pending_assigned) },
    { key: "pending_due", label: "Pending cards due", value: numberFormat.format(totals.pending_due) },
    {
      key: "on_time", label: "On-time rate", value: rate,
      detail: completed ? `${numberFormat.format(totals.on_time)} of ${numberFormat.format(completed)} completed on time` : "No recorded completion dates",
    },
    {
      key: "overdue", label: "Open overdue", value: numberFormat.format(totals.overdue),
      detail: totals.pending_due ? `${formatPercent(100 * totals.overdue / totals.pending_due)} of pending cards due` : undefined,
    },
  ];

  return (
    <dl className="performance-totals" aria-label="Period totals">
      {metrics.map(({ key, label, value, detail }) => (
        <div className="panel performance-total" data-metric={key} key={key}>
          <dt>{label}</dt>
          <dd>{value}</dd>
          {detail && <dd className="performance-total-detail">{detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

function MemberComparison({ members, view, onChangeView, onSelectMember }) {
  const workload = view === "workload";
  const metrics = workload ? WORKLOAD_METRICS : DELIVERY_METRICS;
  const assignedOrDue = (member) => Math.max(member.pending_assigned, member.pending_due);
  const highestCount = members.reduce((highest, member) => Math.max(highest, assignedOrDue(member)), 0);
  const maximum = workload ? Math.max(2, Math.ceil(highestCount / 2) * 2) : 100;
  const sorted = [...members].sort((left, right) => (
    workload ? assignedOrDue(right) - assignedOrDue(left) : (right.on_time_rate ?? -1) - (left.on_time_rate ?? -1)
  ));
  const format = workload ? (value) => numberFormat.format(value) : formatPercent;

  return (
    <section className="panel performance-chart" aria-labelledby="performance-comparison">
      <div className="performance-chart-heading">
        <h2 id="performance-comparison">Member comparison</h2>
        <div className="performance-segment" role="group" aria-label="Comparison metric">
          <button type="button" aria-pressed={workload} onClick={() => onChangeView("workload")}>Workload</button>
          <button type="button" aria-pressed={!workload} onClick={() => onChangeView("delivery")}>On-time rate</button>
        </div>
      </div>

      {workload && (
        <div className="performance-chart-key">
          {metrics.map(([key, label]) => <span key={key} data-metric={key} className="performance-key-item">{label}</span>)}
        </div>
      )}

      <div className="performance-chart-axis" aria-hidden="true">
        <div><span>{format(0)}</span><span>{format(maximum / 2)}</span><span>{format(maximum)}</span></div>
      </div>
      <ul className="performance-bars">
        {sorted.map((member) => {
          const bars = metrics.map(([key, label]) => {
            const value = workload ? member[key] : member.on_time_rate;
            return { key, label, value, text: value === null ? "—" : format(value) };
          });
          const accessibleName = `${member.name}${member.active ? "" : ", inactive"}. ${bars.map(({ label, value, text }) => `${label} ${value === null ? "unavailable" : text}`).join(", ")}`;
          const content = (
            <>
              <span className="performance-bar-name">
                {member.name}
                {!member.active && <small>Inactive</small>}
              </span>
              <span className="performance-bar-series" aria-hidden="true">
                {bars.map(({ key, value, text }) => (
                  <span className="performance-bar" data-metric={key} key={key}>
                    <span className="performance-bar-track">
                      <span className="performance-bar-fill" style={{ width: `${100 * (value ?? 0) / maximum}%` }} />
                    </span>
                    <span className="performance-bar-value">{text}</span>
                  </span>
                ))}
              </span>
            </>
          );
          return (
            <li key={member.member_id}>
              {onSelectMember ? (
                <button type="button" className="performance-bar-row" aria-label={`View cards for ${accessibleName}`} onClick={() => onSelectMember(member.member_id)}>
                  {content}
                </button>
              ) : (
                <div className="performance-bar-row">
                  {content}
                  <span className="performance-sr-only">{bars.map(({ label, text }) => `${label} ${text}`).join(", ")}</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DeadlineOutcomes({ totals }) {
  let counted = 0;
  const segments = [];
  for (const key of Object.keys(DUE_RESULTS)) {
    const count = totals[key];
    if (count) {
      segments.push(`var(--performance-${key}) ${100 * counted / totals.due}% ${100 * (counted + count) / totals.due}%`);
      counted += count;
    }
  }
  const ringStyle = segments.length ? { background: `conic-gradient(${segments.join(", ")})` } : undefined;

  return (
    <section className="panel performance-chart performance-outcomes" aria-labelledby="performance-outcomes">
      <div className="performance-chart-heading">
        <h2 id="performance-outcomes">Deadline outcomes</h2>
      </div>
      <div className="performance-outcomes-body">
        <div className="performance-ring" style={ringStyle}>
          <div className="performance-ring-center">
            <strong>{numberFormat.format(totals.due)}</strong>
            <span>Cards assessed</span>
          </div>
        </div>
        <ul className="performance-outcomes-key">
          {Object.entries(DUE_RESULTS).map(([key, label]) => (
            <li key={key}>
              <span data-metric={key} className="performance-key-item">{label}</span>
              <strong>{numberFormat.format(totals[key])}</strong>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default function MemberPerformanceCharts({ members, comparisonView, onChangeComparisonView, onSelectMember }) {
  const totals = { pending_assigned: 0, pending_due: 0, due: 0, on_time: 0, late: 0, overdue: 0, upcoming: 0, completion_unknown: 0 };
  for (const member of members) {
    for (const key of Object.keys(totals)) totals[key] += member[key];
  }

  return (
    <>
      <PeriodTotals totals={totals} memberRate={members.length === 1 ? members[0].on_time_rate : undefined} />
      <div className="performance-charts">
        <MemberComparison members={members} view={comparisonView} onChangeView={onChangeComparisonView} onSelectMember={onSelectMember} />
        <DeadlineOutcomes totals={totals} />
      </div>
    </>
  );
}
