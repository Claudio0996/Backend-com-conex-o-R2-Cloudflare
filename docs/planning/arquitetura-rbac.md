# Arquitetura — RBAC (papéis de usuário)

**Status:** Implementado no código. Falta rodar a migração em produção antes do deploy (ver abaixo) — ela não roda automaticamente.
**Relacionado a:** `docs/planning/prd.md` §4.1 (RBAC) e §4.2 (registro controlado).

## Decisões

1. **Papel embutido no JWT do access token** (não consulta o banco a cada request). Defasagem máxima de 60min numa troca de papel (TTL do access token); efeito imediato é possível forçando `RefreshTokenService.revokeAllToken(userId)`.
2. **3 papéis:** `viewer`, `editor`, `admin`.
3. **Matriz de permissão:**

   | Ação | viewer | editor | admin |
   |---|---|---|---|
   | `GET /slides` | ✅ | ✅ | ✅ |
   | `GET /active-slides` (pública) | — | — | — |
   | `POST /slide`, `PUT /slide/:id` | ❌ | ✅ | ✅ |
   | `DELETE /slide/:id` | ❌ | ❌ | ✅ |
   | gestão de usuários (futuro) | ❌ | ❌ | ✅ |

4. **Migração:** usuários existentes recebem `role: "admin"` (já tinham acesso total na prática).
5. **Registro (`POST /auth/register`) passa a criar usuários com `role: "viewer"`** por padrão — fecha parte do blind spot de registro público (ninguém se autopromove a admin se cadastrando). Promoção de papel fica para gestão de usuários (fora de escopo desta rodada — hoje não existe endpoint pra isso; um admin promoveria direto no banco até existir).

## Mudanças por arquivo

### `features/user/model/userModel.js`
Adicionar campo:
```js
role: {
  type: String,
  enum: ["viewer", "editor", "admin"],
  default: "viewer",
  required: true,
},
```

### Migração: `scripts/migrate-existing-users-to-admin.js`
Rodar **uma vez em produção, antes do deploy** desta mudança (usa o `MONGO_URI` do `.env`):
```
node scripts/migrate-existing-users-to-admin.js
```
Sem isso, usuários existentes ficam sem `role` até o próximo save — e como o campo é `required`, qualquer update neles falharia a validação até a migração rodar.

### `features/auth/services/accessTokenService.js`
```js
function createAccessToken({ userId, userName, role }) {
  return jwt.sign({ id: userId, name: userName, role }, process.env.JWT_SECRET, { expiresIn: "60m" });
}

exports.generateAccessToken = ({ userId, userName, role }) => {
  return createAccessToken({ userId, userName, role });
};
```
Todo chamador de `generateAccessToken` (`authService.registerUser`, `authService.loginUser`, `authService.refreshSession`) passa a enviar `role`. `refreshSession` hoje só recebe `userId`/`userName` de `RefreshTokenService.rotateToken` — precisa buscar o usuário (`UserService.findById` ou equivalente) pra pegar o `role` atual, já que o refresh token não guarda papel (correto: papel pode ter mudado desde o login).

### `core/ErrorObjects.js`
Novo erro, no padrão existente:
```js
exports.forbidden = () => {
  const error = new Error("Acesso não permitido para este papel");
  error.status = 403;
  return error;
};
```

### Novo: `middlewares/roleMiddleware.js`
```js
const { forbidden } = require("../core/ErrorObjects");

exports.requireRole = (...allowedRoles) => (req, res, next) => {
  if (!allowedRoles.includes(req.token.role)) {
    return next(forbidden());
  }
  next();
};
```
Sempre depois do `authMiddleware` na cadeia (depende de `req.token` já populado).

### `features/slide/routes/slideRoute.js`
```js
const { requireRole } = require("../../../middlewares/roleMiddleware");

router.get("/slides", authMiddleware, slideController.getSlides); // qualquer papel autenticado
router.get("/active-slides", slideController.getActiveSlides); // pública, sem mudança

router.post("/slide", authMiddleware, requireRole("editor", "admin"), uploadMiddleware, slideController.createSlide);
router.put("/slide/:id", authMiddleware, requireRole("editor", "admin"), slideController.updateSlide);
router.delete("/slide/:id", authMiddleware, requireRole("admin"), slideController.deleteSlide);
```

### `features/user/schemas/userSchema.js`
Sem mudança — `role` nunca vem do payload de registro (é sempre fixado como `"viewer"` no serviço, nunca aceito do cliente, pra ninguém conseguir se autopromover mandando `role: "admin"` no body).

### `features/user/service/userService.js`
```js
exports.createUser = async ({ userName, email, password }) => {
  // ...
  return await User.saveUser({ userName, email, passwordHash: hashedPassword, role: "viewer" });
};
```

## Impacto no front (`frontend-of-tv`)

Adicionar ao `contrato-backend.md` já entregue lá: o JWT decodificado (ou a resposta de login/register) passa a trazer `role`; `useAuth` deve expor isso para a UI condicionar ações (ex.: esconder botão de excluir para quem não é `admin`).

## Gestão de usuários (`features/user/routes/userRoute.js`)

Implementado junto, admin-only:

- `GET /users` — lista usuários (`userName`, `email`, `role`, sem `passwordHash`).
- `PATCH /users/:id/role` — corpo `{ "role": "viewer" | "editor" | "admin" }`, valida com `updateRoleSchema` (Zod). 404 (`notExistingUser`) se o `id` não existir.

Nenhuma das duas rotas é acessível por `viewer`/`editor` (`requireRole("admin")`).

## Fora de escopo desta rodada

- Aprovação/convite no registro (continua público, só com papel baixo por padrão).
- Proteção contra um admin remover o próprio papel de admin (sem checagem de "último admin restante") — não foi pedido, mas é um risco operacional conhecido caso só exista um admin no sistema.
