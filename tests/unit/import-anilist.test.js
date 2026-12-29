/**
 * tests/unit/import-anilist.test.js
 * Tests para js/pages/import-anilist.js → window.AnilistImport
 *
 * Cubre la importación de listas de AniList por usuario:
 *  - parseUserInput:       nombre, "@nombre" y links del perfil.
 *  - normalizeEntries:     categorías (anime / manga / novelas), repetidos de
 *                          listas personalizadas, varias tandas.
 *  - planEntry:            estado y marcas de progreso con el formato de la ficha.
 *  - buildExistingIndex,
 *    buildPreview:         nuevos / iguales / distintos contra la biblioteca.
 *  - buildWriteOps:        qué se escribe según la elección ante diferencias,
 *                          sin borrar favoritos ni repetir marcas.
 *  - fetchAnilistLists:    usuario inexistente, lista privada, límite de
 *                          consultas (espera y reintento) y tandas.
 *  - runWrites:            escritura con marcas en bloque y conteo de errores.
 */

import { beforeAll, describe, it, expect, vi } from 'vitest';

beforeAll(async () => {
  await import('../../js/pages/import-anilist.js');
});

const A = () => window.AnilistImport;

function media(id, extra = {}) {
  return {
    id, idMal: id + 1000, type: 'ANIME', format: 'TV', episodes: 12, chapters: null, volumes: null,
    title: { userPreferred: 'Serie ' + id, romaji: 'Serie ' + id, english: null },
    coverImage: { medium: 'https://s4.anilist.co/c/' + id + '.jpg' },
    genres: ['Action', 'Drama'],
    ...extra
  };
}

function entry(m, status, progress = 0, progressVolumes = 0) {
  return { status, progress, progressVolumes, score: 8.5, media: m };
}

function collection(entries, { custom = false, hasNextChunk = false } = {}) {
  return { hasNextChunk, user: { name: 'Kenji_22' }, lists: [{ isCustomList: custom, entries }] };
}

function response(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (h) => headers[h] ?? null },
    json: () => Promise.resolve(body)
  };
}

describe('parseUserInput', () => {
  it('acepta el nombre solo, con @ y con espacios', () => {
    expect(A().parseUserInput('Kenji_22')).toBe('Kenji_22');
    expect(A().parseUserInput('  @Kenji_22 ')).toBe('Kenji_22');
  });

  it('saca el usuario de cualquier link del perfil', () => {
    expect(A().parseUserInput('https://anilist.co/user/Kenji_22/')).toBe('Kenji_22');
    expect(A().parseUserInput('anilist.co/user/Kenji_22/animelist/Watching')).toBe('Kenji_22');
    expect(A().parseUserInput('https://anilist.co/user/Kenji_22?x=1')).toBe('Kenji_22');
  });

  it('rechaza lo que no puede ser un usuario', () => {
    expect(A().parseUserInput('')).toBe('');
    expect(A().parseUserInput('a')).toBe('');
    expect(A().parseUserInput('hola mundo')).toBe('');
    expect(A().parseUserInput('https://myanimelist.net/profile/x')).toBe('');
    expect(A().parseUserInput('<script>')).toBe('');
  });
});

describe('normalizeEntries', () => {
  it('pasa anime, manga y novelas a su categoría con título, portada y total', () => {
    const list = A().normalizeEntries([
      collection([entry(media(1), 'CURRENT', 3)]),
      collection([
        entry(media(2, { type: 'MANGA', format: 'MANGA', episodes: null, chapters: 100, volumes: 10 }), 'COMPLETED', 100, 10),
        entry(media(3, { type: 'MANGA', format: 'NOVEL', episodes: null, volumes: 5 }), 'PLANNING')
      ])
    ]);
    expect(list.map((e) => [e.anilistId, e.category, e.total])).toEqual([
      ['1', 'anime', 12],
      ['2', 'manga', 10],
      ['3', 'novelas', 5]
    ]);
    expect(list[0]).toMatchObject({ title: 'Serie 1', cover: 'https://s4.anilist.co/c/1.jpg', progress: 3, malId: 1001 });
  });

  it('no repite un título que también está en una lista personalizada', () => {
    const m = media(7);
    const list = A().normalizeEntries([
      collection([entry(m, 'CURRENT', 9)], { custom: true }),
      collection([entry(m, 'CURRENT', 4)])
    ]);
    expect(list).toHaveLength(1);
    // Se queda la entrada de la lista normal, no la personalizada.
    expect(list[0].progress).toBe(4);
  });

  it('ignora entradas sin media o de tipo desconocido', () => {
    const list = A().normalizeEntries([collection([{ status: 'CURRENT' }, entry({ id: 9, type: 'OTHER' }, 'CURRENT')])]);
    expect(list).toEqual([]);
  });
});

describe('planEntry', () => {
  const base = { category: 'anime', progress: 0, progressVolumes: 0, total: 12, chapters: 0 };

  it('mapea cada estado de AniList al de la app', () => {
    const s = (status) => {
      const p = A().planEntry({ ...base, status });
      return p && [p.viewed, p.watchStatus];
    };
    expect(s('COMPLETED')).toEqual([true, '']);
    expect(s('REPEATING')).toEqual([true, 'viendo']);
    expect(s('CURRENT')).toEqual([false, 'viendo']);
    expect(s('PLANNING')).toEqual([false, 'pendiente']);
    expect(s('PAUSED')).toEqual([false, 'pausado']);
    expect(s('DROPPED')).toEqual([false, 'abandonado']);
    expect(s('RARO')).toBeNull();
  });

  it('anime: marca episodios con el formato de la ficha', () => {
    const p = A().planEntry({ ...base, status: 'CURRENT', progress: 3 });
    expect(p.progressKeys).toEqual(['s:0|ep:1', 's:0|ep:2', 's:0|ep:3']);
    expect(p).toMatchObject({ unit: 'ep', count: 3 });
  });

  it('anime completo sin progreso cargado usa el total de episodios', () => {
    const p = A().planEntry({ ...base, status: 'COMPLETED', progress: 0 });
    expect(p.progressKeys).toHaveLength(12);
  });

  it('manga: capítulos primero, volúmenes si no hay capítulos', () => {
    const m = { ...base, category: 'manga', total: 10 };
    expect(A().planEntry({ ...m, status: 'CURRENT', progress: 2, progressVolumes: 1 }).progressKeys).toEqual(['ch:1', 'ch:2']);
    expect(A().planEntry({ ...m, status: 'CURRENT', progress: 0, progressVolumes: 2 }).progressKeys).toEqual(['vol:1', 'vol:2']);
    expect(A().planEntry({ ...m, status: 'PLANNING' }).progressKeys).toEqual([]);
  });

  it('pone un tope a las marcas de un título enorme', () => {
    const p = A().planEntry({ ...base, category: 'manga', status: 'CURRENT', progress: 99999 });
    expect(p.progressKeys.length).toBe(3000);
    expect(p.count).toBe(3000);
  });
});

describe('buildExistingIndex + buildPreview', () => {
  const entries = () => A().normalizeEntries([collection([
    entry(media(1), 'CURRENT', 5),      // en Mirudoku igual (viendo, ep 5)
    entry(media(2), 'COMPLETED', 12),   // en Mirudoku viendo ep 3 → distinto
    entry(media(3), 'PLANNING'),        // nuevo
    entry(media(4), 'CURRENT', 2),      // en Mirudoku viendo ep 8 → igual (AniList no suma)
    entry(media(5), 'CURRENT', 1)       // solo tiene progreso en Mirudoku (sin estado) → distinto
  ])]);

  const existing = () => A().buildExistingIndex(
    [
      { item_id: '1', fav: 0, viewed: 0, watch_status: 'viendo' },
      { item_id: '2', fav: 1, viewed: 0, watch_status: 'viendo' },
      { item_id: '4', fav: 0, viewed: 0, watch_status: 'viendo' }
    ],
    [
      ...[1, 2, 3, 4, 5].map((n) => ({ item_id: '1', pkey: 's:0|ep:' + n })),
      ...[1, 2, 3].map((n) => ({ item_id: '2', pkey: 's:0|ep:' + n })),
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ item_id: '4', pkey: 's:0|ep:' + n })),
      { item_id: '5', pkey: 's:0|ep:1' },
      { item_id: '9', pkey: 'otra-cosa' }
    ]
  );

  it('el índice guarda estado y el número más alto marcado', () => {
    const idx = existing();
    expect(idx['2']).toMatchObject({ fav: true, viewed: false, watchStatus: 'viendo', inLibrary: true, ep: 3 });
    expect(idx['5']).toMatchObject({ inLibrary: false, ep: 1 });
    expect(idx['9']).toBeUndefined();
  });

  it('separa nuevos, iguales y distintos', () => {
    const p = A().buildPreview(entries(), existing());
    expect(p.total).toBe(5);
    expect(p.byCategory).toEqual({ anime: 5, manga: 0, novelas: 0 });
    expect(p.nuevos.map((r) => r.entry.anilistId)).toEqual(['3']);
    expect(p.iguales.map((r) => r.entry.anilistId)).toEqual(['1', '4']);
    expect(p.distintos.map((r) => r.entry.anilistId)).toEqual(['2', '5']);
  });

  it('sin cuenta (sin índice) todo cuenta como nuevo', () => {
    const p = A().buildPreview(entries(), null);
    expect(p.nuevos).toHaveLength(5);
    expect(p.distintos).toHaveLength(0);
  });

  it('deja aparte los estados que no reconoce', () => {
    const list = A().normalizeEntries([collection([entry(media(8), 'RARO')])]);
    const p = A().buildPreview(list, null);
    expect(p.total).toBe(0);
    expect(p.ignorados).toHaveLength(1);
  });

  it('"mantener" escribe solo los nuevos, con la ficha para la biblioteca', () => {
    const ops = A().buildWriteOps(A().buildPreview(entries(), existing()), 'mantener');
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({
      category: 'anime',
      itemId: '3',
      state: { fav: false, viewed: false, watchStatus: 'pendiente' },
      meta: { titulo: 'Serie 3', img: 'https://s4.anilist.co/c/3.jpg', info: 'Action|Drama', total: 12 },
      progressKeys: []
    });
  });

  it('"anilist" actualiza los distintos sin perder el favorito ni repetir marcas', () => {
    const ops = A().buildWriteOps(A().buildPreview(entries(), existing()), 'anilist');
    expect(ops.map((o) => o.itemId)).toEqual(['3', '2', '5']);
    const serie2 = ops.find((o) => o.itemId === '2');
    expect(serie2.state).toEqual({ fav: true, viewed: true, watchStatus: '' });
    // Ya tenía los episodios 1 a 3: solo faltan del 4 al 12.
    expect(serie2.progressKeys[0]).toBe('s:0|ep:4');
    expect(serie2.progressKeys).toHaveLength(9);
    expect(ops.find((o) => o.itemId === '5').progressKeys).toEqual([]);
  });
});

describe('classifyAnilistError', () => {
  it('reconoce usuario inexistente, lista privada y límite', () => {
    expect(A().classifyAnilistError(404, { errors: [{ message: 'User not found', status: 404 }] }).code).toBe('not_found');
    expect(A().classifyAnilistError(404, { errors: [{ message: 'Private User', status: 404 }] }).code).toBe('private');
    const rl = A().classifyAnilistError(429, { errors: [{ message: 'Too Many Requests.', status: 429 }] }, 30);
    expect(rl.code).toBe('rate_limit');
    expect(rl.retryAfter).toBe(30);
    expect(A().classifyAnilistError(500, null).code).toBe('unknown');
  });
});

describe('fetchAnilistLists', () => {
  it('trae anime y manga, tanda por tanda, con el nombre real del usuario', async () => {
    const calls = [];
    const fetchImpl = vi.fn((url, init) => {
      const v = JSON.parse(init.body).variables;
      calls.push([v.type, v.chunk, v.userName]);
      if (v.type === 'ANIME' && v.chunk === 1) {
        return Promise.resolve(response(200, { data: { MediaListCollection: collection([entry(media(1), 'CURRENT', 1)], { hasNextChunk: true }) } }));
      }
      if (v.type === 'ANIME') {
        return Promise.resolve(response(200, { data: { MediaListCollection: collection([entry(media(2), 'PLANNING')]) } }));
      }
      return Promise.resolve(response(200, { data: { MediaListCollection: collection([entry(media(3, { type: 'MANGA', format: 'MANGA' }), 'CURRENT', 4)]) } }));
    });
    const res = await A().fetchAnilistLists('kenji_22', { fetchImpl });
    expect(calls).toEqual([['ANIME', 1, 'kenji_22'], ['ANIME', 2, 'kenji_22'], ['MANGA', 1, 'kenji_22']]);
    expect(res.userName).toBe('Kenji_22');
    expect(res.entries.map((e) => e.anilistId)).toEqual(['1', '2', '3']);
  });

  it('usuario inexistente → not_found', async () => {
    const fetchImpl = () => Promise.resolve(response(404, { errors: [{ message: 'User not found', status: 404 }], data: { MediaListCollection: null } }));
    await expect(A().fetchAnilistLists('nadie', { fetchImpl })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('lista privada que AniList contesta como "User not found" → private', async () => {
    // Así responde hoy AniList a una lista privada: el mismo 404 que a un
    // usuario inexistente. Solo la consulta por el usuario lo distingue.
    const fetchImpl = vi.fn((url, init) => {
      const body = JSON.parse(init.body);
      if (/User\(name/.test(body.query)) {
        return Promise.resolve(response(200, { data: { User: { id: 21510 } } }));
      }
      return Promise.resolve(response(404, { errors: [{ message: 'User not found', status: 404 }], data: { MediaListCollection: null } }));
    });
    await expect(A().fetchAnilistLists('Privado', { fetchImpl })).rejects.toMatchObject({ code: 'private' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('si la consulta del usuario falla, queda en not_found', async () => {
    let n = 0;
    const fetchImpl = () => {
      n += 1;
      if (n === 1) return Promise.resolve(response(404, { errors: [{ message: 'User not found', status: 404 }] }));
      return Promise.reject(new TypeError('Failed to fetch'));
    };
    await expect(A().fetchAnilistLists('nadie', { fetchImpl })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('lista privada → private', async () => {
    const fetchImpl = () => Promise.resolve(response(404, { errors: [{ message: 'Private User', status: 404 }] }));
    await expect(A().fetchAnilistLists('oculto', { fetchImpl })).rejects.toMatchObject({ code: 'private' });
  });

  it('sin conexión → network', async () => {
    const fetchImpl = () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(A().fetchAnilistLists('kenji', { fetchImpl })).rejects.toMatchObject({ code: 'network' });
  });

  it('ante 429 espera lo que pide AniList y reintenta', async () => {
    let n = 0;
    const fetchImpl = () => {
      n++;
      if (n === 1) return Promise.resolve(response(429, { errors: [{ message: 'Too Many Requests.', status: 429 }] }, { 'Retry-After': '7' }));
      return Promise.resolve(response(200, { data: { MediaListCollection: collection([]) } }));
    };
    const wait = vi.fn(() => Promise.resolve());
    const onWait = vi.fn();
    const res = await A().fetchAnilistLists('kenji', { fetchImpl, wait, onWait });
    expect(wait).toHaveBeenCalledWith(7);
    expect(onWait).toHaveBeenCalledWith(7);
    expect(res.entries).toEqual([]);
  });

  it('si AniList pide esperar demasiado, avisa en vez de quedarse colgado', async () => {
    const fetchImpl = () => Promise.resolve(response(429, { errors: [{ message: 'Too Many Requests.', status: 429 }] }, { 'Retry-After': '600' }));
    const wait = vi.fn(() => Promise.resolve());
    await expect(A().fetchAnilistLists('kenji', { fetchImpl, wait })).rejects.toMatchObject({ code: 'rate_limit' });
    expect(wait).not.toHaveBeenCalled();
  });
});

describe('runWrites', () => {
  const ops = () => [
    { category: 'anime', itemId: '1', title: 'Uno', state: { fav: false, viewed: true, watchStatus: '' }, meta: { titulo: 'Uno' }, progressKeys: ['s:0|ep:1', 's:0|ep:2'] },
    { category: 'manga', itemId: '2', title: 'Dos', state: { fav: true, viewed: false, watchStatus: 'viendo' }, meta: { titulo: 'Dos' }, progressKeys: [] },
    { category: 'novelas', itemId: '3', title: 'Tres', state: { fav: false, viewed: false, watchStatus: 'pendiente' }, meta: { titulo: 'Tres' }, progressKeys: ['vol:1'] }
  ];

  it('guarda estado y marcas en bloque, y cuenta los errores', async () => {
    const client = {
      saveItemState: vi.fn((p) => (p.itemId === '3' ? Promise.reject(new Error('x')) : Promise.resolve())),
      setProgressBulk: vi.fn(() => Promise.resolve()),
      setProgress: vi.fn()
    };
    const steps = [];
    const res = await A().runWrites(ops(), client, (done, total, op, ok) => steps.push([done, total, ok]));
    expect(res).toEqual({ ok: 2, errors: 1, failed: ['Tres'] });
    expect(client.saveItemState).toHaveBeenCalledWith({ category: 'anime', itemId: '1', fav: false, viewed: true, watchStatus: '', meta: { titulo: 'Uno' } });
    expect(client.setProgressBulk).toHaveBeenCalledTimes(1);
    expect(client.setProgressBulk).toHaveBeenCalledWith({ category: 'anime', itemId: '1', keys: ['s:0|ep:1', 's:0|ep:2'] });
    expect(client.setProgress).not.toHaveBeenCalled();
    expect(steps).toHaveLength(3);
    expect(steps[2][0]).toBe(3);
  });

  it('sin escritura en bloque, cae a una marca por vez', async () => {
    const client = { saveItemState: vi.fn(() => Promise.resolve()), setProgress: vi.fn(() => Promise.resolve()) };
    const res = await A().runWrites(ops(), client);
    expect(res.ok).toBe(3);
    expect(client.setProgress).toHaveBeenCalledTimes(3);
    expect(client.setProgress).toHaveBeenCalledWith({ category: 'novelas', itemId: '3', key: 'vol:1', value: true });
  });
});
