---
title: 'Auto refresh do access token enquanto o refresh token for válido'
type: feature
ticket: ''
created: '2026-11-30'
status: built
baseline_revision: 'ecdda3315912b0b75b4295462afcef7ee2511077'
route: full
route_source: pinned
risk: high
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** O access token (JWT, 60 min) expira e a sessão quebra, mesmo com o refresh token (cookie httpOnly) ainda válido. Hoje `authMiddleware` deixa o `TokenExpiredError` do `jwt.verify` subir sem `status`, e o `errorMiddleware` responde **500** — então nenhum cliente consegue distinguir "token expirado, renove" de erro de servidor.

**Approach:** O backend só sinaliza: `authMiddleware` passa a responder **401** em toda falha de access token, com mensagem distinta para token expirado. A renovação fica com o interceptor de 401 do front (`apiClient.js`), que já chama `POST /auth/refresh` (rotação existente) e repete a requisição. Decisão do usuário: opção A (sem refresh transparente no backend, sem mudança no front).

**Success signal:** Com o access token expirado e o cookie `refreshToken` válido, o usuário continua usando rotas protegidas sem refazer login; com o refresh token expirado/revogado, recebe 401 e precisa logar de novo.

## Boundaries & Constraints

**Always:** Toda falha de verificação do access token responde 401 no formato do `errorMiddleware` (`{ success:false, message:[...], data:{} }`). Token expirado usa a mensagem `"Token expirado"`; assinatura inválida, malformado ou ausente usa `"Token inválido"` / `"Token não encontrado"`. Erros que não são de JWT continuam indo para `next(err)` intactos.

**Never:** Não renovar tokens dentro do `authMiddleware`; não mudar o TTL do access (60m) nem do refresh; não alterar `refreshTokenService.rotateToken` nem a reuse detection; não editar o `frontend-of-tv`; não expor detalhes internos do erro do `jsonwebtoken` na resposta.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Token válido | `Authorization: Bearer <jwt válido>` | `req.token` = payload, `next()` sem erro | No error expected |
| Token expirado | Bearer com JWT expirado | 401, `message: ["Token expirado"]` | front chama `/auth/refresh` |
| Assinatura inválida | JWT assinado com outro segredo | 401, `message: ["Token inválido"]` | — |
| Malformado | `Bearer abc` ou `Bearer` sem token | 401, `message: ["Token inválido"]` | — |
| Sem header | sem `Authorization` | 401, `message: ["Token não encontrado"]` (como hoje) | — |
| Refresh válido | `POST /auth/refresh` com cookie válido | 200, novo `token` + novo cookie (como hoje) | — |
| Refresh inválido | cookie expirado/revogado/ausente | 401 (como hoje) | front faz logout |

</frozen-after-approval>

## Code Map

- `middlewares/authMiddleware.js` -- valida `Authorization: Bearer`; ponto de mudança principal. Hoje não trata erros do `jwt.verify` (vira 500).
- `features/auth/services/accessTokenService.js` -- `verifyAccessToken` (jwt.verify) e `generateAccessToken` (60m). Reusar, não alterar TTL.
- `features/auth/services/authService.js:64` `refreshSession` -- rotação + novo access token; reusar como está.
- `features/token/service/refreshTokenService.js:37` `rotateToken` -- rotação atômica + reuse detection (revoga tudo quando `replacedBy` preenchido). Não enfraquecer.
- `features/auth/controller/authController.js:81` + `features/auth/routes/authRoute.js:9` -- `POST /auth/refresh` já existe e lê `req.cookies.refreshToken`.
- `core/ErrorObjects.js` -- fábricas de erro com `status`; adicionar aqui os novos erros.
- `middlewares/errorMiddleware.js` -- formata `{ success:false, message:[...], data:{} }` com `err.status || 500`.
- `app.js` -- CORS (`allowedHeaders`, sem `exposedHeaders`), `cookieParser`.
- Sem suíte de testes no projeto (`package.json` sem script `test`).

## Tasks & Acceptance

**Execution:**
- [x] `core/ErrorObjects.js` -- adicionar `tokenExpired()` (Error "Token expirado", status 401), no mesmo padrão das fábricas existentes -- mensagem própria para o front distinguir.
- [x] `middlewares/authMiddleware.js` -- no `catch`, mapear `err.name === "TokenExpiredError"` para `tokenExpired()` e `JsonWebTokenError`/`NotBeforeError` para `invalidToken()`; demais erros seguem para `next(err)` sem mudança -- corrige o 500 atual.
- [x] `tests/authMiddleware.test.js` -- testes com `node:test` + `node:assert` (sem dependência nova), chamando `authMiddleware` com `req`/`next` falsos e `JWT_SECRET` definido no próprio teste, cobrindo cada linha da matriz do middleware -- o projeto não tem testes; esta é a rede mínima.
- [x] `tests/refreshSession.test.js` -- cobre as linhas "Refresh válido/inválido" da matriz: controller + services reais, com `refreshTokenRepository` e `UserService.findById` substituídos por stubs (sem MongoDB).
- [x] `package.json` -- script `"test": "node --test \"tests/**/*.test.js\""` -- roda a suíte acima.

**Acceptance Criteria:**
- Given um access token expirado e um cookie `refreshToken` válido, when o cliente chama uma rota protegida e depois `POST /auth/refresh`, then a rota responde 401 "Token expirado", o refresh responde 200 com novo token, e a mesma rota com o novo token responde 200.
- Given o servidor rodando, when qualquer rota protegida recebe um token inválido ou expirado, then a resposta nunca é 500.

## Implementation Notes

- Implementado nesta sessão, sem subagente (decisão do usuário).
- `node --test tests/` não aceita diretório no Node 24 (tentou carregar `tests` como módulo); trocado pelo glob `"tests/**/*.test.js"`.
- Teste extra além da matriz: `nbf` futuro (`NotBeforeError`) → 401 "Token inválido".
- Auditoria da matriz: todas as 7 linhas cobertas; `npm test` 11/11 passando após os patches da revisão.

## Plan Change Log

## Review Triage Log

**Pass 1** (thorough; lenses: blind-hunter, edge-case-hunter, verification-gap, intent-alignment) — high 0 · medium 1 · low 9 · maybe-false 1 · false 0. Sem intent_gap/bad_plan; 2 patches, 3 defers.

| # | Lens | Finding | Verdict | Route | Evidence / action |
|---|------|---------|---------|-------|-------------------|
| 1 | blind, edge | `JWT_SECRET` ausente vira 401 "Token inválido" para todos | medium | patch | `jsonwebtoken/verify.js:113` lança `JsonWebTokenError('secret or public key must be provided')`, que o novo catch mapeava. Patch: sem `JWT_SECRET` o erro segue intacto (500); teste novo. |
| 2 | blind, verification-gap | Comentário diz que a ordem importa por herança, mas a checagem é por `err.name` exato | low | patch | Comparação por nome não depende de herança. Comentário removido. |
| 3 | blind | Front só distingue expirado comparando string em PT; sugerido `code`/`WWW-Authenticate` | low | reject | Intenção pede "mensagem distinta"; o interceptor do front reage a 401 (PRD §6.4) e nenhum consumidor do texto foi mostrado. Adicionar código é superfície pública nova. |
| 4 | blind | Esquema do header não é checado (`Basic <jwt>` aceito) | low | defer | Pré-existente (`split(" ")[1]` já estava no baseline). |
| 5 | blind | "Token não encontrado" construído inline, fora de `ErrorObjects` | low | reject | Cosmético e pré-existente; sem dano nomeado. |
| 6 | blind | Testes de refresh não cobrem reuse detection, separação expirado/revogado, `setReplacedToken`, `expiresAt`, opções do cookie | low | reject | Código de refresh não foi alterado; testes cobrem as linhas da matriz (200 / 401). Lacuna de cobertura de código pré-existente, não defeito desta mudança. |
| 7 | blind | Stubs sobrescrevem exports e não restauram | low | reject | Cada arquivo roda em processo próprio no `node --test`; nenhum teste atual depende dos originais. Fix (migrar para `mock.method`) é mais que correção direta. |
| 8 | blind, edge | Glob em `node --test` exige Node ≥ 21; sem `engines` | low | reject | Em Node antigo o comando falha de forma visível (arquivo não encontrado), não silenciosa; ambiente atual é Node 24. |
| 9 | blind | Teste "Bearer sem token" depende da mensagem da lib; `""`/`"Bearer "` não testados | low | reject | `"Bearer "` → `split` dá `""` → `jwt must be provided` → 401, mesma rota já testada; header vazio cai em "Token não encontrado". Matriz atendida. |
| 10 | edge | Usuário apagado após emissão: `refreshSession` faz `user.userName` em `null` → 500 depois de rotacionar o token | medium | defer | Pré-existente em `authService.js:66-71`, não alterado por esta mudança. |
| 11 | edge, intent | Requisições paralelas com access expirado disparam dois `/auth/refresh` com o mesmo cookie; o segundo cai na reuse detection e revoga todas as sessões | maybe-false (high se real) | defer | Depende de o interceptor do `frontend-of-tv/apiClient.js` serializar o refresh; front não foi lido (fora da pasta). Exposto por esta mudança: antes o expirado dava 500 e o interceptor não disparava. |
| 12 | intent | Testes são unitários (middleware/controller), não HTTP ponta a ponta | low | reject | `errorMiddleware` repassa `err.status`/`err.message` sem transformação (`middlewares/errorMiddleware.js:4`); o elo restante é o front, coberto pelo #11. |

## Design Notes

`jsonwebtoken` 9 lança `TokenExpiredError` (subclasse de `JsonWebTokenError`) e `NotBeforeError`; checar `TokenExpiredError` primeiro. Formato:

```js
} catch (err) {
  if (err.name === "TokenExpiredError") return next(tokenExpired());
  if (err.name === "JsonWebTokenError" || err.name === "NotBeforeError") return next(invalidToken());
  next(err);
}
```

## Verification

**Commands:**
- `npm test` -- expected: todos os testes de `tests/authMiddleware.test.js` passam.

**Manual checks (if no CLI):**
- Com `JWT_SECRET` do `.env`, gerar um JWT com `expiresIn: "1s"`, esperar 2s e chamar `GET /slides` com ele: 401 `["Token expirado"]`.
