import { useCallback, useEffect, useMemo, useState } from 'react';
import { Artboard, Sheet } from '../components/ui';
import { pairsForDay } from '../lib/drills';
import { localDate, recordTest, type TestItemResult } from '../lib/progress';
import { go } from '../lib/route';
import { useApp } from '../state';

const word = (n: 1 | 2) => (n === 1 ? 'one' : 'two');
const WIDE = '(min-width: 720px)';

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * The core screen. Phones: like a phoropter, flip between lens one and lens two (you must see both before choosing).
 * Wide screens: the two layouts side by side.
 */
export function Drill() {
  const app = useApp();
  const wide = useWide();
  const practice = location.hash.includes('practice');
  const pairs = useMemo(() => pairsForDay(localDate(), practice ? `practice-${Date.now()}` : ''), [practice]);
  const [index, setIndex] = useState(0);
  const [showing, setShowing] = useState<1 | 2>(1);
  const [seen, setSeen] = useState<Set<1 | 2>>(() => new Set([1]));
  const [picked, setPicked] = useState<1 | 2 | null>(null);
  const [results, setResults] = useState<TestItemResult[]>([]);
  const pair = pairs[index];
  const seenBoth = wide || seen.size === 2;

  const show = useCallback((n: 1 | 2) => {
    setShowing(n);
    setSeen((s) => (s.has(n) ? s : new Set([...s, n])));
  }, []);

  const choose = useCallback(
    (c: 1 | 2) => {
      if (picked || !pair || !seenBoth) return;
      setPicked(c);
      setShowing(pair.better);
      setResults((r) => [...r, { id: pair.id, principle: pair.principle, right: c === pair.better }]);
    },
    [picked, pair, seenBoth],
  );

  const next = useCallback(() => {
    if (!picked) return;
    if (index + 1 < pairs.length) {
      setIndex(index + 1);
      setPicked(null);
      setShowing(1);
      setSeen(new Set([1]));
      return;
    }
    const { progress } = recordTest(app.progress, results);
    app.setProgress(progress);
    go('/result');
  }, [picked, index, pairs.length, results, app]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (!picked && (e.key === '1' || e.key === '2')) {
        const n: 1 | 2 = e.key === '1' ? 1 : 2;
        // Until both layouts have been seen, 1 and 2 flip; after that they choose.
        if (seenBoth) choose(n);
        else show(n);
      } else if (!picked && !wide && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) show(showing === 1 ? 2 : 1);
      else if (picked && e.key === 'Enter') {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picked, choose, next, show, showing, seenBoth, wide]);

  if (!pair) return null;
  const last = index + 1 === pairs.length;
  const other: 1 | 2 = showing === 1 ? 2 : 1;

  return (
    <section className={`screen screen--drill${wide ? ' is-wide' : ''}`}>
      <div className="screen-top">
        <a className="small link" href="#/">
          Close
        </a>
        <span className="small" aria-live="polite">
          {practice ? 'Practice: ' : ''}
          {index + 1} of {pairs.length}
        </span>
      </div>
      <h1 className="chart__row drill-q">{wide ? 'Which is better' : 'One or two'}</h1>

      {wide ? (
        <div className="pair-wide">
          {([1, 2] as const).map((n) => (
            <button
              key={`${pair.id}-${n}`}
              className={`frame frame--${word(n)} frame--button${picked === n ? ' is-picked' : ''}`}
              onClick={() => choose(n)}
              disabled={picked !== null}
              aria-label={`Choose ${word(n)}`}
            >
              <Artboard option={pair.options[n - 1]} label={`Layout ${word(n)} of this pair`} />
              <span className="frame__tag">
                <span>{n === 1 ? 'One' : 'Two'}</span>
                <b className="chart__row">{n}</b>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className={`frame frame--${word(showing)}`}>
            <Artboard key={`${pair.id}-${showing}`} option={pair.options[showing - 1]} label={`Layout ${word(showing)} of this pair`} />
          </div>
          <div className="flip" role="group" aria-label="Flip between the two layouts">
            <button className={`lensbtn lensbtn--one${showing === 1 ? ' is-on' : ''}`} aria-pressed={showing === 1} aria-label="Show layout one" onClick={() => show(1)}>
              1
            </button>
            <p className="small flip__label" aria-live="polite">
              Showing {word(showing)}. Tap {other} to flip.
            </p>
            <button className={`lensbtn lensbtn--two${showing === 2 ? ' is-on' : ''}`} aria-pressed={showing === 2} aria-label="Show layout two" onClick={() => show(2)}>
              2
            </button>
          </div>
        </>
      )}

      <div className="drill-choose">
        <button className="st-btn st-btn--one" onClick={() => choose(1)} disabled={picked !== null || !seenBoth}>
          Choose one
        </button>
        <button className="st-btn st-btn--two" onClick={() => choose(2)} disabled={picked !== null || !seenBoth}>
          Choose two
        </button>
      </div>
      <p className="small muted center hint">
        {!seenBoth ? 'Look at both before you choose.' : wide ? 'Keyboard: 1 or 2 chooses, Enter goes on.' : 'Keyboard: arrows flip, 1 or 2 chooses, Enter goes on.'}
      </p>

      <Sheet open={picked !== null} labelledBy="verdict-principle">
        <div className="verdict">
          <span className={`verdict__badge verdict__badge--${word(pair.better)} chart__row`}>{word(pair.better).toUpperCase()}</span>
          <p className="small verdict__you">
            You picked {picked ? word(picked) : ''}.{' '}
            {picked === pair.better ? 'Your eye was right.' : `The stronger one is ${word(pair.better)}.`}
          </p>
          <h2 className="title" id="verdict-principle">
            {pair.principle}
          </h2>
          <p className="verdict__why">{pair.why}</p>
          <button className="st-btn st-btn--primary st-btn--full" onClick={next} data-autofocus>
            {last ? 'See your result' : 'Next pair'}
          </button>
        </div>
      </Sheet>
    </section>
  );
}
