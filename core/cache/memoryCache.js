// Cache em memória de um único valor (ex.: a lista de slides).
// - TTL: rede de segurança para mudanças feitas fora deste processo (outra instância, scripts).
// - Dedupe: leituras simultâneas com o cache vazio compartilham uma única carga.
// - Versão: uma carga que começou antes de uma invalidação não grava resultado velho no cache.
const createMemoryCache = ({ ttlMs, load }) => {
  let value;
  let expiresAt = 0;
  let pending = null;
  let version = 0;

  const get = async () => {
    if (Date.now() < expiresAt) return value;
    if (pending) return pending;

    const loadVersion = version;
    const promise = (async () => {
      try {
        const loaded = await load();
        if (loadVersion === version) {
          value = loaded;
          expiresAt = Date.now() + ttlMs;
        }
        return loaded;
      } finally {
        if (pending === promise) pending = null;
      }
    })();
    pending = promise;

    return promise;
  };

  const invalidate = () => {
    version++;
    value = undefined;
    expiresAt = 0;
    pending = null;
  };

  return { get, invalidate };
};

module.exports = { createMemoryCache };
