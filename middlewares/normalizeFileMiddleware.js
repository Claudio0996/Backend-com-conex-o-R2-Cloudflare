const multer = require("multer");
const { detectRealMime } = require("../core/fileSignature");

const dataStorage = multer.memoryStorage();

const acceptedMimetypes = ["image/jpeg", "image/jpg", "video/mp4", "image/png"];

const mediaTypeByMime = {
  "image/jpeg": "image",
  "image/jpg": "image",
  "image/png": "image",
  "video/mp4": "video",
};

const upload = multer({
  storage: dataStorage,
  limits: {
    fileSize: 40 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (!acceptedMimetypes.includes(file.mimetype)) {
      cb(new Error("Tipo não permitido"), false);
      return;
    }
    cb(null, true);
  },
});

// Cruza o conteúdo real do arquivo (magic numbers) com o Content-Type declarado e com
// o mediaType informado no corpo, pra impedir um arquivo disfarçado de outro tipo.
const verifyFileContent = (req, res, next) => {
  if (!req.file) {
    return next();
  }

  const realMime = detectRealMime(req.file.buffer);

  if (!realMime || realMime !== req.file.mimetype) {
    const error = new Error("Conteúdo do arquivo não corresponde ao tipo declarado");
    error.status = 400;
    return next(error);
  }

  const expectedCategory = mediaTypeByMime[realMime];
  if (req.body.mediaType && req.body.mediaType !== expectedCategory) {
    const error = new Error("mediaType informado não corresponde ao arquivo enviado");
    error.status = 400;
    return next(error);
  }

  next();
};

module.exports = [upload.single("image"), verifyFileContent];
