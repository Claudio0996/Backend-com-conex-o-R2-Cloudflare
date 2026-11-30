# Project Brief — OF TV Backend

## Resumo

Backend em Node.js (Express 5) para o sistema **OF TV**, responsável por gerenciar **slides de mídia** exibidos publicamente e autenticar os usuários que os administram. Persiste dados em MongoDB e armazena os arquivos de mídia na Cloudflare R2 (S3-compatible).

## Problema / Motivação

A operação precisa de um painel para cadastrar e controlar o conteúdo exibido em telas (slides), com janelas de ativação (quais slides estão ativos "no momento") e controle de quem pode alterar esse conteúdo — exigindo autenticação de usuários e proteção das rotas de escrita.

## Público-alvo

- **Administradores/operadores internos**: cadastram, atualizam e removem slides via rotas autenticadas.
- **Consumidores do conteúdo** (telas/clientes finais): consultam os slides ativos via rota pública (`GET /active-slides`), sem necessidade de login.

## Escopo atual (o que já existe)

### Autenticação (`features/auth`)
- `POST /auth/register` — cadastro de usuário
- `POST /auth/login` — login
- `POST /auth/refresh` — renovação de access token via cookie httpOnly
- JWT para access token (`jsonwebtoken`), senha com hash (`bcrypt` + pepper), refresh token com TTL configurável

### Slides (`features/slide`)
- `GET /slides` — lista todos os slides (autenticado)
- `GET /active-slides` — lista slides ativos (público)
- `POST /slide` — cria slide (multipart/form-data, upload de mídia)
- `PUT /slide/:id` — atualiza slide
- `DELETE /slide/:id` — remove slide

### Suporte
- `features/user`, `features/token`, `features/security` — modelos e serviços de apoio à autenticação
- `core/storage` — abstração de armazenamento com implementação para Cloudflare R2 (`r2StorageService.js`)
- `middlewares/authMiddleware.js`, `errorMiddleware.js`, `normalizeFileMiddleware.js`
- Validação de entrada com Zod; rotas autenticadas exigem `Authorization: Bearer <access_token>`

## Stack técnica

| Camada | Tecnologia |
|---|---|
| Servidor/roteamento | Express 5 |
| Banco de dados | MongoDB + Mongoose |
| Validação | Zod |
| Autenticação | JWT (jsonwebtoken) + bcrypt + cookie-parser |
| Upload | Multer (memória) → Cloudflare R2 (@aws-sdk/client-s3) |
| Config | dotenv |

## Restrições / Configuração necessária

Variáveis de ambiente obrigatórias (`.env`): `PORT`, `MONGO_URI`, `JWT_SECRET`, `REFRESH_TOKEN_TTL_MS`, `PEPPER`, `ROUND_ENCRYPTION`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`.

Dependências de infraestrutura externa: instância MongoDB acessível e bucket Cloudflare R2 configurado.

## Riscos / pontos de atenção

- Sem suite de testes automatizados visível no repositório até o momento.
- `uuidv4` está como dependência mas não há confirmação de uso ativo — verificar se ainda é necessário.
- Rotas de slide (`PUT`/`DELETE /slide/:id`) dependem de autenticação, mas vale confirmar se há também controle de autorização por papel/usuário, ou se qualquer usuário autenticado pode alterar qualquer slide.

## Próximos passos sugeridos

1. Validar com o time se o escopo atual (auth + slides) é a totalidade do MVP ou se há features planejadas além disso.
2. Definir critérios de sucesso (ex.: tempo de disponibilização de um novo slide, uptime da rota pública `/active-slides`).
3. Avaliar necessidade de testes automatizados antes de evoluir o escopo.

---
*Gerado a partir da leitura de `README.md` e da estrutura do repositório. Documento inicial — revisar e ajustar com o time antes de tratar como definitivo.*
