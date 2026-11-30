const Slide = require("../model/slideModel");
const Counter = require("../../../core/counterModel");
const { createMemoryCache } = require("../../../core/cache/memoryCache");

// TVs e painel admin consultam os slides a cada poucos segundos. A lista completa fica em
// memória e é invalidada em toda escrita feita por este repositório; o TTL cobre escritas de
// fora deste processo (outra instância, scripts de migração).
const SLIDES_CACHE_TTL_MS = 30 * 1000;
const slidesCache = createMemoryCache({
  ttlMs: SLIDES_CACHE_TTL_MS,
  load: () => Slide.find().sort({ order: 1 }).lean(),
});

// Invalida mesmo se a escrita falhar no meio (ex.: bulkWrite parcial).
const writing = async (fn) => {
  try {
    return await fn();
  } finally {
    slidesCache.invalidate();
  }
};

exports.createSlide = async (slideData) => {
  return await writing(() => Slide.create(slideData));
};

exports.getById = async (id) => {
  return await Slide.findById({ _id: id });
};

// Os objetos vêm do cache e são compartilhados entre requisições: não devem ser mutados.
exports.getSlides = async () => {
  return await slidesCache.get();
};

// Filtra por horário a cada chamada, então início/fim de agendamento valem na hora certa
// mesmo com a lista em cache.
exports.getActiveSlides = async (now) => {
  const slides = await slidesCache.get();
  // O != null replica o $lte/$gte do Mongo, que nunca casava data nula (em JS, null <= now é true).
  return slides.filter(
    (slide) => slide.isEnabled && slide.startAt != null && slide.endAt != null && slide.startAt <= now && slide.endAt >= now,
  );
};

exports.updateSlide = async ({ id, ...filters }) => {
  return await writing(() => Slide.findOneAndUpdate({ _id: id }, filters, { new: true }));
};

exports.deleteSlide = async (id) => {
  return await writing(() => Slide.findOneAndDelete({ _id: id }));
};

// Incremento atômico num contador dedicado — evita a corrida de ler o maior "order"
// e inserir separadamente, que permitia dois slides concorrentes caírem no mesmo valor.
exports.getNextOrder = async () => {
  const counter = await Counter.findOneAndUpdate(
    { _id: "slideOrder" },
    { $inc: { value: 1 } },
    { new: true, upsert: true },
  );

  return counter.value;
};

exports.getAllIds = async () => {
  const slides = await Slide.find().select("_id");

  return slides.map((slide) => slide._id.toString());
};

exports.reorderSlides = async (orderedIds) => {
  const bulkOps = orderedIds.map((id, index) => ({
    updateOne: {
      filter: { _id: id },
      update: { $set: { order: index } },
      // Reordenar não é edição de conteúdo: não mexe no updatedAt, que a limpeza de expirados usa.
      timestamps: false,
    },
  }));

  await writing(() => Slide.bulkWrite(bulkOps));
};

// Slides expirados (endAt) e sem edição (updatedAt) antes do corte: candidatos à remoção automática.
const staleFilter = (cutoff) => ({ endAt: { $lt: cutoff }, updatedAt: { $lt: cutoff } });

exports.findStaleExpired = async (cutoff) => {
  return await Slide.find(staleFilter(cutoff)).lean();
};

// Repete o filtro no delete: se alguém reativou o slide depois da busca, ele não é apagado.
exports.deleteStaleById = async (id, cutoff) => {
  return await writing(() => Slide.findOneAndDelete({ _id: id, ...staleFilter(cutoff) }));
};
