# Documentação técnica — OF TV Backend

Este documento explica **como o backend funciona por dentro**: o caminho de uma requisição, como o login e a sessão são mantidos, como os slides são criados, exibidos e apagados, e as rotinas automáticas (cache e limpeza). Para instalar e rodar o projeto, veja o [README](../README.md).

---

## Sumário

1. [Visão geral](#1-visão-geral)
2. [Organização das pastas](#2-organização-das-pastas)
3. [O caminho de uma requisição](#3-o-caminho-de-uma-requisição)
4. [Autenticação e sessão](#4-autenticação-e-sessão)
5. [Papéis e permissões](#5-papéis-e-permissões)
6. [Slides](#6-slides)
7. [Cache de slides](#7-cache-de-slides)
8. [Limpeza automática de slides expirados](#8-limpeza-automática-de-slides-expirados)
9. [Tratamento de erros](#9-tratamento-de-erros)
10. [Referência de endpoints](#10-referência-de-endpoints)
11. [Testes](#11-testes)
12. [Variáveis de ambiente](#12-variáveis-de-ambiente)

---

## 1. Visão geral

O sistema exibe **slides** (imagens e vídeos) em TVs. Há dois tipos de cliente:

- **Player da TV** — página pública que pergunta ao backend, a cada 5 segundos, quais slides estão ativos agora.
- **Painel admin** — área com login onde usuários criam, editam, reordenam e apagam slides, e onde o admin gerencia os papéis dos usuários.

```mermaid
flowchart LR
    TV[Player da TV] -- GET /active-slides --> API
    Admin[Painel admin] -- login, CRUD de slides --> API
    API[Backend Express] --> Mongo[(MongoDB<br/>dados)]
    API --> R2[(Cloudflare R2<br/>arquivos de mídia)]
    TV -- baixa a mídia direto --> R2
```

- **MongoDB** guarda os dados: usuários, slides e refresh tokens.
- **Cloudflare R2** guarda os arquivos de imagem e vídeo. O banco guarda só a URL pública (`mediaUrl`); a TV baixa o arquivo direto do R2, sem passar pelo backend.

---

## 2. Organização das pastas

O código é dividido por **funcionalidade** (`features/`), e cada funcionalidade é dividida em **camadas**, sempre na mesma ordem:

```
rota  →  middleware(s)  →  controller  →  service  →  repository  →  model (MongoDB)
```

| Camada | Responsabilidade | Exemplo |
|---|---|---|
| **routes** | Liga URL + método HTTP aos middlewares e ao controller | `features/slide/routes/slideRoute.js` |
| **controller** | Lê a requisição (`req`), chama os services e monta a resposta (`res`) | `features/slide/controller/slideController.js` |
| **service** | Regras de negócio e validação (Zod) | `features/slide/service/slideService.js` |
| **repository** | Única camada que fala com o banco | `features/slide/repository/slideRepository.js` |
| **model** | Formato do documento no MongoDB (Mongoose) | `features/slide/model/slideModel.js` |

```
backend-of-tv/
├── index.js                 # ponto de entrada: carrega .env e sobe o servidor
├── server.js                # conecta no banco, abre a porta, inicia a limpeza automática
├── app.js                   # monta o Express: CORS, cookies, rotas, middleware de erro
├── config/db.js             # conexão com o MongoDB
├── core/                    # peças compartilhadas
│   ├── ErrorObjects.js      # erros padronizados (401, 403, 404...)
│   ├── httpOnlyCookies.js   # grava o cookie do refresh token
│   ├── fileSignature.js     # descobre o tipo real do arquivo pelos primeiros bytes
│   ├── counterModel.js      # contador atômico (posição de novos slides)
│   ├── cache/memoryCache.js # cache em memória (ver seção 7)
│   ├── jobs/slideCleanupJob.js  # agenda a limpeza (ver seção 8)
│   └── storage/             # upload/remoção de arquivos no R2
├── middlewares/             # auth, papéis, upload, rate limit, erros
├── features/
│   ├── auth/                # cadastro, login, refresh
│   ├── security/            # hash de senha (bcrypt)
│   ├── token/               # refresh tokens no banco
│   ├── user/                # listagem e papéis de usuários
│   └── slide/               # slides + limpeza automática
├── scripts/                 # migrações de dados rodadas à mão
└── tests/                   # testes automatizados (node:test)
```

---

## 3. O caminho de uma requisição

Exemplo: o admin edita um slide (`PUT /slide/:id`).

```mermaid
sequenceDiagram
    participant F as Front
    participant R as slideRoute
    participant A as authMiddleware
    participant P as requireRole
    participant U as upload (multer)
    participant C as slideController
    participant S as slideService
    participant Rep as slideRepository
    participant DB as MongoDB
    participant R2 as R2

    F->>R: PUT /slide/:id (Bearer token + arquivo)
    R->>A: valida o JWT
    A->>P: papel é editor ou admin?
    P->>U: lê o arquivo e confere o tipo real
    U->>C: updateSlide
    C->>S: getSlideById
    C->>R2: envia o arquivo novo (se houver)
    C->>S: updateSlide (valida com Zod)
    S->>Rep: updateSlide
    Rep->>DB: findOneAndUpdate
    C->>R2: apaga o arquivo antigo (se trocou)
    C-->>F: 200 { success, message, data }
```

Se qualquer etapa lança um erro, ele cai no `errorMiddleware` (seção 9), que devolve a resposta de erro padrão.

---

## 4. Autenticação e sessão

A sessão usa **dois tokens**:

| Token | O que é | Onde fica | Validade |
|---|---|---|---|
| **Access token** | JWT assinado com `JWT_SECRET`, com `id`, `name` e `role` | Só na memória do front, enviado no header `Authorization: Bearer ...` | 60 minutos |
| **Refresh token** | Texto aleatório de 64 caracteres, salvo no MongoDB | Cookie `refreshToken` (`httpOnly`, `secure`, `sameSite=none`) — o JavaScript do front não consegue lê-lo | `REFRESH_TOKEN_TTL_MS` |

O access token é curto e não consulta o banco (a validação é só a assinatura). O refresh token é longo e fica protegido no cookie; ele só serve para pedir um novo access token.

### 4.1 Login

`POST /auth/login` → `authController.loginUser` → `authService.loginUser`

1. Valida e-mail e senha com Zod.
2. Busca o usuário e compara a senha com **bcrypt** (a senha recebe um `PEPPER` antes do hash).
3. **Revoga todos os refresh tokens anteriores** do usuário (um login novo derruba as sessões antigas).
4. Gera um access token e um refresh token novo.
5. Responde `{ user, token }` e grava o refresh token no cookie.

O login tem **rate limit**: 5 tentativas a cada 15 minutos por IP (cadastro: 5 por hora).

### 4.2 Renovação automática (refresh)

Quando o access token vence, o backend responde **401 "Token expirado"**. O front intercepta esse 401, chama `POST /auth/refresh` (o navegador manda o cookie sozinho) e repete a requisição original com o token novo. O usuário não percebe nada.

```mermaid
sequenceDiagram
    participant F as Front
    participant API as Backend
    participant DB as MongoDB

    F->>API: GET /slides (token vencido)
    API-->>F: 401 "Token expirado"
    F->>API: POST /auth/refresh (cookie)
    API->>DB: revoga o token antigo e cria um novo (rotação)
    API-->>F: { user, token } + cookie novo
    F->>API: GET /slides (token novo)
    API-->>F: 200
```

**Rotação:** cada refresh token só pode ser usado **uma vez**. Ao usar, ele é revogado (`revokedAt`) e aponta para o substituto (`replacedBy`). O novo herda a mesma data de expiração, então a sessão não dura para sempre: quando o refresh token original expira, o usuário precisa logar de novo.

**Detecção de reuso:** se alguém apresenta um token que **já foi substituído**, isso indica que ele pode ter sido roubado (o dono legítimo já trocou por um mais novo). Nesse caso o backend **revoga todas as sessões do usuário**. Um token revogado por logout ou por novo login (sem `replacedBy`) só é recusado, sem derrubar o resto.

**Usuário apagado:** se o refresh é válido mas o usuário não existe mais, o backend revoga as sessões dele e responde 401.

### 4.3 Recarregar a página (F5)

O access token vive só na memória do front, então um F5 o perde. Ao abrir uma rota privada, o front chama `/auth/refresh`; como a resposta traz `{ user, token }`, a sessão é restaurada pelo cookie sem pedir login. O player público e a tela de login **não** fazem isso, para não trocar o refresh token à toa.

### 4.4 Arquivos envolvidos

| Arquivo | Função |
|---|---|
| `middlewares/authMiddleware.js` | Lê o `Bearer`, valida o JWT e coloca os dados em `req.token`. Diferencia "expirado" de "inválido" |
| `features/auth/services/authService.js` | Cadastro, login e refresh |
| `features/auth/services/accessTokenService.js` | Gera e valida o JWT |
| `features/token/service/refreshTokenService.js` | Cria, rotaciona e revoga refresh tokens; detecção de reuso |
| `features/token/repositories/refreshTokenRepository.js` | Consultas ao banco, incluindo a rotação atômica (`findOneAndUpdate`) |
| `features/security/services/passwordService.js` | Hash e comparação de senha |
| `core/httpOnlyCookies.js` | Grava o cookie do refresh token |

---

## 5. Papéis e permissões

Cada usuário tem um `role`. Todo cadastro novo nasce como `viewer`.

| Papel | Pode |
|---|---|
| `viewer` | Ver a lista de slides no painel |
| `editor` | Tudo do viewer + criar, editar e reordenar slides |
| `admin` | Tudo do editor + apagar slides, listar usuários e mudar papéis |

O controle é feito por `middlewares/roleMiddleware.js`. O papel vem de dentro do JWT, então não há consulta ao banco:

```js
router.delete("/slide/:id", authMiddleware, requireRole("admin"), slideController.deleteSlide);
```

> Como o papel está no JWT, uma mudança de papel só vale para o usuário afetado no próximo refresh (até 60 minutos).

---

## 6. Slides

### 6.1 O que é um slide

| Campo | Tipo | Significado |
|---|---|---|
| `title` | texto (mín. 5) | Nome do slide |
| `mediaUrl` | texto | URL pública do arquivo no R2 |
| `mediaType` | `image` \| `video` \| `gif` | Tipo da mídia |
| `isEnabled` | booleano | Liga/desliga manual |
| `startAt` / `endAt` | data | Janela em que o slide aparece na TV |
| `order` | número | Posição na fila de exibição |
| `createdAt` / `updatedAt` | data | Preenchidos automaticamente pelo Mongoose |

### 6.2 Status (calculado, não salvo)

O status que o painel mostra é calculado a cada leitura, comparando com o horário atual:

| Status | Quando |
|---|---|
| `disabled` | `isEnabled = false` |
| `scheduled` | ainda não chegou o `startAt` |
| `expired` | já passou o `endAt` |
| `active` | está dentro da janela e ligado |

A TV (`GET /active-slides`) recebe apenas os slides `active`, na ordem definida.

### 6.3 Criar

`POST /slide` (multipart, campo de arquivo `image`)

1. **Upload em memória** (multer, até 40 MB). Tipos aceitos: JPEG, PNG e MP4.
2. **Verificação do conteúdo real**: `core/fileSignature.js` lê os primeiros bytes do arquivo ("magic numbers") e confere se batem com o tipo declarado. Isso impede, por exemplo, um executável renomeado para `.png`.
3. O arquivo vai para o **R2** com um nome aleatório (UUID) e o backend recebe a URL pública.
4. Os dados são validados com Zod (`startAt` não pode ser depois de `endAt`).
5. O slide recebe a próxima posição de um **contador atômico** (`core/counterModel.js`), evitando que dois slides criados ao mesmo tempo fiquem com a mesma posição.

### 6.4 Editar

`PUT /slide/:id` — só os campos enviados mudam. Se vier um arquivo novo, ele é enviado ao R2, o slide passa a apontar para ele e **o arquivo antigo é apagado** do R2.

### 6.5 Reordenar

`PATCH /slides/reorder` com `{ "order": [ids...] }`. A lista precisa conter **exatamente todos** os slides existentes. As posições são gravadas de uma vez (`bulkWrite`). Reordenar **não** altera o `updatedAt` dos slides, para não interferir na limpeza automática (seção 8).

### 6.6 Apagar

`DELETE /slide/:id` (só admin) — apaga o arquivo no R2 e depois o documento no MongoDB.

---

## 7. Cache de slides

**Problema:** cada TV pede os slides ativos a cada 5 segundos, e o painel admin também consulta a lista a cada 5 segundos. Sem cache, cada pedido seria uma ida e volta ao MongoDB remoto, mesmo sem nada ter mudado.

**Solução:** a lista completa de slides fica guardada na memória do servidor (`core/cache/memoryCache.js`, usada em `features/slide/repository/slideRepository.js`).

```mermaid
flowchart TD
    Req[GET /active-slides ou /slides] --> Valid{Lista em cache<br/>e com menos de 30s?}
    Valid -- sim --> Filter[Filtra por horário<br/>e responde]
    Valid -- não --> Load[Busca no MongoDB<br/>uma única vez]
    Load --> Save[Guarda no cache] --> Filter
    Write[Criar / editar / apagar /<br/>reordenar / limpeza] --> Inv[Descarta o cache]
```

Regras importantes:

- **Escritas descartam o cache na hora.** Toda função de escrita do repositório passa pelo helper `writing(...)`, que invalida o cache ao terminar — mesmo se a escrita falhar no meio. A próxima leitura já busca os dados novos.
- **Validade de 30 segundos.** Serve de rede de segurança para mudanças feitas **fora deste processo** (outra instância do servidor ou um script em `scripts/`).
- **Horários continuam exatos.** O cache guarda a lista completa; o filtro "está ativo agora?" é feito a cada requisição. Um slide entra ou sai da TV no segundo certo, mesmo com a lista em cache.
- **Uma consulta para muitos pedidos.** Se várias TVs pedirem ao mesmo tempo com o cache vazio, todas aguardam a mesma consulta ao banco.
- **Sem dado velho por corrida.** Se uma escrita acontece enquanto uma busca ainda está em andamento, o resultado dessa busca é descartado (controle por "versão").
- **Os objetos em cache são compartilhados** entre requisições: o código que os lê não deve alterá-los (o `getSlides` do service cria objetos novos ao adicionar o `status`).

---

## 8. Limpeza automática de slides expirados

Slides que expiraram e foram esquecidos são apagados sozinhos, **do MongoDB e do R2**.

**Regra:** um slide é removido quando **as duas** condições valem:

- `endAt` foi há mais de **30 dias** (expirou há mais de 30 dias), **e**
- `updatedAt` foi há mais de **30 dias** (ninguém editou nesse período).

Ou seja, qualquer edição dá mais 30 dias ao slide, e reativá-lo (colocar um `endAt` no futuro) o tira da regra.

**Quando roda:** ao subir o servidor e depois a cada **6 horas** (`core/jobs/slideCleanupJob.js`). Rodar ao subir cobre hospedagens que "dormem" e reiniciam com frequência. Uma execução nunca se sobrepõe a outra.

**Como apaga** (`features/slide/service/slideCleanupService.js`):

```mermaid
flowchart TD
    Start[Início] --> Find[Busca candidatos:<br/>endAt e updatedAt antes do corte]
    Find --> Loop{Para cada slide}
    Loop --> DelDb[Apaga no MongoDB<br/>repetindo o filtro]
    DelDb -- não apagou<br/>foi reativado --> Loop
    DelDb -- apagou --> DelR2[Apaga o arquivo no R2]
    DelR2 -- ok --> Count[removido +1] --> Loop
    DelR2 -- erro --> Log[falha +1, loga a URL<br/>do arquivo órfão] --> Loop
```

Decisões:

- **Banco primeiro, arquivo depois.** Se o R2 falhar, sobra só um arquivo solto no bucket (o log mostra a URL para limpar à mão). O contrário seria pior: um slide apontando para uma mídia que não existe mais.
- **Delete condicional.** O filtro é repetido na hora de apagar. Se alguém reativou o slide entre a busca e a exclusão, ele não é apagado.
- **Falha em um não para os outros.** Cada slide é tratado separadamente; erros são só registrados no log.

---

## 9. Tratamento de erros

Todo erro termina no `middlewares/errorMiddleware.js`, que responde sempre no mesmo formato:

```json
{ "success": false, "message": ["Mensagem do erro"], "data": {} }
```

- O status HTTP vem de `err.status` (ou **500** se não houver).
- `message` é sempre uma lista (erros de validação Zod podem trazer várias mensagens).
- Erros comuns ficam prontos em `core/ErrorObjects.js`:

| Função | Status | Mensagem |
|---|---|---|
| `invalidToken()` | 401 | Token inválido |
| `tokenExpired()` | 401 | Token expirado |
| `forbidden()` | 403 | Acesso não permitido para este papel |
| `notExistingUser()` | 404 | Usuário não existe |

Respostas de sucesso seguem o formato `{ "success": true, "message": "...", "data": ... }`.

---

## 10. Referência de endpoints

### Autenticação

| Método | Rota | Acesso | Corpo | Resposta (`data`) |
|---|---|---|---|---|
| POST | `/auth/register` | público (rate limit) | `userName`, `email`, `password` | `{ user, token }` + cookie |
| POST | `/auth/login` | público (rate limit) | `email`, `password` | `{ user, token }` + cookie |
| POST | `/auth/refresh` | cookie `refreshToken` | — | `{ user, token }` + cookie novo |

### Slides

| Método | Rota | Acesso | Observação |
|---|---|---|---|
| GET | `/active-slides` | público | Slides ativos agora, em ordem (usado pela TV) |
| GET | `/slides` | logado | Todos os slides, com `status` |
| POST | `/slide` | editor, admin | multipart: `image`, `title`, `mediaType`, `startAt`, `endAt` |
| PUT | `/slide/:id` | editor, admin | multipart; só os campos enviados mudam |
| PATCH | `/slides/reorder` | editor, admin | `{ "order": [ids] }` com todos os slides |
| DELETE | `/slide/:id` | admin | Apaga do banco e do R2 |

### Usuários

| Método | Rota | Acesso | Observação |
|---|---|---|---|
| GET | `/users` | admin | Lista `_id`, `userName`, `email`, `role` |
| PATCH | `/users/:id/role` | admin | `{ "role": "viewer" \| "editor" \| "admin" }` |

Rotas que exigem login usam o header `Authorization: Bearer <access_token>`.

---

## 11. Testes

```bash
npm test
```

Os testes usam o executor nativo do Node (`node:test`) e **não precisam de MongoDB nem R2**: as camadas de banco e de armazenamento são substituídas por versões falsas (stubs) dentro de cada teste.

| Arquivo | O que cobre |
|---|---|
| `tests/authMiddleware.test.js` | Token válido, expirado, assinatura errada, malformado, ausente |
| `tests/refreshSession.test.js` | Refresh válido, usuário apagado, cookie inválido ou ausente |
| `tests/slideCleanup.test.js` | Regra dos 30 dias, slide reativado no meio, falha no R2 |
| `tests/slideCache.test.js` | Cache, invalidação, consultas simultâneas, filtro por horário |

---

## 12. Variáveis de ambiente

| Variável | Uso |
|---|---|
| `PORT` | Porta do servidor |
| `MONGO_URI` | Conexão com o MongoDB |
| `JWT_SECRET` | Assinatura dos access tokens |
| `REFRESH_TOKEN_TTL_MS` | Validade do refresh token, em milissegundos (ex.: `604800000` = 7 dias) |
| `PEPPER` | Texto secreto somado à senha antes do hash |
| `ROUND_ENCRYPTION` | Custo do bcrypt (padrão 12) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Credenciais da Cloudflare R2 |
| `R2_BUCKET_NAME` | Bucket onde ficam as mídias |
| `R2_PUBLIC_URL` | URL pública usada para montar o `mediaUrl` |
