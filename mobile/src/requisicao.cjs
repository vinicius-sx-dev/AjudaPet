async function requisicao(base, rota, { token, metodo = 'GET', dados, chave, expirar, signal } = {}) {
  if (!base) throw new Error('Configure EXPO_PUBLIC_API_URL para conectar ao servidor.');
  const controle = new AbortController();
  const cancelar = () => controle.abort();
  if (signal?.aborted) cancelar();
  signal?.addEventListener('abort', cancelar);
  const temporizador = setTimeout(cancelar, 20000);
  try {
    let resposta;
    try {
      resposta = await fetch(base + rota, {
        method: metodo,
        signal: controle.signal,
        headers: {
          ...(token && { Authorization: 'Bearer ' + token }),
          ...(dados !== undefined && { 'Content-Type': 'application/json' }),
          ...(chave && { 'Idempotency-Key': chave })
        },
        body: dados === undefined ? undefined : JSON.stringify(dados)
      });
    } catch {
      throw new Error('Não foi possível conectar à API. Verifique a rede e tente novamente.');
    }
    if (resposta.status === 204) return;
    const conteudo = await resposta.json().catch(() => ({}));
    if (resposta.status === 401 && token) expirar?.();
    if (!resposta.ok) {
      const erro = new Error(conteudo.erro?.mensagem ?? 'O servidor não conseguiu processar a solicitação.');
      erro.status = resposta.status;
      erro.requestId = conteudo.erro?.requestId;
      throw erro;
    }
    return conteudo.dados;
  } finally {
    clearTimeout(temporizador);
    signal?.removeEventListener('abort', cancelar);
  }
}

module.exports = { requisicao };
