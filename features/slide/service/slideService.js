const slideRepository = require("../repository/slideRepository");
const { SlideSchema } = require("../schema/slideSchema");

exports.createSlide = async (slideData) => {
  const validationStep = SlideSchema.safeParse(slideData);

  if (!validationStep.success) {
    throw {
      type: "VALIDATION_ERROR",
      status: 400,
      message: validationStep.error.issues[0].message,
    };
  }

  const data = validationStep.data;
  const order = await slideRepository.getNextOrder();

  const newSlide = await slideRepository.createSlide({ ...data, order });

  return newSlide;
};

exports.getSlides = async () => {
  const slides = await slideRepository.getSlides();

  const now = new Date();

  const slideStructured = slides.map((item) => {
    let status;

    if (!item.isEnabled) {
      status = "disabled";
    } else if (now < item.startAt) {
      status = "scheduled";
    } else if (now > item.endAt) {
      status = "expired";
    } else {
      status = "active";
    }

    return {
      ...item,
      status,
    };
  });

  return slideStructured;
};

exports.getActiveSlides = async () => {
  const now = new Date();

  const activeSlides = await slideRepository.getActiveSlides(now);

  return activeSlides;
};

exports.getSlideById = async (id) => {
  const slide = await slideRepository.getById(id);

  if (!slide) {
    throw {
      status: 404,
      message: "Slide não encontrado",
    };
  }

  return slide;
};

exports.updateSlide = async (data) => {
  const existingSlide = await slideRepository.getById(data.id);

  if (!existingSlide) {
    throw {
      status: 404,
      message: "Slide não encontrado",
    };
  }

  const merged = {
    title: data.title !== undefined ? data.title : existingSlide.title,
    mediaUrl: data.mediaUrl !== undefined ? data.mediaUrl : existingSlide.mediaUrl,
    mediaType: data.mediaType !== undefined ? data.mediaType : existingSlide.mediaType,
    isEnabled: data.isEnabled !== undefined ? data.isEnabled : existingSlide.isEnabled,
    startAt: data.startAt !== undefined ? data.startAt : existingSlide.startAt,
    endAt: data.endAt !== undefined ? data.endAt : existingSlide.endAt,
  };

  const validationStep = SlideSchema.safeParse(merged);

  if (!validationStep.success) {
    throw {
      type: "VALIDATION_ERROR",
      status: 400,
      message: validationStep.error.issues[0].message,
    };
  }

  const updatedSlide = await slideRepository.updateSlide({ id: data.id, ...validationStep.data });

  return updatedSlide;
};

exports.deleteSlide = async (id) => {
  const deletedSlide = await slideRepository.deleteSlide(id);

  if (!deletedSlide) {
    throw {
      status: 404,
      message: "Slide não encontrado",
    };
  }

  return deletedSlide;
};

exports.reorderSlides = async (orderedIds) => {
  const existingIds = await slideRepository.getAllIds();

  const sameSize = existingIds.length === orderedIds.length;
  const sameSet = sameSize && existingIds.every((id) => orderedIds.includes(id));

  if (!sameSet) {
    throw {
      status: 400,
      message: "A lista de ordenação precisa conter exatamente os slides existentes",
    };
  }

  await slideRepository.reorderSlides(orderedIds);

  return await exports.getSlides();
};
