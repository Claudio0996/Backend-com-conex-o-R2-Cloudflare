const { test, beforeEach } = require("node:test");
const assert = require("node:assert");

process.env.JWT_SECRET = "test-secret";
process.env.REFRESH_TOKEN_TTL_MS = "86400000";

// Camada de banco substituída por stubs: os testes exercitam controller + services reais sem MongoDB.
const RefreshTokenRepository = require("../features/token/repositories/refreshTokenRepository");
const UserService = require("../features/user/service/userService");
const { verifyAccessToken } = require("../features/auth/services/accessTokenService");
const authController = require("../features/auth/controller/authController");

const userId = "64b000000000000000000001";
const expiresAt = new Date(Date.now() + 60_000);

const fakeRes = () => {
  const res = { cookies: {} };
  res.cookie = (name, value, options) => {
    res.cookies[name] = { value, options };
  };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  return res;
};

const callRefresh = async (cookies) => {
  const res = fakeRes();
  let nextArg = "not-called";
  await authController.refreshSession({ cookies }, res, (arg) => {
    nextArg = arg;
  });
  return { res, nextArg };
};

beforeEach(() => {
  RefreshTokenRepository.rotateTokenAtomic = async (oldToken) =>
    oldToken === "valido" ? { token: "valido", userId, expiresAt } : null;
  RefreshTokenRepository.findByToken = async () => null;
  RefreshTokenRepository.save = async (doc) => doc;
  RefreshTokenRepository.setReplacedToken = async () => ({});
  RefreshTokenRepository.revokeAllByUser = async () => ({ modifiedCount: 0 });
  UserService.findById = async () => ({ userName: "Teste", role: "editor" });
});

test("refresh válido: 200, novo access token e novo cookie", async () => {
  const { res, nextArg } = await callRefresh({ refreshToken: "valido" });

  assert.strictEqual(nextArg, "not-called");
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(verifyAccessToken(res.body.data.token).role, "editor");
  assert.ok(res.cookies.refreshToken.value);
  assert.notStrictEqual(res.cookies.refreshToken.value, "valido");
  assert.strictEqual(res.cookies.refreshToken.options.httpOnly, true);
});

test("refresh com cookie expirado ou revogado: 401", async () => {
  const { res, nextArg } = await callRefresh({ refreshToken: "expirado" });

  assert.strictEqual(res.statusCode, undefined);
  assert.strictEqual(nextArg.status, 401);
});

test("refresh sem cookie: 401", async () => {
  const { nextArg } = await callRefresh({});

  assert.strictEqual(nextArg.status, 401);
});
