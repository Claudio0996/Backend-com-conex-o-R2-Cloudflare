const { removeStaleExpiredSlides } = require("../../features/slide/service/slideCleanupService");

const INTERVAL_MS = 6 * 60 * 60 * 1000;

let running = false;

const runOnce = async () => {
  // Evita duas execuções sobrepostas caso uma demore mais que o intervalo.
  if (running) return;
  running = true;

  try {
    const { removed, failed } = await removeStaleExpiredSlides();
    if (removed || failed) {
      console.log(`Limpeza de slides expirados: ${removed} removido(s), ${failed} falha(s)`);
    }
  } catch (err) {
    console.error("Erro na limpeza de slides expirados:", err?.message || err);
  } finally {
    running = false;
  }
};

// Roda ao subir o servidor (cobre hospedagens que hibernam) e depois a cada 6h.
const startSlideCleanupJob = () => {
  runOnce();
  const timer = setInterval(runOnce, INTERVAL_MS);
  timer.unref();
  return timer;
};

module.exports = { startSlideCleanupJob, runOnce };
