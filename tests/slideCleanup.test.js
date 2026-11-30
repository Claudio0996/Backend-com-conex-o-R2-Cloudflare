const { test, beforeEach } = require("node:test");
const assert = require("node:assert");

// Repositório e storage substituídos por stubs: testa a regra da limpeza sem MongoDB nem R2.
const slideRepository = require("../features/slide/repository/slideRepository");
const storageService = require("../core/storage/storageService");
const { removeStaleExpiredSlides } = require("../features/slide/service/slideCleanupService");

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-11-30T12:00:00Z");
const daysAgo = (n) => new Date(now.getTime() - n * DAY);

let db;
let r2Deleted;
let r2Fails;

const isStale = (slide, cutoff) => slide.endAt < cutoff && slide.updatedAt < cutoff;

beforeEach(() => {
  db = [];
  r2Deleted = [];
  r2Fails = new Set();

  slideRepository.findStaleExpired = async (cutoff) => db.filter((s) => isStale(s, cutoff));
  slideRepository.deleteStaleById = async (id, cutoff) => {
    const index = db.findIndex((s) => s._id === id && isStale(s, cutoff));
    if (index === -1) return null;
    return db.splice(index, 1)[0];
  };
  storageService.deleteSlide = async ({ existingSlide }) => {
    if (r2Fails.has(existingSlide._id)) throw { status: 500, message: "Erro ao excluir arquivo do servidor" };
    r2Deleted.push(existingSlide.mediaUrl);
  };
});

const slide = (id, endDaysAgo, updatedDaysAgo) => ({
  _id: id,
  mediaUrl: `https://cdn/${id}.png`,
  endAt: daysAgo(endDaysAgo),
  updatedAt: daysAgo(updatedDaysAgo),
});

test("remove do banco e do R2 o slide expirado e sem edição há mais de 30 dias", async () => {
  db.push(slide("old", 31, 31));

  const result = await removeStaleExpiredSlides({ now });

  assert.deepStrictEqual(result, { removed: 1, failed: 0 });
  assert.strictEqual(db.length, 0);
  assert.deepStrictEqual(r2Deleted, ["https://cdn/old.png"]);
});

test("mantém slide expirado há menos de 30 dias, editado recentemente ou ainda ativo", async () => {
  db.push(slide("recent-expired", 10, 40), slide("edited", 40, 5), slide("active", -5, 60));

  const result = await removeStaleExpiredSlides({ now });

  assert.deepStrictEqual(result, { removed: 0, failed: 0 });
  assert.strictEqual(db.length, 3);
  assert.deepStrictEqual(r2Deleted, []);
});

test("não apaga nada se o slide for reativado entre a busca e a exclusão", async () => {
  db.push(slide("revived", 40, 40));
  const originalFind = slideRepository.findStaleExpired;
  slideRepository.findStaleExpired = async (cutoff) => {
    const found = await originalFind(cutoff);
    db[0] = { ...db[0], endAt: daysAgo(-10), updatedAt: now };
    return found;
  };

  const result = await removeStaleExpiredSlides({ now });

  assert.deepStrictEqual(result, { removed: 0, failed: 0 });
  assert.strictEqual(db.length, 1);
  assert.deepStrictEqual(r2Deleted, []);
});

test("falha no R2 de um slide não impede a remoção dos outros", async () => {
  db.push(slide("broken", 50, 50), slide("ok", 50, 50));
  r2Fails.add("broken");
  const originalError = console.error;
  console.error = () => {};

  try {
    const result = await removeStaleExpiredSlides({ now });
    assert.deepStrictEqual(result, { removed: 1, failed: 1 });
  } finally {
    console.error = originalError;
  }

  assert.strictEqual(db.length, 0);
  assert.deepStrictEqual(r2Deleted, ["https://cdn/ok.png"]);
});
