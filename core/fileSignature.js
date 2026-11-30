const SIGNATURES = [
  { mime: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
  { mime: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: "image/gif", bytes: [0x47, 0x49, 0x46, 0x38] },
];

const matchesSignature = (buffer, bytes) => bytes.every((byte, index) => buffer[index] === byte);

// Detecta o tipo real do arquivo pelos primeiros bytes (magic numbers), ignorando
// o Content-Type declarado pelo cliente, que é só um header HTTP e pode ser forjado.
exports.detectRealMime = (buffer) => {
  for (const { mime, bytes } of SIGNATURES) {
    if (buffer.length >= bytes.length && matchesSignature(buffer, bytes)) {
      return mime;
    }
  }

  // MP4/ISO base media: tamanho da box (4 bytes) seguido de "ftyp" no offset 4.
  if (buffer.length >= 8 && buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    return "video/mp4";
  }

  return null;
};
