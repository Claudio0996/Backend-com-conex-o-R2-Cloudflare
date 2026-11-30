---
title: 'Restaurar a sessão ao recarregar a página enquanto o refresh token for válido'
type: feature
ticket: ''
created: '2026-11-30'
status: built
baseline_revision: 'e6803ea6aeeeee273623712c126f1e55aa9deb2e'
route: oneshot
route_source: pinned
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** O access token do front vive só em memória e nada chama `/auth/refresh` ao abrir a app, então F5 ou nova aba mandam o usuário para o login mesmo com o cookie de refresh válido. Além disso, `POST /auth/refresh` devolve só o `token`, sem o `user` que o front precisa para montar a sessão.

**Approach:** Backend: `/auth/refresh` passa a devolver também o `user` (sem `passwordHash`), e responde 401 quando o usuário do token não existe mais. Front (`frontend-of-tv`, edição autorizada pelo usuário): ao montar o `AuthContext`, chama o refresh pelo mesmo caminho com dedupe/Web Lock do interceptor; sucesso monta a sessão, falha deixa deslogado sem aviso de "sessão expirou"; `PrivateRoute` espera essa restauração antes de redirecionar.

**Success signal:** Logado em `/admin`, dar F5 mantém o usuário em `/admin`; sem cookie válido, F5 em `/admin` leva ao login sem mensagem de sessão expirada.

</frozen-after-approval>

## Code Map

- `backend-of-tv/features/auth/services/authService.js:64` `refreshSession` -- adicionar `user` seguro; 401 se usuário nulo.
- `backend-of-tv/features/auth/controller/authController.js:81` -- incluir `user` no `data` da resposta.
- `backend-of-tv/tests/refreshSession.test.js` -- cobrir `user` na resposta e usuário apagado.
- `frontend-of-tv/src/shared/apiClient.js:29` `refreshAccessToken` -- passa a resolver `{ token, user }`; exportar `restoreSession` reutilizando o mesmo `refreshPromise`/lock.
- `frontend-of-tv/src/features/auth/context/{authContextInstance.js,authReducer.js,AuthContext.jsx}` -- estado `isRestoring`, ação `RESTORE_SESSION`/`RESTORE_FAILED`, efeito de restauração no mount.
- `frontend-of-tv/src/app/PrivateRoute.jsx` -- não redirecionar enquanto `isRestoring`.
- Não tocar: `LoginPage.jsx`, `router.jsx` (têm trabalho do usuário não commitado no front).

## Implementation Notes

- Backend: `refreshSession` devolve `user` sem `passwordHash`; usuário inexistente → revoga as sessões dele e 401 (resolve item adiado do plano anterior). Testes: 12/12.
- Front: `refreshAccessToken` virou `refreshSession` (resolve `{ user, token }`), com `restoreSession` exportado; estado `isRestoring` + ações `RESTORE_SESSION`/`RESTORE_FAILED`.
- Após a revisão, a restauração saiu do `AuthContext` e foi para o `PrivateRoute`: só rotas privadas tentam recuperar a sessão.
- Front não commitado: o repositório tem trabalho do usuário em andamento em outros arquivos.

## Verification

**Commands:**
- `npm test` (backend) -- todos passam.
- `npm run lint` e `npm run build` (frontend) -- sem erros novos.

## Review Triage Log

Quick review — medium 1 · low 1 · deferred 1.

- **Restauração em toda página (player `/slides`, login) rotaciona o refresh a cada carga; sem Web Locks, duas abas podem disparar a reuse detection** — medium, patch. Confirmado: o efeito estava no `AuthContext`, que envolve todas as rotas. Movido para `PrivateRoute`; comentário do lock corrigido.
- **Corrida login × restauração sobrescreve o cookie novo com um já revogado** — low, resolvido pelo mesmo patch: a tela de login não dispara mais restauração, então as duas chamadas não ocorrem juntas.
- **Falha de rede/5xx na restauração é tratada como "sem sessão" e manda para o login** — medium, defer. Antes desta mudança o F5 sempre deslogava, então não é regressão; tratar exige distinguir 401 de outros erros e definir retry/mensagem.
