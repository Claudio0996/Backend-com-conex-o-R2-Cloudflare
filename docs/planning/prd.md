# PRD — OF TV Backend

**Status:** Draft v1 (incremental — mais funcionalidades serão adicionadas pelo time em rodadas seguintes)
**Fonte:** `docs/planning/project-brief.md` + leitura do código atual + análise de pontos cegos (John, PM)

## 1. Contexto

O backend OF TV gerencia slides de mídia exibidos publicamente e autentica os usuários que os administram. Hoje existe CRUD básico de slides e autenticação via JWT + refresh token, mas sem papéis de usuário, sem ordenação manual de slides e com lacunas de validação e segurança identificadas na análise abaixo.

## 2. Objetivos desta rodada

1. Fechar as lacunas de segurança e de regras de negócio levantadas na análise do brief.
2. Adicionar ordenação manual dos slides no admin.
3. Tornar a edição de slides completa e consistente com a criação.

## 3. Funcionalidades novas

### 3.1 Ordenação de slides no admin — ✅ implementado

**Regra de negócio (confirmada):** o admin define a ordem de exibição; o slide marcado como primeiro aparece sempre primeiro, tanto em `GET /slides` (admin) quanto em `GET /active-slides` (rota pública/TV) — é a mesma fonte de dado, a ordem precisa ser uma só. Confirmado também que a ordem é global (sem agrupamento).

**Implementado:**
- Campo `order` (inteiro) no `Slide`, com índice (`features/slide/model/slideModel.js`).
- `POST /slide` atribui `order` = maior valor atual + 1 (novo slide sempre entra no final).
- Nova rota `PATCH /slides/reorder` (editor/admin), corpo `{ "order": [id1, id2, ...] }` — reindexa `0..n-1` na ordem recebida. Valida que a lista contém exatamente o conjunto de IDs existentes (nem falta, nem sobra) antes de aplicar.
- `GET /slides` e `GET /active-slides` agora ordenam por `order` ascendente (`features/slide/repository/slideRepository.js`).
- Migração `scripts/migrate-assign-slide-order.js` — atribui `order` aos slides existentes com base na ordenação atual (`startAt` desc), precisa rodar uma vez em produção antes do deploy (o campo é `required`).

### 3.2 Edição de slides — ✅ implementado

**Implementado:**
- `PUT /slide/:id` agora mescla o payload recebido com o slide existente e valida o resultado final contra o `SlideSchema` completo (inclui `startAt < endAt`) antes de salvar — fecha o item 4.3. Campos não whitelistados (ex.: `order`) nunca chegam ao banco por essa rota; reordenar continua exclusivo do `PATCH /slides/reorder`.
- Suporta troca do arquivo de mídia: `uploadMiddleware` adicionado à rota (arquivo opcional). Se vier um arquivo novo, o backend sobe o novo arquivo no R2, só então atualiza o registro, e só então exclui o arquivo antigo (ordem pensada para nunca ficar sem mídia válida se um passo falhar no meio).
- Corrigidos de passagem dois bugs encontrados no mesmo código: `findOneAndUpdate` não tinha `{ new: true }` (a resposta devolvia o slide antigo, pré-edição); e o status de sucesso era `201` (criado) em vez de `200` (atualizado).

### 3.3 (placeholder) Próximas funcionalidades

O usuário indicou que vai detalhar mais funcionalidades em rodadas seguintes. Esta seção será expandida; não tratar o escopo acima como fechado.

## 4. Melhorias de segurança / produto (da análise do brief)

### 4.1 RBAC básico
Papéis (ex.: `admin`, `editor`, `viewer`) com autorização por rota, não apenas autenticação. Hoje qualquer usuário autenticado tem acesso total a qualquer slide.

### 4.2 Registro controlado
`POST /auth/register` hoje é público e sem aprovação — qualquer pessoa ganha acesso total ao painel ao se cadastrar. Avaliar convite, aprovação manual, ou restringir registro a um fluxo administrativo.

### 4.3 Validação simétrica entre criação e edição — ✅ implementado (ver 3.2)

### 4.4 Checagem de conteúdo do arquivo vs. `mediaType` declarado — ✅ implementado
`core/fileSignature.js` (novo) detecta o tipo real do arquivo pelos magic numbers (JPEG/PNG/GIF/MP4), ignorando o `Content-Type` do header (que o cliente controla). `middlewares/normalizeFileMiddleware.js` agora roda essa checagem depois do upload: rejeita (400) se o conteúdo real não bater com o `Content-Type` declarado, ou se não bater com o `mediaType` do corpo. Nota lateral encontrada: o filtro de upload nunca aceitou `image/gif` (`acceptedMimetypes` não inclui), então o valor `"gif"` do enum `mediaType` é inatingível via upload hoje — bug pré-existente, não é escopo desta rodada de segurança, fica registrado aqui.

### 4.5 Rate limiting e lockout em login/registro — ✅ implementado
`express-rate-limit` (novo pacote) via `middlewares/rateLimitMiddleware.js`: `/auth/login` limitado a 5 tentativas/15min, `/auth/register` a 5/hora, por IP.

### 4.6 Reuse detection no refresh token — ✅ implementado
`refreshTokenService.rotateToken`: quando a rotação atômica falha, busca o token mesmo assim; só trata como replay (e revoga todos os refresh tokens do usuário via `revokeAllByUser`) quando o token encontrado tem `replacedBy` preenchido — ou seja, foi especificamente substituído por uma rotação legítima e reapareceu depois. Um token revogado por login em outro dispositivo ou logout manual (`replacedBy` continua `null`) não dispara a revogação em massa.

**Bug encontrado e corrigido durante a implementação (achado pelo time do front):** a primeira versão tratava *qualquer* token com `revokedAt` preenchido como reuso — incluindo os revogados por `revokeAllToken` no login. Isso faria login em um segundo dispositivo (B) ser derrubado assim que o dispositivo A, com o cookie antigo, tentasse renovar — a sessão nova de B seria revogada junto. Corrigido para só considerar reuso quando `replacedBy` está preenchido.

### 4.7 Auditoria de autoria
Adicionar `createdBy`/`updatedBy` ao `Slide`, hoje não há rastro de quem criou ou alterou cada slide.

### 4.8 Consistência de contratos de erro — ✅ implementado (parcial)
Corrigido: excluir slide inexistente agora responde `404` (era `401`). Resto do contrato de erros não foi revisado nesta rodada.

### 4.9 Corrida na atribuição de `order` — ✅ implementado
`POST /slide` calculava `order` lendo o maior valor existente e somando 1, sem trava — duas criações concorrentes podiam cair no mesmo valor (achado pelo front). Substituído por um contador atômico dedicado (`core/counterModel.js`, incremento via `$findOneAndUpdate` com `$inc`), que nunca produz o mesmo valor duas vezes. A migração `scripts/migrate-assign-slide-order.js` agora também inicializa esse contador a partir do maior `order` já existente — rodar (de novo, se já tiver rodado a versão antiga) antes do próximo deploy.

## 5. Riscos / dependências

- RBAC (4.1) e auditoria (4.7) exigem mudança no modelo de usuário (`role`) e possivelmente migração de dados existentes.
- Sem suíte de testes automatizados hoje — risco de regressão ao tocar em `authMiddleware`, `refreshTokenService` e `slideService` nesta rodada.
- Duas migrações manuais pendentes de rodar em produção antes do próximo deploy: `scripts/migrate-existing-users-to-admin.js` e `scripts/migrate-assign-slide-order.js` (ambos os campos novos são `required`, então usuários/slides existentes ficam inválidos até a migração rodar).

## 6. Impacto no front-end (`frontend-of-tv`)

Levantamento feito lendo o front-end atual (somente leitura). Nenhuma das funcionalidades novas é só-backend — o front precisa de mudanças correspondentes:

### 6.1 Ordenação de slides (3.1)
- `SlideList.jsx` / `SlideItem.jsx` hoje não têm nenhum controle de ordem — a lista só renderiza na ordem que a API devolve.
- `Slider.jsx` (tela pública) percorre o array por índice (`currentIndex % length`), ou seja, a ordem de rotação na TV é 100% definida pela ordem que vem do backend.
- Precisa: UI de reordenação no admin (drag-and-drop ou botões sobe/desce) e uma função nova em `apiClient.js` para chamar a rota de reordenação (hoje não existe nada equivalente).

### 6.2 Edição de slides (3.2) — backend pronto, front pendente
- `apiClient.js` só tem `getSlides`, `getActiveSlides`, `deleteSlide`, `createSlide`, `loginUser` — **não existe função de update**.
- `SlideItem.jsx` só tem botão de excluir; não há ação de editar.
- `SlideModal.jsx` + `SlideForm.jsx` hoje só abrem no modo "Novo Slide".
- Precisa: botão/ação de editar no `SlideItem`, modo edição no `SlideModal`/`SlideForm` (formulário pré-preenchido, podendo trocar ou manter o arquivo de mídia, chamando `PUT /slide/:id` como `multipart/form-data`), e a função de update em `apiClient.js`.

### 6.3 RBAC (4.1)
- O front precisa saber o papel do usuário logado (via `useAuth`) para mostrar/esconder ações por papel (ex.: só admin vê excluir ou reordenar).

### 6.4 Reuse detection no refresh token (4.6)
- `apiClient.js` já trata `401` chamando `auth/refresh` no interceptor do axios. Com reuse detection no backend, o caso de sessão revogada por reuso precisa continuar caindo limpo em `REVOKE_DATA` (sem loop de retry).

## 7. Próximos passos

1. Resolver as questões abertas de 3.1 e 3.2 com o time.
2. Receber as funcionalidades adicionais mencionadas pelo usuário e atualizar a seção 3.3.
3. Quando o escopo estabilizar, quebrar em epics/stories (ex.: "Ordenação de slides", "Edição completa de slides", "RBAC", "Segurança de sessão").

---
*Documento incremental. Gerado sem o fluxo completo do BMad (`_bmad`/`uv` ainda não configurados neste projeto) — revisar como rascunho de trabalho, não como PRD formal validado.*
