const slideRepository = require("../repository/slideRepository");
const storageService = require("../../../core/storage/storageService");

const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// Remove slides expirados há mais de RETENTION_DAYS dias que ninguém editou nesse período.
// Apaga primeiro no Mongo (delete condicional) e só então o arquivo no R2: se o R2 falhar,
// sobra um arquivo órfão no bucket, o que é melhor que um slide apontando para mídia apagada.
exports.removeStaleExpiredSlides = async ({ now = new Date() } = {}) => {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * DAY_MS);
  const candidates = await slideRepository.findStaleExpired(cutoff);

  const result = { removed: 0, failed: 0 };

  for (const slide of candidates) {
    try {
      const deleted = await slideRepository.deleteStaleById(slide._id, cutoff);
      // null: foi reativado/editado ou já removido por outra execução.
      if (!deleted) continue;

      try {
        await storageService.deleteSlide({ existingSlide: deleted });
      } catch (err) {
        result.failed++;
        console.error(
          `Slide expirado ${slide._id} removido do banco, mas o arquivo ficou órfão no R2 (${deleted.mediaUrl}):`,
          err?.message || err,
        );
        continue;
      }

      result.removed++;
    } catch (err) {
      result.failed++;
      console.error(`Falha ao remover slide expirado ${slide._id}:`, err?.message || err);
    }
  }

  return result;
};
