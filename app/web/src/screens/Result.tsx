import { acuity, type TestRecord } from '../lib/progress';
import { go } from '../lib/route';
import { useApp } from '../state';

/** One plain sentence about the misses, e.g. "Spacing caught you twice." */
export function missLine(record: TestRecord): string {
  const missed = record.items.filter((i) => !i.right).map((i) => i.principle);
  if (missed.length === 0) return 'Every one right. A clean read.';
  const counts = new Map<string, number>();
  missed.forEach((p) => counts.set(p, (counts.get(p) ?? 0) + 1));
  const [top, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (n >= 2) return `${top} caught you ${n === 2 ? 'twice' : `${n} times`}.`;
  if (missed.length === 1) return `${top} caught you.`;
  const names = [...counts.keys()];
  return `You missed ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}.`;
}

export function Result() {
  const app = useApp();
  const record = app.progress.history[app.progress.history.length - 1];
  if (!record) {
    return (
      <section className="screen">
        <p>No test yet today.</p>
        <button className="st-btn st-btn--primary" onClick={() => go('/test')}>
          Take today’s test
        </button>
      </section>
    );
  }
  const now = acuity(record.after);
  const sub = !record.counted
    ? 'Practice round'
    : record.after > record.before
      ? `Up from ${acuity(record.before)}`
      : record.after < record.before
        ? `Down from ${acuity(record.before)}`
        : `Holding at ${now}`;

  return (
    <section className="screen screen--result">
      <div className="screen-top">
        <a className="small link" href="#/">
          Close
        </a>
      </div>
      <h1 className="result-chart" aria-label={`Your eye: ${now}. ${sub}.`}>
        <span className="chart__row result-chart__big st-focus-in" aria-hidden="true">
          {now}
        </span>
        <span className="chart__row result-chart__sub" aria-hidden="true">
          {sub}
        </span>
      </h1>
      <p className="center">
        {record.score} of {record.total} right. {missLine(record)}
        {!record.counted ? ' Practice rounds don’t change your number.' : ''}
      </p>
      <ul className="principles" aria-label="The principles you met today">
        {record.items.map((it, i) => (
          <li key={`${it.id}-${i}`}>
            <span>{it.principle}</span>
            <span className={it.right ? 'mark mark--right' : 'mark mark--missed'}>{it.right ? 'Right' : 'Missed'}</span>
          </li>
        ))}
      </ul>
      <div className="actions actions--stack actions--bottom">
        <button className="st-btn st-btn--primary" onClick={() => go('/studio')}>
          Make a taste study
        </button>
        <button className="st-btn" onClick={() => go('/')}>
          Done
        </button>
      </div>
    </section>
  );
}
