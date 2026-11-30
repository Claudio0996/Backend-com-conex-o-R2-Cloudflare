---
title: 'Cache em memória da lista de slides'
type: feature
ticket: ''
created: '2026-11-30'
status: built
baseline_revision: 'bc555c787fdc61d081544f327bf37200f81cf5a3'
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

**Problem:** Cada TV chama `GET /active-slides` a cada 5s e cada painel admin chama `GET /slides` a cada 5s. Toda chamada é uma ida e volta ao MongoDB remoto, o que soma latência e carga sem que os dados tenham mudado.

**Approach:** Guardar em memória a lista completa de slides (ordenada), com invalidação em toda escrita no repositório e TTL curto de segurança (outra instância ou script editando o banco). `/active-slides` passa a filtrar essa lista por horário a cada requisição, então início/fim de agendamento continuam exatos sem consultar o banco. Leituras simultâneas com cache vazio compartilham uma única consulta.

</frozen-after-approval>

## Tasks & Acceptance

**Execution:**
- [x] `core/cache/memoryCache.js` -- cache de um valor com TTL, dedupe da carga em andamento e versão para descartar uma carga que cruzou uma invalidação.
- [x] `features/slide/repository/slideRepository.js` -- `getSlides` e `getActiveSlides` leem do cache; `createSlide`, `updateSlide`, `deleteSlide`, `reorderSlides` e `deleteStaleById` invalidam.
- [x] `tests/slideCache.test.js` -- cobre hit, invalidação, dedupe, corrida carga×escrita e filtro por horário.

**Acceptance Criteria:**
- Given várias chamadas a `/active-slides` sem escrita no meio, when dentro do TTL, then o MongoDB é consultado uma vez só.
- Given um slide criado/editado/apagado/reordenado nesta instância, when a próxima leitura chega, then ela já reflete a mudança.
- Given um slide cujo `startAt` ou `endAt` passa enquanto o cache está válido, when `/active-slides` é chamado, then ele aparece/some na hora certa.
- Given uma escrita durante uma carga em andamento, when a carga termina, then o resultado antigo não fica no cache.

## Implementation Notes

Oneshot: mudança contida na camada de repositório, sem contrato novo com o front. A resposta dos endpoints mantém o mesmo formato (o `getActiveSlides` passa de documento Mongoose para objeto `lean`, que serializa igual).

## Verification

**Commands:**
- `npm test` -- expected: todos os testes passam

## Review Triage Log

Passada 1 (quick): medium 1, low 1, cobertura 1. Todos foram corrigidos (patch).
- **medium, patch:** o `beforeEach` não esperava o reset do cache.
  - Efeito: o reset só terminava alguns microtasks depois, então os testes dependiam da ordem de execução e podiam falhar de forma intermitente.
  - Correção: o `beforeEach` agora é `async` e aguarda o reset.
- **low, patch:** o filtro em JS deixava passar slide com `startAt` nulo.
  - Efeito: `null <= now` é `true` em JS, enquanto o `$lte` do Mongo nunca casava data nula.
  - Correção: guarda `!= null`, que repete o comportamento anterior. É trivial.
- **cobertura, patch:** a corrida entre uma escrita e uma busca ainda em andamento não era testada pelo repositório.
  - Correção: teste adicionado.
