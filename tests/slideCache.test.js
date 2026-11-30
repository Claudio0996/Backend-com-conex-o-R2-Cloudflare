const { test, beforeEach } = require("node:test");
const assert = require("node:assert");

const { createMemoryCache } = require("../core/cache/memoryCache");

// Model do Mongoose substituído por stubs: o repositório real roda sem MongoDB.
const Slide = require("../features/slide/model/slideModel");
const slideRepository = require("../features/slide/repository/slideRepository");

let rows;
let findCalls;

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

beforeEach(async () => {
  rows = [];
  findCalls = 0;
  Slide.find = () => ({
    sort: () => ({
      lean: async () => {
        findCalls++;
        return rows.map((r) => ({ ...r }));
      },
    }),
  });
  Slide.create = async (data) => {
    rows.push(data);
    return data;
  };
  Slide.findOneAndUpdate = async ({ _id }, changes) => {
    const row = rows.find((r) => r._id === _id);
    Object.assign(row, changes);
    return row;
  };
  Slide.findOneAndDelete = async ({ _id }) => {
    const index = rows.findIndex((r) => r._id === _id);
    return index === -1 ? null : rows.splice(index, 1)[0];
  };
  Slide.bulkWrite = async () => {};
  // Começa cada teste com o cache limpo.
  await slideRepository.deleteSlide("none");
});

const slide = (id, startOffsetMs, endOffsetMs, extra = {}) => ({
  _id: id,
  isEnabled: true,
  startAt: new Date(Date.now() + startOffsetMs),
  endAt: new Date(Date.now() + endOffsetMs),
  ...extra,
});

test("leituras seguidas consultam o banco uma vez só", async () => {
  rows.push(slide("a", -1000, 60_000));

  await slideRepository.getActiveSlides(new Date());
  await slideRepository.getActiveSlides(new Date());
  await slideRepository.getSlides();

  assert.strictEqual(findCalls, 1);
});

test("leituras simultâneas com cache vazio compartilham a mesma consulta", async () => {
  await Promise.all([slideRepository.getSlides(), slideRepository.getSlides(), slideRepository.getActiveSlides(new Date())]);

  assert.strictEqual(findCalls, 1);
});

test("toda escrita invalida o cache", async () => {
  await slideRepository.getSlides();
  await slideRepository.createSlide(slide("a", -1000, 60_000));
  assert.strictEqual((await slideRepository.getSlides()).length, 1);

  await slideRepository.updateSlide({ id: "a", isEnabled: false });
  assert.strictEqual((await slideRepository.getActiveSlides(new Date())).length, 0);

  await slideRepository.reorderSlides(["a"]);
  await slideRepository.deleteSlide("a");
  assert.strictEqual((await slideRepository.getSlides()).length, 0);

  assert.strictEqual(findCalls, 4);
});

test("filtro por horário vale mesmo com a lista em cache", async () => {
  rows.push(slide("agendado", 1000, 60_000), slide("acabando", -60_000, 1000), slide("desligado", -1000, 60_000, { isEnabled: false }));

  const ids = async (now) => (await slideRepository.getActiveSlides(now)).map((s) => s._id);

  assert.deepStrictEqual(await ids(new Date()), ["acabando"]);
  assert.deepStrictEqual(await ids(new Date(Date.now() + 2000)), ["agendado"]);
  assert.strictEqual(findCalls, 1);
});

test("carga que cruza uma invalidação não grava resultado velho", async () => {
  const gate = deferred();
  let calls = 0;
  const cache = createMemoryCache({
    ttlMs: 60_000,
    load: async () => {
      calls++;
      if (calls === 1) {
        await gate.promise;
        return "velho";
      }
      return "novo";
    },
  });

  const slow = cache.get();
  cache.invalidate();
  gate.resolve();
  await slow;

  assert.strictEqual(await cache.get(), "novo");
});

test("TTL expirado recarrega", async () => {
  let calls = 0;
  const cache = createMemoryCache({ ttlMs: 0, load: async () => ++calls });

  await cache.get();
  await cache.get();

  assert.strictEqual(calls, 2);
});

test("falha na carga não fica em cache", async () => {
  let fail = true;
  const cache = createMemoryCache({
    ttlMs: 60_000,
    load: async () => {
      if (fail) throw new Error("mongo fora");
      return "ok";
    },
  });

  await assert.rejects(cache.get());
  fail = false;
  assert.strictEqual(await cache.get(), "ok");
});

test("escrita durante uma busca em andamento descarta o resultado da busca", async () => {
  rows.push(slide("a", -1000, 60_000));
  const gate = deferred();
  const originalFind = Slide.find;
  let first = true;
  Slide.find = () => {
    const query = originalFind();
    if (!first) return query;
    first = false;
    return { sort: () => ({ lean: async () => { const r = await query.sort().lean(); await gate.promise; return r; } }) };
  };

  const slowRead = slideRepository.getSlides();
  await slideRepository.deleteSlide("a");
  gate.resolve();
  await slowRead;

  assert.strictEqual((await slideRepository.getSlides()).length, 0);
});
