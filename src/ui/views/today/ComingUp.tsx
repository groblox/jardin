// Jobs that are not due yet.
import { shortSpan } from './SeasonStrip.tsx';
import { TASK_LABEL, type Task } from '../../../core/planning/tasks.ts';
import { type PlanStep } from '../../../core/today/seasonstrip.ts';
import { fmtDate } from '../../../core/shared/util.ts';
import { PlantIcon } from '../../components/PlantIcon.tsx';

/** The next few jobs in the plan, for when nothing is due in the next two weeks. */
export function NextInPlan({ steps, onOpen }: { steps: PlanStep[]; onOpen: () => void }) {
  if (!steps.length) return null;
  return (
    <section className="section next-plan">
      <div className="section-head">
        <h3>Next in the plan</h3>
        <button className="link small" onClick={onOpen}>Full plan</button>
      </div>
      <ul className="coming-list hairline-list">
        {steps.map((st) => (
          <li key={`${st.date}|${st.kind}`}>
            <button className="link-row" onClick={onOpen} title="Open the plan">
              <PlantIcon id={st.plantIds[0]} />
              <span className="grow">{st.label}{st.count > 1 ? <span className="muted"> · {st.count} sq</span> : null}</span>
              <span className="next-when small"><span className="tabular">{fmtDate(st.date)}</span> <span className="muted">· {shortSpan(st.days)}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The next two weeks of scheduled jobs that aren't on the agenda yet, grouped by day. */
export function ComingUp({ tasks, onOpen }: { tasks: Task[]; onOpen: () => void }) {
  if (!tasks.length) return null;
  const byDay = new Map<string, Task[]>();
  for (const t of tasks) {
    if (!byDay.has(t.date)) byDay.set(t.date, []);
    byDay.get(t.date)!.push(t);
  }
  const body = [...byDay].map(([date, list]) => (
    <div key={date} className="coming-day">
      <div className="small coming-date">{fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
      <ul className="coming-list">
        {list.map((t) => (
          <li key={`${t.kind}|${t.bedId}|${t.plantId}`}>
            <button className="link-row" onClick={onOpen} title="Open the plan">
              <PlantIcon id={t.plantId} />
              <span className="grow">{t.kind === 'harvest' ? `Harvest opens: ${t.title.replace(/^Harvest /, '')}` : t.title}{t.plantingIds.length > 1 ? <span className="muted"> · {t.plantingIds.length} sq</span> : null}</span>
              <span className="muted small">{TASK_LABEL[t.kind]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  ));
  if (tasks.length > 2) {
    return (
      <details className="hairline-disclosure coming-up">
        <summary>
          <span>Coming up</span>
          <span className="muted small tabular">Next 2 weeks · {tasks.length} tasks</span>
        </summary>
        <div className="hd-body">{body}</div>
      </details>
    );
  }
  return (
    <section className="section coming-up">
      <div className="section-head"><h3>Coming up</h3></div>
      {body}
    </section>
  );
}
