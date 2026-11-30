const { connectDb } = require("./config/db");
const { startSlideCleanupJob } = require("./core/jobs/slideCleanupJob");

const startServer = async (server) => {
  try {
    const connectedDb = await connectDb();
    if (connectedDb) {
      server.listen(process.env.PORT);
      console.log("Servidor iniciado na porta: " + process.env.PORT);
      startSlideCleanupJob();
    }
  } catch (err) {
    console.error("Erro ao iniciar o servidor: ", err.message);
    process.exit(1);
  }
};

module.exports = { startServer };
