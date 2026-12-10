import { useEffect, useState } from 'react';
import type { StBoard } from '../../../shared/types';
import { PIN_LIMITS } from '../../../shared/types';
import { ApiError, allBoards, findStudiesBoard, pinUrl, STUDIES_BOARD, STUDIES_BOARD_DESCRIPTION } from '../api/pinterest';
import { Spinner } from '../components/ui';
import { PINTEREST_TRIAL } from '../config';
import { blobToBase64, canvasToBlob } from '../lib/card';
import { go } from '../lib/route';
import { useApp } from '../state';

const NEW_BOARD = '__new__';
/** PRD 6.3: we cap the description at 500 characters, though Pinterest allows 800. */
const DESCRIPTION_MAX = 500;
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

/** PRD F6 error wording. The study is always kept on the device. */
function publishError(err: unknown): { text: string; reconnect: boolean } {
  if (err instanceof ApiError) {
    if (err.needsReconnect) return { text: 'Your Pinterest connection has ended.', reconnect: true };
    if (err.code === 'rate_limited') return { text: 'Pinterest’s daily limit is reached. Try again tomorrow.', reconnect: false };
    if (err.code === 'access_denied') return { text: 'Pinterest didn’t allow this just now. Your study is safe on this device.', reconnect: false };
    if (err.code === 'bad_request' && !err.message.startsWith('Pinterest')) return { text: err.message, reconnect: false };
  }
  return { text: 'Couldn’t reach Pinterest. Your study is safe. Try again.', reconnect: false };
}

function Field({ label, value, max, rows, required, onChange, disabled, placeholder, type }: {
  label: string;
  value: string;
  max?: number;
  rows?: number;
  required?: boolean;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="field field--stack">
      <span className="small field__label">
        {label}
        {max ? (
          <span className="field__max" aria-hidden="true">
            {value.length}/{max}
          </span>
        ) : null}
      </span>
      {rows ? (
        <textarea rows={rows} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} disabled={disabled} required={required} placeholder={placeholder} />
      ) : (
        <input type={type ?? 'text'} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} disabled={disabled} required={required} placeholder={placeholder} />
      )}
    </label>
  );
}

export function PublishSheet({
  card,
  notes,
  publishedAt,
  origin,
  studyId,
  onClose,
  onSaveBeforeConnect,
  onPublished,
}: {
  card: HTMLCanvasElement;
  notes: string[];
  publishedAt: number | null;
  origin: 'own' | 'sample';
  studyId: string;
  onClose: () => void;
  onSaveBeforeConnect: () => Promise<unknown>;
  onPublished: () => Promise<void> | void;
}) {
  const app = useApp();
  const api = app.api;
  const [boards, setBoards] = useState<StBoard[] | null>(null);
  const [boardId, setBoardId] = useState<string>(NEW_BOARD);
  const [title, setTitle] = useState(() => cut(`Taste study: ${(notes[0] ?? '').replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase())}`, PIN_LIMITS.title));
  const [description, setDescription] = useState(() => cut(notes.join('\n'), DESCRIPTION_MAX));
  const [altText, setAltText] = useState(() =>
    cut(`Taste study card: a photo with its five-colour palette and ${['no notes', 'one note', 'two notes', 'three notes'][notes.length] ?? 'notes'}. ${notes.join(' ')}`, PIN_LIMITS.altText),
  );
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reconnect: boolean } | null>(null);

  // The board list is fetched each time the sheet opens (PRD F6), and not kept.
  useEffect(() => {
    if (!api) return;
    let alive = true;
    allBoards(api)
      .then((list) => {
        if (!alive) return;
        setBoards(list.filter((b) => b.privacy !== 'SECRET'));
        setBoardId(findStudiesBoard(list)?.id ?? NEW_BOARD);
      })
      .catch((err) => {
        if (!alive) return;
        setBoards([]);
        setError(publishError(err));
      });
    return () => {
      alive = false;
    };
  }, [api]);

  const connect = () => onSaveBeforeConnect().finally(() => app.connect(`#/studio/${studyId}?publish`));
  const sampleBlocked = origin === 'sample' && api?.kind === 'live';
  const linkValid = !link.trim() || /^https?:\/\/\S+$/i.test(link.trim());
  const studiesMissing = boards !== null && !findStudiesBoard(boards);

  const publish = async () => {
    if (!api) return;
    setError(null);
    if (!title.trim()) return setError({ text: 'Give the Pin a title.', reconnect: false });
    if (!altText.trim()) return setError({ text: 'Add alt text, so people using screen readers know what the image shows.', reconnect: false });
    if (!linkValid) return setError({ text: 'The link must be a full web address, starting with https://', reconnect: false });
    if (publishedAt && !window.confirm(`You published this study on ${new Date(publishedAt).toLocaleDateString()}. Publish it again?`)) return;
    setBusy(true);
    try {
      let board = boards?.find((b) => b.id === boardId);
      if (boardId === NEW_BOARD) board = await api.createBoard(STUDIES_BOARD, STUDIES_BOARD_DESCRIPTION);
      if (!board) throw new Error('Choose a board.');
      const data = await blobToBase64(await canvasToBlob(card, 'image/png'));
      const pin = await api.createPin({
        boardId: board.id,
        title: title.trim(),
        description: description.trim(),
        altText: altText.trim(),
        link: link.trim() || null,
        image: { contentType: 'image/png', data },
      });
      await onPublished();
      app.showToast(
        api.kind === 'live'
          ? { text: `Published to ${board.name}.`, action: { label: 'View on Pinterest', href: pinUrl(pin.id) } }
          : { text: `Published to ${board.name} (demo). Nothing was sent to Pinterest.` },
      );
      onClose();
      go('/studies');
    } catch (err) {
      setError(publishError(err));
    } finally {
      setBusy(false);
    }
  };

  if (!api) {
    return (
      <div className="publish">
        <h2 className="title" id="publish-h">
          Connect Pinterest
        </h2>
        <p>Pinterest will ask you to let Taste see your boards and publish the studies you choose. We never read other people’s Pins.</p>
        <div className="actions actions--stack">
          <button className="st-btn st-btn--primary" onClick={connect} data-autofocus>
            Connect Pinterest
          </button>
          <button className="st-btn" onClick={onClose}>
            Not now
          </button>
        </div>
        <p className="small muted">Taste is not affiliated with or endorsed by Pinterest.</p>
      </div>
    );
  }

  return (
    <div className="publish">
      <div className="publish__head">
        <h2 className="title" id="publish-h">
          Publish to Pinterest
        </h2>
        {app.demo ? <span className="tag tag--demo">Demo</span> : null}
      </div>

      <fieldset className="boards" disabled={busy}>
        <legend className="small field__label">Board</legend>
        {boards === null ? (
          <Spinner label="Loading your boards" />
        ) : (
          <>
            {studiesMissing ? (
              <label className="radio">
                <input type="radio" name="board" checked={boardId === NEW_BOARD} onChange={() => setBoardId(NEW_BOARD)} />
                <span>{STUDIES_BOARD}</span>
              </label>
            ) : null}
            {boards.map((b) => (
              <label key={b.id} className="radio">
                <input type="radio" name="board" checked={boardId === b.id} onChange={() => setBoardId(b.id)} />
                <span>{b.name}</span>
              </label>
            ))}
            {studiesMissing && boardId === NEW_BOARD ? <p className="small">We’ll create a public board called {STUDIES_BOARD}.</p> : null}
          </>
        )}
      </fieldset>

      <Field label="Title" value={title} max={PIN_LIMITS.title} onChange={setTitle} disabled={busy} />
      <Field label="Description" value={description} max={DESCRIPTION_MAX} rows={3} onChange={setDescription} disabled={busy} />
      <Field label="Alt text (required)" value={altText} max={PIN_LIMITS.altText} rows={3} onChange={setAltText} disabled={busy} required />
      <Field label="Link (optional)" value={link} type="url" placeholder="https://" onChange={setLink} disabled={busy} />

      {app.demo ? (
        <p className="small note">Demo mode: nothing is sent to Pinterest.</p>
      ) : PINTEREST_TRIAL ? (
        <p className="small note">While Taste is in Pinterest’s trial, Pins you publish are visible only to you.</p>
      ) : null}
      {sampleBlocked ? <p className="error">This study uses a sample photo, so it can’t be published. Make a study from a photo you took.</p> : null}
      {error ? (
        <div className="error" role="alert">
          <p>{error.text}</p>
          {error.reconnect ? (
            <button className="st-btn" onClick={connect}>
              Reconnect Pinterest
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="actions actions--stack">
        <button className="st-btn st-btn--primary" onClick={publish} disabled={busy || boards === null || sampleBlocked}>
          {busy ? 'Publishing…' : 'Publish to Pinterest'}
        </button>
        <button className="st-btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  );
}
