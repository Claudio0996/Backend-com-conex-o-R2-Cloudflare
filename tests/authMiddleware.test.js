const { test } = require("node:test");
const assert = require("node:assert");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = "test-secret";

const { authMiddleware } = require("../middlewares/authMiddleware");

const payload = { id: "user-1", name: "Teste", role: "admin" };

const run = async (authorization) => {
  const req = { headers: authorization === undefined ? {} : { authorization } };
  let nextArg = "not-called";
  await authMiddleware(req, {}, (arg) => {
    nextArg = arg;
  });
  return { req, nextArg };
};

test("token válido: popula req.token e chama next sem erro", async () => {
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "60m" });
  const { req, nextArg } = await run(`Bearer ${token}`);

  assert.strictEqual(nextArg, undefined);
  assert.strictEqual(req.token.id, payload.id);
  assert.strictEqual(req.token.role, payload.role);
});

test("token expirado: 401 Token expirado", async () => {
  const token = jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET);
  const { nextArg } = await run(`Bearer ${token}`);

  assert.strictEqual(nextArg.status, 401);
  assert.strictEqual(nextArg.message, "Token expirado");
});

test("assinatura inválida: 401 Token inválido", async () => {
  const token = jwt.sign(payload, "outro-segredo", { expiresIn: "60m" });
  const { nextArg } = await run(`Bearer ${token}`);

  assert.strictEqual(nextArg.status, 401);
  assert.strictEqual(nextArg.message, "Token inválido");
});

test("token malformado: 401 Token inválido", async () => {
  const { nextArg } = await run("Bearer abc");

  assert.strictEqual(nextArg.status, 401);
  assert.strictEqual(nextArg.message, "Token inválido");
});

test("Bearer sem token: 401 Token inválido", async () => {
  const { nextArg } = await run("Bearer");

  assert.strictEqual(nextArg.status, 401);
  assert.strictEqual(nextArg.message, "Token inválido");
});

test("token ainda não válido (nbf futuro): 401 Token inválido", async () => {
  const token = jwt.sign(payload, process.env.JWT_SECRET, { notBefore: "10m" });
  const { nextArg } = await run(`Bearer ${token}`);

  assert.strictEqual(nextArg.status, 401);
  assert.strictEqual(nextArg.message, "Token inválido");
});

test("JWT_SECRET ausente no servidor: erro segue sem status 401", async () => {
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "60m" });
  const secret = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;
  try {
    const { nextArg } = await run(`Bearer ${token}`);

    assert.ok(nextArg instanceof Error);
    assert.notStrictEqual(nextArg.status, 401);
  } finally {
    process.env.JWT_SECRET = secret;
  }
});

test("sem header Authorization: 401 Token não encontrado", async () => {
  const { nextArg } = await run(undefined);

  assert.strictEqual(nextArg.status, 401);
  assert.strictEqual(nextArg.message, "Token não encontrado");
});
