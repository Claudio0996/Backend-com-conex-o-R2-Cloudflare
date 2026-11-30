const Slide = require("../model/slideModel");
const Counter = require("../../../core/counterModel");

exports.createSlide = async (slideData) => {
  const newSlide = await Slide.create(slideData);

  return newSlide;
};

exports.getById = async (id) => {
  return await Slide.findById({ _id: id });
};

exports.getSlides = async () => {
  return await Slide.find().sort({ order: 1 }).lean();
};

exports.getActiveSlides = async (now) => {
  return await Slide.find({ isEnabled: true, startAt: { $lte: now }, endAt: { $gte: now } }).sort({ order: 1 });
};

exports.updateSlide = async ({ id, ...filters }) => {
  return await Slide.findOneAndUpdate({ _id: id }, filters, { new: true });
};

exports.deleteSlide = async (id) => {
  return await Slide.findOneAndDelete({ _id: id });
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

  await Slide.bulkWrite(bulkOps);
};

// Slides expirados (endAt) e sem edição (updatedAt) antes do corte: candidatos à remoção automática.
const staleFilter = (cutoff) => ({ endAt: { $lt: cutoff }, updatedAt: { $lt: cutoff } });

exports.findStaleExpired = async (cutoff) => {
  return await Slide.find(staleFilter(cutoff)).lean();
};

// Repete o filtro no delete: se alguém reativou o slide depois da busca, ele não é apagado.
exports.deleteStaleById = async (id, cutoff) => {
  return await Slide.findOneAndDelete({ _id: id, ...staleFilter(cutoff) });
};
