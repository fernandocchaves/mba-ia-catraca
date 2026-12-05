import { beforeEach, describe, expect, it } from 'vitest';
import {
  createEvent,
  getOnSaleEvent,
  getOwnedEvent,
  listOnSaleEvents,
  listOwnedEvents,
} from '../src/features/events/repository.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);

const input = (over: Partial<{ name: string; startsAt: Date; capacity: number; priceCents: number }> = {}) => ({
  name: 'Jazz',
  startsAt: new Date(Date.now() + 10 * 24 * 3600_000),
  venue: 'Porão',
  capacity: 2,
  priceCents: 10_000,
  ...over,
});

describe('repositório de eventos (P-F02-1)', () => {
  it('createEvent cria rascunho com id evt_ e campos em camelCase', async () => {
    const org = await f.createUser({ role: 'organizer' });
    const ev = await createEvent(f.testDb(), org.id, input());
    expect(ev.id).toMatch(/^evt_/);
    expect(ev).toMatchObject({ organizerId: org.id, name: 'Jazz', venue: 'Porão', capacity: 2, priceCents: 10_000, status: 'draft', publishedAt: null });
    expect(ev.startsAt).toBeInstanceOf(Date);
    expect(await getOwnedEvent(f.testDb(), org.id, ev.id)).toEqual(ev);
  });

  it('listOwnedEvents traz só os do organizador, por starts_at; getOwnedEvent nega o de outro', async () => {
    const a = await f.createUser({ role: 'organizer' });
    const b = await f.createUser({ role: 'organizer' });
    const late = await createEvent(f.testDb(), a.id, input({ name: 'Tarde', startsAt: new Date(Date.now() + 20 * 86400_000) }));
    const early = await createEvent(f.testDb(), a.id, input({ name: 'Cedo', startsAt: new Date(Date.now() + 5 * 86400_000) }));
    const other = await createEvent(f.testDb(), b.id, input({ name: 'De B' }));
    expect((await listOwnedEvents(f.testDb(), a.id)).map((e) => e.id)).toEqual([early.id, late.id]);
    expect(await getOwnedEvent(f.testDb(), a.id, other.id)).toBeNull();
    expect(await getOwnedEvent(f.testDb(), a.id, 'evt_inexistente')).toBeNull();
    expect(late.name).toBe('Tarde');
  });

  it('C-F02-06: listOnSaleEvents/getOnSaleEvent trazem publicado e ignoram rascunho e cancelado', async () => {
    const pub = await f.createEvent({ status: 'published', name: 'Publicado' });
    const draft = await f.createEvent({ status: 'draft', name: 'Rascunho' });
    const cancelled = await f.createEvent({ status: 'cancelled', name: 'Cancelado' });
    const later = await f.createEvent({ status: 'draft' });
    await f.setEventStatus(later.id, 'published');
    await f.setEventStatus(later.id, 'cancelled');

    const ids = (await listOnSaleEvents(f.testDb())).map((e) => e.id);
    expect(ids).toEqual([pub.id]);
    expect((await getOnSaleEvent(f.testDb(), pub.id))?.name).toBe('Publicado');
    expect(await getOnSaleEvent(f.testDb(), draft.id)).toBeNull();
    expect(await getOnSaleEvent(f.testDb(), cancelled.id)).toBeNull();
    expect(await getOnSaleEvent(f.testDb(), later.id)).toBeNull();
    expect(await getOnSaleEvent(f.testDb(), 'evt_nada')).toBeNull();
  });
});
