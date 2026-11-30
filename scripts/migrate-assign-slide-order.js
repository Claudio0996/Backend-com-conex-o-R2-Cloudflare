require("dotenv").config();
const mongoose = require("mongoose");
const Slide = require("../features/slide/model/slideModel");
const Counter = require("../core/counterModel");

async function run() {
  await mongoose.connect(process.env.MONGO_URI);

  const top = await Slide.findOne({ order: { $exists: true } }).sort({ order: -1 }).select("order");
  const startOrder = top ? top.order + 1 : 0;

  const slides = await Slide.find({ order: { $exists: false } }).sort({ startAt: -1 });

  const bulkOps = slides.map((slide, index) => ({
    updateOne: {
      filter: { _id: slide._id },
      update: { $set: { order: startOrder + index } },
    },
  }));

  if (bulkOps.length > 0) {
    await Slide.bulkWrite(bulkOps);
  }

  // Inicializa (ou avança, nunca retrocede) o contador atômico de "order" usado em
  // createSlide, pra nenhuma criação nova colidir com os slides recém-migrados.
  const highestOrder = await Slide.findOne().sort({ order: -1 }).select("order");
  const nextCounterValue = highestOrder ? highestOrder.order + 1 : 0;

  await Counter.findOneAndUpdate({ _id: "slideOrder" }, { $max: { value: nextCounterValue } }, { upsert: true });

  console.log(`Slides migrados com campo "order": ${bulkOps.length}`);
  console.log(`Contador de "order" ajustado para pelo menos: ${nextCounterValue}`);

  await mongoose.disconnect();
}

run();
