const storageService = require("../../../core/storage/storageService");
const slideService = require("../service/slideService");
const { ReorderSchema } = require("../schema/slideSchema");

const parseBoolean = (value) => {
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
};

exports.createSlide = async (req, res, next) => {
  const file = req.file;
  const body = req.body;

  if (!file) {
    const error = new Error("Não foi enviado um arquivo");
    error.status = 400;
    return next(error);
  }

  try {
    const url = await storageService.createSlide({ buffer: file.buffer, type: file.mimetype });

    const slide = await slideService.createSlide({ ...body, mediaUrl: url, isEnabled: true });

    res.status(201).json({
      message: "Slide criado com sucesso",
      data: slide,
      success: true,
    });
  } catch (err) {
    next(err);
  }
};

exports.getSlides = async (req, res, next) => {
  try {
    const slides = await slideService.getSlides();

    res.status(200).json({
      success: true,
      message: "Slides retornados com sucesso",
      data: slides,
    });
  } catch (err) {
    next(err);
  }
};

exports.getActiveSlides = async (req, res, next) => {
  const now = new Date();
  try {
    const activeSlides = await slideService.getActiveSlides(now);

    res.status(200).json({
      success: true,
      message: "Slides ativos recuperados com sucesso",
      data: activeSlides,
    });
  } catch (err) {
    next(err);
  }
};

exports.updateSlide = async (req, res, next) => {
  const id = req.params.id;
  const body = req.body;
  const file = req.file;

  try {
    const existingSlide = await slideService.getSlideById(id);

    let mediaUrl;
    if (file) {
      mediaUrl = await storageService.createSlide({ buffer: file.buffer, type: file.mimetype });
    }

    const updatedSlide = await slideService.updateSlide({
      id,
      title: body.title,
      mediaType: body.mediaType,
      isEnabled: parseBoolean(body.isEnabled),
      startAt: body.startAt,
      endAt: body.endAt,
      mediaUrl,
    });

    if (file) {
      await storageService.deleteSlide({ existingSlide });
    }

    res.status(200).json({
      success: true,
      message: "Slide atualizado com sucesso",
      data: updatedSlide,
    });
  } catch (err) {
    next(err);
  }
};

exports.deleteSlide = async (req, res, next) => {
  const id = req.params.id;

  try {
    const existingSlide = await slideService.getSlideById(id);

    await storageService.deleteSlide({ existingSlide });

    const deletedSlide = await slideService.deleteSlide(existingSlide._id);

    res.status(201).json({
      success: true,
      message: "Slide excluído",
      data: deletedSlide,
    });
  } catch (err) {
    next(err);
  }
};

exports.reorderSlides = async (req, res, next) => {
  const body = req.body;

  try {
    const validatedData = ReorderSchema.safeParse(body);
    if (!validatedData.success) {
      const errors = validatedData.error.issues.map((issue) => issue.message);

      const error = {
        message: errors,
        status: 400,
      };
      throw error;
    }

    const slides = await slideService.reorderSlides(validatedData.data.order);

    res.status(200).json({
      success: true,
      message: "Slides reordenados com sucesso",
      data: slides,
    });
  } catch (err) {
    next(err);
  }
};
