import { useEffect, useState } from 'react';
import { canvasToBlob, renderCard } from './card';
import type { Study } from './studies';

const cache = new Map<string, Promise<string>>();

/** Renders a study's card to an object URL (memoised per study version). */
export function cardUrl(study: Study): Promise<string> {
  const key = `${study.id}:${study.updatedAt}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const bmp = await createImageBitmap(study.image);
      const canvas = document.createElement('canvas');
      await renderCard(canvas, { image: bmp, palette: study.palette, notes: study.notes, number: study.number ?? 1, date: new Date(study.createdAt) });
      bmp.close();
      return URL.createObjectURL(await canvasToBlob(canvas, 'image/jpeg', 0.85));
    })();
    cache.set(key, p);
  }
  return p;
}

export function useCardUrl(study: Study | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (study) cardUrl(study).then((u) => alive && setUrl(u)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [study]);
  return url;
}
