// Demo mode: canned Pinterest answers, so the app can be explored without an account.
// "Published" studies live in memory for this visit only. Nothing is sent anywhere.

import type { StBoard, StCreatePin, StPage, StPin, StUser } from '../../../shared/types';
import { asset } from '../config';
import { cropToStudy, canvasToBlob, loadImage, renderCard, STUDY_IMAGE } from '../lib/card';
import { extractPalette } from '../lib/palette';
import type { PinterestApi } from './pinterest';
import { STUDIES_BOARD, STUDIES_BOARD_DESCRIPTION } from './pinterest';

export interface SamplePhoto {
  file: string;
  alt: string;
}

/** Original photos generated for Taste (not from Pinterest). Used by demo studies and "Use a sample photo". */
export const SAMPLE_PHOTOS: SamplePhoto[] = [
  { file: 'samples/light-1.jpg', alt: 'Sunlight through a ribbed glass vase making light patterns on a white table' },
  { file: 'samples/interiors-2.jpg', alt: 'A matte ceramic bowl on a travertine side table in soft window light' },
  { file: 'samples/colour-2.jpg', alt: 'A tomato red chair on a butter yellow floor against a cream wall' },
  { file: 'samples/light-2.jpg', alt: 'Long late-afternoon shadows across curved plaster stairs' },
  { file: 'samples/interiors-1.jpg', alt: 'An oak stool and a dried branch in a stoneware jug against a limewashed wall' },
  { file: 'samples/colour-1.jpg', alt: 'A cobalt blue door in a whitewashed wall in bright sun' },
  { file: 'samples/colour-3.jpg', alt: 'Olives, pink grapefruit halves and a green glass bottle on linen' },
  { file: 'samples/light-3.jpg', alt: 'A dusk sky fading from apricot to lavender over a calm sea' },
  { file: 'samples/interiors-5.jpg', alt: 'A sage green armchair beside a tall window' },
  { file: 'samples/type-3.jpg', alt: 'A hand-bound zine with pink and teal printed shapes on grey paper' },
  { file: 'samples/light-4.jpg', alt: 'Light reflecting on rippled water, deep teal and gold' },
  { file: 'samples/type-4.jpg', alt: 'Torn paper shapes in blue, red and cream' },
];

const DEMO_STUDIES: { photo: number; title: string; notes: string[] }[] = [
  { photo: 0, title: 'Light as a second object', notes: ['The light makes a second object on the table.', 'Ribs turn one shadow into many lines.', 'Almost no colour, so the shapes do the work.'] },
  { photo: 1, title: 'One rough thing on smooth stone', notes: ['One rough bowl against smooth stone.', 'Every colour sits between sand and cream.', 'The empty half of the frame keeps it calm.'] },
  { photo: 2, title: 'Two warm colours', notes: ['Two warm colours, one cool shadow.', 'The chair is the only line in the frame.', 'Flat light keeps the colours pure.'] },
  { photo: 3, title: 'The shadow is a shape', notes: ['The shadow is a second shape.', 'Peach light, grey shadow: warm against cool.', 'The curve leads your eye up and out.'] },
];

const USER: StUser = { username: 'demo.eye', profileImage: null, accountType: 'BUSINESS', boardCount: 4, pinCount: 4 };

const boards: StBoard[] = [
  { id: '9001', name: STUDIES_BOARD, description: STUDIES_BOARD_DESCRIPTION, privacy: 'PUBLIC', pinCount: DEMO_STUDIES.length },
  { id: '9002', name: 'Rooms with good light', description: '', privacy: 'PUBLIC', pinCount: 38 },
  { id: '9003', name: 'Colour I keep coming back to', description: '', privacy: 'PUBLIC', pinCount: 52 },
  { id: '9004', name: 'Type and print', description: '', privacy: 'SECRET', pinCount: 17 },
];

const published = new Map<string, StPin[]>();
let demoStudyPins: Promise<StPin[]> | null = null;

async function renderDemoStudies(): Promise<StPin[]> {
  const pins: StPin[] = [];
  for (const [i, s] of DEMO_STUDIES.entries()) {
    const photo = SAMPLE_PHOTOS[s.photo];
    const img = await loadImage(asset(photo.file)).catch(() => null);
    if (!img) continue; // a missing sample shouldn't break the demo board
    const crop = cropToStudy(img, 1, 0.5, 0.5);
    const palette = extractPalette(crop, STUDY_IMAGE.w, STUDY_IMAGE.h);
    const canvas = document.createElement('canvas');
    await renderCard(canvas, { image: crop, palette, notes: s.notes, number: DEMO_STUDIES.length - i, date: new Date(Date.now() - (i + 1) * 86400000) });
    const url = URL.createObjectURL(await canvasToBlob(canvas, 'image/jpeg', 0.86));
    pins.push({
      id: `demo-${i + 1}`,
      title: `Taste study: ${s.title}`,
      description: s.notes.join(' '),
      altText: `Taste study card. ${photo.alt}. Palette and three notes.`,
      link: null,
      boardId: '9001',
      dominantColor: palette[0]?.hex ?? null,
      createdAt: new Date(Date.now() - (i + 1) * 86400000).toISOString(),
      image: { url, width: 1000, height: 1500 },
      thumb: { url, width: 1000, height: 1500 },
    });
  }
  return pins;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const demoApi: PinterestApi = {
  kind: 'demo',
  async me() {
    await wait(150);
    return USER;
  },
  async boards(): Promise<StPage<StBoard>> {
    await wait(250);
    return { items: boards.map((b) => ({ ...b, pinCount: b.id === '9001' ? DEMO_STUDIES.length + (published.get('9001')?.length ?? 0) : b.pinCount })), bookmark: null };
  },
  async boardPins(boardId): Promise<StPage<StPin>> {
    await wait(300);
    const mine = published.get(boardId) ?? [];
    if (boardId !== '9001') return { items: [...mine], bookmark: null };
    demoStudyPins ??= renderDemoStudies();
    return { items: [...mine, ...(await demoStudyPins)], bookmark: null };
  },
  async createBoard(name, description) {
    await wait(400);
    const board: StBoard = { id: String(9100 + boards.length), name, description, privacy: 'PUBLIC', pinCount: 0 };
    boards.push(board);
    return board;
  },
  async createPin(input: StCreatePin) {
    await wait(900);
    const bytes = Uint8Array.from(atob(input.image.data), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: input.image.contentType }));
    const pin: StPin = {
      id: `demo-${Date.now()}`,
      title: input.title,
      description: input.description,
      altText: input.altText,
      link: input.link ?? null,
      boardId: input.boardId,
      dominantColor: null,
      createdAt: new Date().toISOString(),
      image: { url, width: 1000, height: 1500 },
      thumb: { url, width: 1000, height: 1500 },
    };
    published.set(input.boardId, [pin, ...(published.get(input.boardId) ?? [])]);
    return pin;
  },
  async signOut() {
    /* nothing to do in demo mode */
  },
};
