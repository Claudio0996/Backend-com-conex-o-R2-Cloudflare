- source_plan: `_bmad-output/plan-auto-refresh-token.md`
  summary: Verificar se o interceptor de 401 do frontend-of-tv (apiClient.js) serializa as chamadas a /auth/refresh; se não, requisições paralelas com access token expirado derrubam todas as sessões do usuário via reuse detection.
  evidence: maybe-false, severidade high se real. `refreshTokenService.rotateToken` revoga tudo quando recebe um token já substituído (`replacedBy`); com esta mudança o token expirado passa a dar 401 e aciona o interceptor. Resolve-se lendo apiClient.js (fila/promise única de refresh) ou adicionando janela de tolerância no backend.
- source_plan: `_bmad-output/plan-auto-refresh-token.md`
  summary: `authService.refreshSession` não trata usuário inexistente; `user.userName` em null gera 500 depois que o refresh token antigo já foi revogado.
  evidence: pré-existente em features/auth/services/authService.js:66-71; `UserService.findById` retorna null para usuário apagado.
- source_plan: `_bmad-output/plan-auto-refresh-token.md`
  summary: `authMiddleware` não valida o esquema do header Authorization (aceita `Basic <jwt>` ou `Token <jwt>` como Bearer).
  evidence: pré-existente, `req.headers.authorization.split(" ")[1]` sem checar o prefixo `Bearer`.
