const { verifyAccessToken } = require("../features/auth/services/accessTokenService");
const { invalidToken, tokenExpired } = require("../core/ErrorObjects");

exports.authMiddleware = async (req, res, next) => {
  try {
    if (!req.headers.authorization) {
      const error = new Error("Token não encontrado");
      error.status = 401;
      throw error;
    }
    const token = req.headers.authorization.split(" ")[1];
    const validatedToken = verifyAccessToken(token);

    req.token = validatedToken;

    next();
  } catch (err) {
    // Sem JWT_SECRET o jsonwebtoken também lança JsonWebTokenError; é falha de configuração
    // do servidor, então segue como 500 em vez de virar 401 para todo usuário.
    if (!process.env.JWT_SECRET) return next(err);
    // Expirado tem mensagem própria: é o sinal para o cliente chamar /auth/refresh.
    if (err.name === "TokenExpiredError") return next(tokenExpired());
    if (err.name === "JsonWebTokenError" || err.name === "NotBeforeError") return next(invalidToken());
    next(err);
  }
};
