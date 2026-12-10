import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { SAMPLE_PHOTOS } from '../api/demo';
import { asset } from '../config';
import { canvasToBlob, cropToStudy, loadImage, renderCard, STUDY_IMAGE, type CardLayoutReport } from '../lib/card';
import { extractPalette, largestRemainder, resample, type PaletteEntry } from '../lib/palette';
import { go } from '../lib/route';
import { deleteStudy, getStudy, newStudyId, nextStudyNumber, saveStudy, type Study } from '../lib/studies';
import { PublishSheet } from './PublishSheet';
import { Sheet } from '../components/ui';
import { useApp } from '../state';

const NOTE_MAX = 90;
const PLACEHOLDERS = ['One warm object against cool stone.', 'The shadow is a second shape.', 'Two-thirds empty space, still balanced.'];
const RATIO = STUDY_IMAGE.w / STUDY_IMAGE.h;
const STEP_TITLES = ['Add an image', 'Frame it', 'What works here?', 'Preview'];

interface Source {
  img: HTMLImageElement | ImageBitmap;
  w: number;
  h: number;
}

function baseSize(s: Source) {
  let sw = s.w;
  let sh = s.w / RATIO;
  if (sh > s.h) {
    sh = s.h;
    sw = s.h * RATIO;
  }
  return { sw, sh };
}

function drawTo(canvas: HTMLCanvasElement | null, src: HTMLCanvasElement) {
  if (!canvas) return;
  const w = canvas.clientWidth || 320;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round((w / RATIO) * dpr);
  canvas.getContext('2d')!.drawImage(src, 0, 0, canvas.width, canvas.height);
}

export function Studio({ studyId }: { studyId: string | null }) {
  const app = useApp();
  const [step, setStep] = useState(1);
  const [origin, setOrigin] = useState<'own' | 'sample'>('own');
  const [rights, setRights] = useState(false);
  const [sourceLabel, setSourceLabel] = useState('');
  const [id, setId] = useState<string>(() => studyId ?? newStudyId());
  const [createdAt, setCreatedAt] = useState<number>(() => Date.now());
  const [publishedAt, setPublishedAt] = useState<number | null>(null);
  const [number, setNumber] = useState<number | null>(null);
  const [publishedDemo, setPublishedDemo] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState({ x: 0.5, y: 0.5 });
  const [crop, setCrop] = useState<HTMLCanvasElement | null>(null);
  const [palette, setPalette] = useState<PaletteEntry[]>([]);
  const [paletteEdited, setPaletteEdited] = useState(false);
  const [picking, setPicking] = useState<number | null>(null);
  const [notes, setNotes] = useState<string[]>(['', '', '']);
  const [error, setError] = useState<string | null>(null);
  const [layout, setLayout] = useState<CardLayoutReport | null>(null);
  const [card, setCard] = useState<HTMLCanvasElement | null>(null);

  const viewRef = useRef<HTMLCanvasElement>(null);
  const pickRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const drag = useRef<{ pointers: Map<number, { x: number; y: number }>; pinch: number | null }>({ pointers: new Map(), pinch: null });

  // Move focus to the step heading when the step changes (for keyboard and screen-reader users).
  useEffect(() => {
    headingRef.current?.focus();
    window.scrollTo(0, 0);
  }, [step]);

  useEffect(() => {
    if (!studyId) nextStudyNumber().then(setNumber).catch(() => setNumber(1));
  }, [studyId]);

  // Open an existing draft at the notes step.
  useEffect(() => {
    if (!studyId) return;
    let alive = true;
    getStudy(studyId)
      .then(async (s) => {
        if (!alive) return;
        if (!s) {
          setError('That study isn’t on this device any more.');
          return;
        }
        const bmp = await createImageBitmap(s.image);
        setId(s.id);
        setCreatedAt(s.createdAt);
        setPublishedAt(s.publishedAt);
        setNumber(s.number ?? 1);
        setPublishedDemo(Boolean(s.publishedDemo));
        setSource({ img: bmp, w: bmp.width, h: bmp.height });
        setPalette(s.palette);
        setPaletteEdited(true);
        setNotes([...s.notes, '', '', ''].slice(0, 3));
        setOrigin(s.origin ?? 'own');
        setRights(true);
        const reopen = location.hash.includes('publish');
        setStep(reopen ? 4 : 3);
        if (reopen) setPublishOpen(true);
      })
      .catch(() => setError('That study could not be opened.'));
    return () => {
      alive = false;
    };
  }, [studyId]);

  const openImage = useCallback(async (src: string, kind: 'own' | 'sample', label: string, revoke = false) => {
    try {
      setError(null);
      const img = await loadImage(src);
      if (revoke) URL.revokeObjectURL(src);
      setSource({ img, w: img.naturalWidth, h: img.naturalHeight });
      setOrigin(kind);
      setRights(false);
      setSourceLabel(label);
      setZoom(1);
      setCenter({ x: 0.5, y: 0.5 });
      setPaletteEdited(false);
      if (img.naturalWidth < 500 || img.naturalHeight < 420) {
        setError('This image is small, so the study may look soft. A larger one works better.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That image could not be opened.');
    }
  }, []);

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|avif|gif)$/i.test(file.name)) {
      setError('Choose a photo or image file, such as a JPEG or PNG.');
      return;
    }
    openImage(URL.createObjectURL(file), 'own', file.name, true);
  };

  // Crop whenever the framing changes.
  useEffect(() => {
    if (!source) return;
    const c = cropToStudy(source.img, zoom, center.x, center.y);
    setCrop(c);
  }, [source, zoom, center]);

  useEffect(() => {
    if (!crop) return;
    drawTo(viewRef.current, crop);
    drawTo(pickRef.current, crop);
    if (paletteEdited) return;
    const t = window.setTimeout(() => setPalette(extractPalette(crop, STUDY_IMAGE.w, STUDY_IMAGE.h)), 150);
    return () => window.clearTimeout(t);
  }, [crop, paletteEdited, step, picking]);

  useEffect(() => {
    const on = () => {
      if (crop) {
        drawTo(viewRef.current, crop);
        drawTo(pickRef.current, crop);
      }
    };
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [crop]);

  // Render the card (the Pin image).
  useEffect(() => {
    if (!crop || palette.length === 0) return;
    let alive = true;
    const t = window.setTimeout(async () => {
      const canvas = document.createElement('canvas');
      const report = await renderCard(canvas, { image: crop, palette, notes, number: number ?? 1, date: new Date(createdAt) });
      if (!alive) return;
      setCard(canvas);
      setLayout(report);
      setPreview(canvas.toDataURL('image/jpeg', 0.85));
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [crop, palette, notes, number, createdAt]);

  // Autosave the draft on this device.
  const save = useCallback(
    async (extra?: Partial<Study>) => {
      if (!crop || palette.length === 0) return null;
      const study: Study = {
        id,
        createdAt,
        updatedAt: Date.now(),
        image: await canvasToBlob(crop, 'image/jpeg', 0.9),
        palette,
        notes: notes.map((n) => n.trim()),
        publishedAt,
        publishedDemo,
        origin,
        number: number ?? 1,
        ...extra,
      };
      await saveStudy(study);
      return study;
    },
    [id, createdAt, crop, palette, notes, publishedAt, publishedDemo, origin, number],
  );

  useEffect(() => {
    if (!crop || palette.length === 0 || (origin === 'own' && !rights)) return;
    const t = window.setTimeout(() => save().catch(() => setError('This study could not be saved on this device.')), 800);
    return () => window.clearTimeout(t);
  }, [crop, palette, notes, save, origin, rights]);

  // Framing: drag, wheel and pinch.
  const clampCenter = useCallback(
    (x: number, y: number, z: number) => {
      if (!source) return { x, y };
      const { sw, sh } = baseSize(source);
      const hw = sw / z / 2 / source.w;
      const hh = sh / z / 2 / source.h;
      return { x: Math.min(1 - hw, Math.max(hw, x)), y: Math.min(1 - hh, Math.max(hh, y)) };
    },
    [source],
  );

  useEffect(() => {
    setCenter((c) => clampCenter(c.x, c.y, zoom));
  }, [zoom, clampCenter]);

  const onPointerDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!source) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    const prev = d.pointers.get(e.pointerId);
    if (!prev || !source) return;
    d.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (d.pointers.size === 2) {
      const [a, b] = [...d.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (d.pinch) setZoom((z) => Math.min(4, Math.max(1, z * (dist / d.pinch!))));
      d.pinch = dist;
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const { sw, sh } = baseSize(source);
    const dx = (((e.clientX - prev.x) / rect.width) * (sw / zoom)) / source.w;
    const dy = (((e.clientY - prev.y) / rect.height) * (sh / zoom)) / source.h;
    setCenter((c) => clampCenter(c.x - dx, c.y - dy, zoom));
  };
  const onPointerUp = (e: RPointerEvent<HTMLCanvasElement>) => {
    drag.current.pointers.delete(e.pointerId);
    if (drag.current.pointers.size < 2) drag.current.pinch = null;
  };
  // Wheel zoom needs a non-passive listener so the page doesn't scroll at the same time.
  useEffect(() => {
    const el = viewRef.current;
    if (!el || step !== 2) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.min(4, Math.max(1, z * Math.exp(-e.deltaY * 0.0025))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [step, source]);
  const nudge = (key: string) => {
    const step = 0.02 / zoom;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = moves[key];
    if (m) setCenter((c) => clampCenter(c.x + m[0], c.y + m[1], zoom));
  };

  // Eyedropper: tap the image to replace the chosen palette colour.
  const onPick = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (picking === null || !crop) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    setPalette((p) => resample(crop, STUDY_IMAGE.w, STUDY_IMAGE.h, p, picking, x, y));
    setPaletteEdited(true);
    setPicking(null);
  };

  const download = async () => {
    if (!card) return;
    await save();
    const blob = await canvasToBlob(card, 'image/png');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `taste-study-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const remove = async () => {
    if (!window.confirm('Delete this study from this device? Anything already published to Pinterest stays there.')) return;
    await deleteStudy(id);
    go('/studies');
  };

  const filledNotes = notes.filter((n) => n.trim()).length;
  const pct = largestRemainder(palette.map((p) => p.share), 100);
  const back = () => (step > 1 ? setStep(step - 1) : go('/'));
  const canGo = (s: number) => s === 1 || (s >= 2 && Boolean(source) && (origin === 'sample' || rights) && (s < 4 || filledNotes > 0));

  return (
    <section className="screen screen--studio">
      <div className="screen-top">
        <button className="link-btn small" onClick={back}>
          {step > 1 ? 'Back' : 'Close'}
        </button>
        <span className="small">Step {step} of 4</span>
      </div>
      <div className="progress" aria-hidden="true">
        {[1, 2, 3, 4].map((s) => (
          <i key={s} className={s <= step ? 'is-on' : ''} />
        ))}
      </div>
      <h1 className="title title--step" tabIndex={-1} ref={headingRef}>
        {STEP_TITLES[step - 1]}
      </h1>

      {step === 1 ? (
        <div className="step">
          <p>Use a photo you took or a design you made.</p>
          <input ref={fileRef} type="file" accept="image/*" className="visually-hidden" id="study-file" onChange={(e) => onFile(e.target.files?.[0])} />
          <div className="actions actions--stack">
            <label htmlFor="study-file" className="st-btn st-btn--primary" tabIndex={0} role="button" onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), fileRef.current?.click())}>
              {source ? 'Choose another image' : 'Choose an image'}
            </label>
          </div>

          {source ? (
            <div className="chosen">
              <canvas ref={pickRef} className="chosen__img" style={{ aspectRatio: `${STUDY_IMAGE.w} / ${STUDY_IMAGE.h}` }} aria-hidden="true" />
              <div className="chosen__body">
                <p className="small chosen__name">{origin === 'sample' ? 'Sample photo' : sourceLabel || 'Your image'}</p>
                {origin === 'own' ? (
                  <label className="tick">
                    <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
                    <span>I took this photo or made this design, and I have the right to publish it.</span>
                  </label>
                ) : (
                  <p className="small">Sample photos are only for trying the demo. They can’t be published to Pinterest.</p>
                )}
              </div>
            </div>
          ) : null}

          {app.demo ? (
            <>
              <p className="small">Trying the demo? Start from a sample photo:</p>
              <div className="samples">
                {SAMPLE_PHOTOS.map((p) => (
                  <button key={p.file} className="samples__item" onClick={() => openImage(asset(p.file), 'sample', p.alt)} aria-label={`Use sample photo: ${p.alt}`}>
                    <img src={asset(p.file)} alt="" loading="lazy" />
                  </button>
                ))}
              </div>
            </>
          ) : null}
          <p className="small muted">There’s no import from Pinterest or from web links. Your image stays on this device until you publish.</p>
          <div className="actions actions--bottom">
            <button className="st-btn st-btn--primary st-btn--full" disabled={!source || (origin === 'own' && !rights)} onClick={() => setStep(2)}>
              Next
            </button>
          </div>
          {source && origin === 'own' && !rights ? <p className="small muted center">Tick the box to continue.</p> : null}
        </div>
      ) : null}

      {step === 2 ? (
        <div className="step">
          <p>Drag to move the image. Scroll or pinch to zoom.</p>
          <div className="crop">
            <canvas
              ref={viewRef}
              className="crop__view"
              style={{ aspectRatio: `${STUDY_IMAGE.w} / ${STUDY_IMAGE.h}` }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key.startsWith('Arrow')) {
                  e.preventDefault();
                  nudge(e.key);
                }
              }}
              role="img"
              aria-label="Your crop. Drag to move, scroll to zoom, or use the arrow keys."
            />
            <span className="crop__thirds" aria-hidden="true" />
          </div>
          <label className="range">
            <span className="small">Zoom</span>
            <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
          </label>
          <div className="actions actions--bottom">
            <button className="st-btn st-btn--primary st-btn--full" onClick={() => setStep(3)}>
              Next
            </button>
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="step">
          {picking !== null ? (
            <div className="pick">
              <p>Tap the image to pick colour {picking + 1}.</p>
              <canvas ref={pickRef} className="pick__view" style={{ aspectRatio: `${STUDY_IMAGE.w} / ${STUDY_IMAGE.h}` }} onPointerDown={onPick} role="img" aria-label="Your image. Tap to pick a colour." />
              <button className="link-btn" onClick={() => setPicking(null)}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="study-top">
              <canvas ref={pickRef} className="study-top__img" style={{ aspectRatio: `${STUDY_IMAGE.w} / ${STUDY_IMAGE.h}` }} aria-hidden="true" />
              <div>
                <p className="small">Palette, pulled from your image. Tap one to change it.</p>
                <div className="chips">
                  {palette.map((p, i) => (
                    <button key={i} className="chip" onClick={() => setPicking(i)} aria-label={`Colour ${i + 1}, ${p.hex}, ${pct[i]}% of the image. Pick a different colour`}>
                      <span className="chip__sw" style={{ background: p.hex }} />
                      <span className="chip__hex">{p.hex}</span>
                      <span className="chip__share">{pct[i]}%</span>
                    </button>
                  ))}
                </div>
                {paletteEdited && !studyId ? (
                  <button className="link-btn small" onClick={() => setPaletteEdited(false)}>
                    Reset to the image’s colours
                  </button>
                ) : null}
              </div>
            </div>
          )}

          <fieldset className="notes">
            <legend className="small">Three short notes on why it works</legend>
            {notes.map((n, i) => (
              <label key={i} className="field">
                <span className="visually-hidden">Note {i + 1}</span>
                <textarea
                  rows={2}
                  maxLength={NOTE_MAX}
                  value={n}
                  placeholder={PLACEHOLDERS[i]}
                  onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\s*\n+\s*/g, ' ');
                    setNotes((all) => all.map((x, k) => (k === i ? v : x)));
                  }}
                />
                <span className="field__count small" aria-hidden="true">
                  {n ? `${n.length}/${NOTE_MAX}` : `Note ${i + 1}`}
                </span>
              </label>
            ))}
          </fieldset>
          {layout && !layout.fits ? <p className="error">The notes don’t fit on the card. Shorten one of them.</p> : null}
          <div className="actions actions--bottom">
            <button className="st-btn st-btn--primary st-btn--full" disabled={!canGo(4)} onClick={() => setStep(4)}>
              Preview study
            </button>
          </div>
          {!canGo(4) ? <p className="small muted center">Write at least one note to continue.</p> : null}
        </div>
      ) : null}

      {step === 4 ? (
        <div className="step preview">
          {preview ? <img className="preview__card" src={preview} alt="Your taste study card" /> : <span className="preview__card preview__card--empty" />}
          {publishedAt && (!publishedDemo || app.demo) ? (
            <p className="small center">
              Published · {new Date(publishedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
              {publishedDemo ? ' (demo)' : ''}
            </p>
          ) : null}
          {layout && !layout.fits ? <p className="error">The notes don’t fit on the card. Shorten one of them.</p> : null}
          <div className="actions actions--stack actions--bottom">
            <button className="st-btn st-btn--primary" disabled={!card} onClick={() => setPublishOpen(true)}>
              Publish to Pinterest
            </button>
            <button className="st-btn" disabled={!card} onClick={download}>
              Download PNG
            </button>
          </div>
        </div>
      ) : null}

      <Sheet open={publishOpen && Boolean(card)} onClose={() => setPublishOpen(false)} labelledBy="publish-h">
        {card ? (
          <PublishSheet
            card={card}
            notes={notes.map((n) => n.trim()).filter(Boolean)}
            publishedAt={publishedDemo && !app.demo ? null : publishedAt}
            origin={origin}
            studyId={id}
            onClose={() => setPublishOpen(false)}
            onSaveBeforeConnect={() => save()}
            onPublished={async () => {
              const at = Date.now();
              setPublishedAt(at);
              setPublishedDemo(app.demo);
              await save({ publishedAt: at, publishedDemo: app.demo });
            }}
          />
        ) : null}
      </Sheet>

      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}

      {studyId && step >= 3 ? (
        <button className="link-btn small danger" onClick={remove}>
          Delete this study from this device
        </button>
      ) : null}
    </section>
  );
}
