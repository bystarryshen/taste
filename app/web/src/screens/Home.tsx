import { useEffect, useState } from 'react';
import { acuity, doneToday, streak, TEST_SIZE } from '../lib/progress';
import { listStudies, type Study } from '../lib/studies';
import { useCardUrl } from '../lib/useCard';
import { go } from '../lib/route';
import { useApp } from '../state';

export function StudyThumb({ study, onOpen, showTag = false }: { study: Study; onOpen: () => void; showTag?: boolean }) {
  const app = useApp();
  const url = useCardUrl(study);
  const first = study.notes.find((n) => n.trim()) ?? 'Untitled study';
  // A simulated demo publish only counts while demo mode is on.
  const published = Boolean(study.publishedAt) && (!study.publishedDemo || app.demo);
  return (
    <button className="thumb" onClick={onOpen} aria-label={`Open study: ${first}${published ? ' (published)' : ' (draft)'}`}>
      {url ? <img src={url} alt="" /> : <span className="thumb__ph" />}
      {showTag ? <span className={`pill${published ? '' : ' pill--draft'}`}>{published ? 'Published' : 'Draft'}</span> : null}
    </button>
  );
}

export function Home() {
  const app = useApp();
  const [studies, setStudies] = useState<Study[] | null>(null);
  useEffect(() => {
    listStudies().then(setStudies);
  }, []);
  const done = doneToday(app.progress);
  const days = streak(app.progress);
  const last = app.progress.history.filter((h) => h.counted).at(-1);
  const change =
    last && last.after !== last.before ? `${last.after > last.before ? 'Up' : 'Down'} from ${acuity(last.before)}` : last ? 'Holding steady' : 'Everyone starts here';

  return (
    <section className="screen screen--home">
      <div className="acuity">
        <p className="small">Your eye today</p>
        <div className="acuity__row">
          <p className="chart__row acuity__value" aria-label={`Acuity ${acuity(app.progress.level)}`}>
            {acuity(app.progress.level)}
          </p>
          <span className="small acuity__change">{change}</span>
        </div>
      </div>

      <div className="panel">
        <h2 className="title title--card">{done ? 'Done for today' : 'Today’s test'}</h2>
        <p>{done ? 'Come back tomorrow for ten new pairs.' : `${TEST_SIZE} pairs, about 3 minutes.`}</p>
        <div className="panel__row">
          <span className="small">{days > 0 ? `Streak: ${days} ${days === 1 ? 'day' : 'days'}` : 'Streak: start today'}</span>
          {done ? (
            <button className="st-btn" onClick={() => go('/test?practice')}>
              Practise
            </button>
          ) : (
            <button className="st-btn st-btn--primary" onClick={() => go('/test')}>
              Start
            </button>
          )}
        </div>
      </div>

      <div className="section-head">
        <h2 className="title title--section">Your studies</h2>
        {studies && studies.length > 0 ? (
          <a className="small link" href="#/studies">
            See all
          </a>
        ) : null}
      </div>
      {studies && studies.length === 0 ? <p>No studies yet. Take a photo of something you love and write down why.</p> : null}
      {studies && studies.length > 0 ? (
        <div className="grid grid--3">
          {studies.slice(0, 3).map((s) => (
            <StudyThumb key={s.id} study={s} onOpen={() => go(`/studio/${s.id}`)} />
          ))}
        </div>
      ) : null}
      <div className="actions">
        <button className="st-btn" onClick={() => go('/studio')}>
          Make a study
        </button>
      </div>
    </section>
  );
}
