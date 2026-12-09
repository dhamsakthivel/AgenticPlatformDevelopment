import type { Member, MemberId, Signal } from "../agent/types";
import { money, prettyDate } from "../agent/format";
import { members, planFor, drugs } from "../data/knowledge";

export function MemberColumn({
  member,
  signals,
  onSelect,
}: {
  member: Member;
  signals: Signal[];
  onSelect: (id: MemberId) => void;
}) {
  const plan = planFor(member);

  return (
    <aside className="member-col">
      <p className="kicker">Sample chart</p>
      <div className="switcher" role="group" aria-label="Sample members">
        {members.map((item) => {
          const itemPlan = planFor(item);
          return (
            <button
              key={item.id}
              type="button"
              className={item.id === member.id ? "switch active" : "switch"}
              aria-pressed={item.id === member.id}
              data-testid={`member-${item.id}`}
              onClick={() => onSelect(item.id)}
            >
              <span className={`avatar avatar-${item.id}`} aria-hidden="true">
                {item.firstName[0]}
                {item.lastName[0]}
              </span>
              <span>
                <strong>
                  {item.firstName} {item.lastName}
                </strong>
                <small>{itemPlan.lob}</small>
              </span>
            </button>
          );
        })}
      </div>

      <section className="identity">
        <h2>
          {member.firstName} {member.lastName}
        </h2>
        <p>
          {member.memberNumber} · Born {prettyDate(member.dob)}
        </p>
        <p>
          {plan.name}
          <br />
          {plan.network}
        </p>
        <p>
          {member.pcp}
          <br />
          {member.clinic}
        </p>
      </section>

      <section>
        <h3>This year</h3>
        <ul className="accumulators">
          {member.accumulators.map((item) => {
            const room = Math.max(item.limit - item.met, 0);
            const width = item.limit > 0 ? Math.min(100, (item.met / item.limit) * 100) : 0;
            return (
              <li key={item.kind}>
                <div className="accum-label">
                  <span>{item.label}</span>
                  <span>{item.limit <= 0 ? "None" : `${money(item.met)} of ${money(item.limit)}`}</span>
                </div>
                {item.limit > 0 ? (
                  <div className="bar" aria-hidden="true">
                    <span style={{ width: `${width}%` }} />
                  </div>
                ) : null}
                {item.limit > 0 ? (
                  <small>{money(room)} left</small>
                ) : (
                  <small>{item.kind === "oop" ? "Covered services have no member cost" : "This plan has no deductible"}</small>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {signals.length > 0 ? (
        <section>
          <h3>Open items</h3>
          <ul className="signals">
            {signals.map((signal) => (
              <li key={signal.title} className={signal.tone}>
                <strong>{signal.title}</strong>
                <span>{signal.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h3>Plan highlights</h3>
        <dl className="highlights">
          {plan.highlights.map((item) => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <h3>Chart</h3>
        <ul className="chips">
          {member.conditions.map((condition) => (
            <li key={condition}>{condition}</li>
          ))}
        </ul>
        {member.medications.length > 0 ? (
          <ul className="meds">
            {member.medications.map((medication) => (
              <li key={medication.drugId}>
                <strong>{drugs[medication.drugId].name}</strong>
                <span>{medication.dose}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="quiet">No active medications. One drug is waiting on an exception.</p>
        )}
      </section>
    </aside>
  );
}
