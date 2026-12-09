const { ErroVisivel, erroHttp } = require('./erros.cjs');

async function requisicao(base, rota, { token, metodo = 'GET', dados, chave, expirar, signal, timeout = 20000 } = {}) {
  if (signal?.aborted) throw new ErroVisivel('Solicitação cancelada.');
  if (!base) throw new ErroVisivel('O sistema está indisponível neste aparelho. Fale com o suporte.');
  const controle = new AbortController();
  const cancelar = () => controle.abort();
  if (signal?.aborted) cancelar();
  signal?.addEventListener('abort', cancelar);
  let expirou = false;
  const temporizador = setTimeout(() => { expirou = true; cancelar(); }, timeout);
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
      if (expirou || metodo !== 'GET') {
        throw new ErroVisivel(metodo === 'GET'
          ? 'O sistema demorou para responder. Tente carregar novamente.'
          : 'Não recebemos a confirmação. Confira se a alteração foi salva antes de tentar novamente.');
      }
      throw new ErroVisivel('Não foi possível conectar ao sistema. Confira sua internet e tente novamente.');
    }
    if (resposta.status === 204) return;
    if (resposta.status === 401 && token) expirar?.();
    const conteudo = await resposta.json().catch(() => null);
    if (!resposta.ok) throw erroHttp(resposta.status, rota, token, conteudo?.erro);
    if (!conteudo || !Object.hasOwn(conteudo, 'dados')) {
      throw new ErroVisivel(metodo === 'GET'
        ? 'Não foi possível carregar os dados. Tente novamente.'
        : 'Não recebemos a confirmação. Confira se a alteração foi salva antes de tentar novamente.');
    }
    return conteudo.dados;
  } finally {
    clearTimeout(temporizador);
    signal?.removeEventListener('abort', cancelar);
  }
}

module.exports = { requisicao };
