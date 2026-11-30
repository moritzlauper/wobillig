import { beforeEach, expect, it } from 'vitest';
import { CanapeConflict, CanapeError, emptyHall, emptyRound, jpegSize, parsePhoto, publicView, settleRounds, submitEntry, voteEntry,
  type CanapeHall, type CanapeRoundState, type CanapeStore } from '../server/canape-contest';

// Ein minimales JPEG mit SOF0-Segment für 420 × 420 Pixel
const jpeg = (size = 420) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, size >> 8, size & 255, size >> 8, size & 255, 0x03, ...new Array(15).fill(0), 0xff, 0xd9]);
const photo = (size = 420) => 'data:image/jpeg;base64,' + jpeg(size).toString('base64');

let rounds: Map<number, { state: CanapeRoundState; rev: number }>, hall: { state: CanapeHall; rev: number }, photos: Map<string, Buffer>, store: CanapeStore;
beforeEach(() => {
  rounds = new Map(); hall = { state: emptyHall(), rev: 0 }; photos = new Map();
  store = {
    async readRound(r) { const x = rounds.get(r); return x ? { state: structuredClone(x.state), etag: String(x.rev) } : { state: emptyRound(r) }; },
    async writeRound(state, etag) {
      const x = rounds.get(state.round);
      if ((x ? String(x.rev) : undefined) !== etag) throw new CanapeConflict();
      rounds.set(state.round, { state: structuredClone(state), rev: (x?.rev ?? 0) + 1 });
    },
    async readHall() { return { state: structuredClone(hall.state), etag: hall.rev ? String(hall.rev) : undefined }; },
    async writeHall(state, etag) { if ((hall.rev ? String(hall.rev) : undefined) !== etag) throw new CanapeConflict(); hall = { state: structuredClone(state), rev: hall.rev + 1 }; },
    async putPhoto(key, buf) { photos.set(key, buf); },
    async getPhoto(key) { return photos.get(key) ?? null; },
  };
});

it('reads the size of a JPEG and accepts only simulator photos', () => {
  expect(jpegSize(jpeg())).toEqual({ width: 420, height: 420 });
  expect(parsePhoto(photo())).toBeInstanceOf(Buffer);
  expect(() => parsePhoto(photo(400))).toThrow(CanapeError);
  expect(() => parsePhoto('data:image/png;base64,AAAA')).toThrow(CanapeError);
});

it('allows one entry per person and round, never a vote on the own entry', async () => {
  const input = { photo: photo(), code: 'zAbc-01', name: '  Lena\u0000 ', title: ' Lachs-Turm ', verdict: 'Schlicht und elegant.', setting: 'Spital' };
  const state = await submitEntry(store, 3, 'anna', '1.1.1.1', input, 'secret', 1000);
  expect(state.entries[0]).toMatchObject({ name: 'Lena', title: 'Lachs-Turm', setting: 'Spital' });
  expect(photos.size).toBe(1);
  await expect(submitEntry(store, 3, 'anna', '1.1.1.1', input, 'secret')).rejects.toMatchObject({ code: 'already' });
  await submitEntry(store, 3, 'ben', '2.2.2.2', { ...input, setting: 'Mond' }, 'secret', 2000);
  const [a, b] = (await store.readRound(3)).state.entries;
  expect(b.setting).toBe('Apéro');
  await expect(voteEntry(store, 3, 'anna', a.id, 1)).rejects.toMatchObject({ code: 'own' });
  await voteEntry(store, 3, 'anna', b.id, 1);
  await voteEntry(store, 3, 'carla', b.id, -1);
  await voteEntry(store, 3, 'dario', b.id, 1);
  const view = publicView((await store.readRound(3)).state, emptyHall(), 'anna');
  expect(view.entries[0]).toMatchObject({ id: b.id, likes: 2, nopes: 1, score: 1, mine: false, myVote: 1 });
  expect(view.entries[1]).toMatchObject({ id: a.id, mine: true });
  expect(JSON.stringify(view)).not.toContain('anna');
});

it('limits entries per connection and writes the winner of a finished round once', async () => {
  for (const owner of ['a', 'b', 'c']) await submitEntry(store, 0, owner, '9.9.9.9', { photo: photo(), code: 'zX' }, 's');
  await expect(submitEntry(store, 0, 'd', '9.9.9.9', { photo: photo(), code: 'zX' }, 's')).rejects.toMatchObject({ code: 'limit' });
  const entries = (await store.readRound(0)).state.entries;
  await voteEntry(store, 0, 'x', entries[2].id, 1);
  const settled = await settleRounds(store, 1);
  expect(settled.winners).toHaveLength(1);
  expect(settled.winners[0]).toMatchObject({ round: 0, id: entries[2].id, score: 1, count: 3 });
  expect((await settleRounds(store, 1)).winners).toHaveLength(1);
});
