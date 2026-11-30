---
title: 'Remover automaticamente slides expirados há mais de 30 dias'
type: feature
ticket: ''
created: '2026-11-30'
status: built
baseline_revision: '87e9ae8bc25f311b5b16b4d2aa0f9f5a6ee61ca5'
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

**Problem:** Slides expirados ficam para sempre no MongoDB e o arquivo de mídia continua ocupando espaço no bucket R2, mesmo quando ninguém pretende reativá-los.

**Approach:** Uma rotina periódica no próprio processo do servidor apaga o documento e o arquivo no R2 de todo slide que expirou (`endAt`) há mais de 30 dias e que também não foi editado (`updatedAt`) nesses 30 dias. Uma edição que reativa o slide (novo `endAt` no futuro) o tira da regra.

</frozen-after-approval>

## Tasks & Acceptance

**Execution:**
- [x] `features/slide/repository/slideRepository.js` -- `findStaleExpired(cutoff)` e `deleteStaleById(id, cutoff)` (delete condicional, repete o filtro) -- o filtro no delete evita apagar um slide reativado entre a busca e a exclusão.
- [x] `features/slide/service/slideCleanupService.js` -- `removeStaleExpiredSlides({ now })`: apaga no Mongo primeiro (condicional), depois o arquivo via `storageService.deleteSlide`; falha num slide não interrompe os outros -- arquivo órfão no R2 é menos grave que slide apontando para mídia apagada.
- [x] `core/jobs/slideCleanupJob.js` -- roda ao subir e a cada 6h, sem sobreposição, `unref()` no timer, erros só logados.
- [x] `server.js` -- inicia o job depois de conectar no banco.
- [x] `tests/slideCleanup.test.js` -- stubs de repositório e storage.

**Acceptance Criteria:**
- Given slide com `endAt` e `updatedAt` há mais de 30 dias, when a rotina roda, then o documento e o arquivo no R2 são apagados.
- Given slide expirado há 40 dias mas editado há 5, when a rotina roda, then ele é mantido.
- Given slide reativado entre a busca e o delete, when a rotina tenta apagar, then nada é apagado (nem no R2).
- Given falha no R2 para um slide, when a rotina roda, then os demais seguem sendo processados e o erro é logado.

## Implementation Notes

Oneshot: mudança pequena e isolada no backend, sem contrato novo com o front.

## Verification

**Commands:**
- `npm test` -- expected: todos os testes passam

## Review Triage Log

Passada 1 (quick): high 1, medium 1, low 1 (rejeitado), false 1, regra 1.
- high, patch: `reorderSlides` (bulkWrite) atualizava `updatedAt` de todos os slides (confirmado em mongoose castBulkWrite, timestamps padrão), então reordenar zerava o prazo de 30 dias. Agora passa `timestamps: false` no `updateOne`.
- medium, patch: uma falha no R2 contava o slide como removido e como falha ao mesmo tempo, e o log não trazia a `mediaUrl` do arquivo órfão. Agora conta só como falha e o log inclui a URL.
- regra, patch: faltava rodar `graphify update .`. Rodado.
- low, rejeitado: sem índice em `endAt`. A coleção é pequena e a varredura roda a cada 6h, então o custo é desprezível.
- false: rodar ao subir sem atraso é o que o plano pede. O delete condicional torna seguras as execuções paralelas.
