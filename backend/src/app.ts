import { registrarDispositivo } from './push.ts';
import { assinarPlano, encerrarRota, iniciarRota, mudarParada, mudarProgresso, pendenciasRota, enderecosAlterados, rotaAtiva, rotaPorId, salvarPlano, type Rota } from './rotaPersistente.ts';
import { enderecoPetshop, obterPetshop, naArea, salvarPetshop, textoEndereco, validarPetshop, type Petshop } from './petshop.ts';
import { relatorio, historicoRelatorios } from './inadimplencia.ts';
import { dataBanco, dataCivil, politicaVencimento } from './vencimento.ts';
import express, { type Request, type RequestHandler, type Response, type NextFunction } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { db, codigoDaFalha, Erro, mutacao, snapshot, serializar, ausente, conflito, invalido, type Log, type Tx } from './db.ts';
import { clienteExistente, financeiro, baixarFIFO, finalizar, ajustarDivida, ajustarMovimento,
  previaCobranca, prepararCobranca, confirmarCobranca, historicoCobranca } from './financeiro.ts';
import { agenda, operacional, criarBloco, editarBloco, removerBloco, criarAtendimento,
  editarAtendimento, removerAtendimento, receber, trocarBlocos } from './agenda.ts';
import { previaSchema, salvarSchema, editarSchema, estadoSchema, sincronizarSchema, resolverSchema,
  previaSerie, salvarSerie, mudarEstado, listarSeries, detalheSerie, conflitosData, sincronizarData,
  resolverOcorrencia } from './recorrencias.ts';
import { criarGoogleMaps, type GoogleMaps } from './googleMaps.ts';
import { calcularSchema, tipoRota, ponto, idsSituacao, situacaoRota, reservarUsoGoogle, prepararRota, calcularRota, transportesDoDia } from './rotas.ts';
import { ranking } from './score.ts';
import { balanco, previaFechamento, fecharDia, fechamentos } from './relatorios.ts';
import { clientes, perfil, historico } from './cadastros.ts';
import { id, objeto, texto, obs, dinheiro, telefone, intervalo, novoAtendimento, editarAtendimento as editarAtendimentoSchema } from './validacao.ts';

import { configuracaoPreco, custoMensal, cotarPreco, estimarVidaUtil, pedidoGemini, pedidoPreco, perfilPreco } from './precificacao.ts';

const clienteSchema = objeto({ nome: texto(), telefone, endereco: texto(500), observacoes: obs });
const animalSchema = objeto({ nome: texto(), porte: texto(60), raca: texto().nullable().optional(), especie: z.enum(['CAO', 'GATO', 'OUTRO']).nullable().optional(), observacoes: obs, perfilPreco: perfilPreco.optional(), precoCombinado: dinheiro.nullable().optional() });
const servicoSchema = objeto({ nome: texto(), ativo: z.boolean().optional() });
const ajuste = objeto({ valor: dinheiro, motivo: texto(500) });
const movimento = objeto({ valor: dinheiro, observacoes: obs });
const login = objeto({ login: texto(), senha: z.string().min(1).refine(senha => Buffer.byteLength(senha) <= 72) });
const fimAtendimento = objeto({ valorFinal: dinheiro, pagamentoRecebido: dinheiro.default('0.00') });
const moverBloco = objeto({ novoInicio: z.iso.datetime({ offset: true }).transform(valor => new Date(valor)) });
const posicaoEsperada = intervalo.safeExtend({
  id, atendimentos: z.array(objeto({ id, statusOperacional: z.enum(['AGUARDANDO', 'RECEBIDO', 'ENTREGUE']) }))
});
const trocaBlocos = objeto({
  dia: z.iso.date(),
  adjacentes: z.boolean(),
  blocos: z.tuple([posicaoEsperada, posicaoEsperada]).refine(([a, b]) => a.id !== b.id)
});
const pagina = z.coerce.number().int().min(1).max(100000).default(1);
const limite = z.coerce.number().int().min(1).max(100).default(20);
const dataLocal = z.iso.date();
const confirmarFechamento = objeto({ hash: z.string().regex(/^[a-f0-9]{64}$/), confirmar: z.literal(true) });
const chaveSchema = z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/, 'Informe uma chave de idempotência válida.')
  .transform(chave => chave.toLowerCase());

interface OpcoesApp { segredo: string; log?: Log; prazoRotasMs?: number; googleMaps?: GoogleMaps; proxies?: number }
type Metodo = 'post' | 'patch' | 'delete';
interface OpcoesEscrita<R> { status?: number; idempotente?: boolean; lerParametro?: (req: Request) => R }

declare module 'express-serve-static-core' {
  interface Request { requestId: string }
}

export function criarApp({ segredo, log = console, prazoRotasMs = 45000, proxies = 0,
  googleMaps = criarGoogleMaps({ reservar: reservarUsoGoogle }) }: Partial<OpcoesApp> = {}) {
  if (!segredo || Buffer.byteLength(segredo) < 32) throw new Error('JWT_SECRET requer pelo menos 32 bytes.');
  const app = express();
  app.disable('x-powered-by');
  // Atrás de um proxy, o IP real vem de X-Forwarded-For. Sem isso, o limite de login vale para todos juntos.
  app.set('trust proxy', proxies);
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set('X-Request-Id', req.requestId);
    res.set('Cache-Control', 'no-store');
    res.on('finish', () => log.info({
      metodo: req.method, rota: req.route?.path ?? '(sem rota)', status: res.statusCode, requestId: req.requestId
    }));
    next();
  });
  app.use(express.json({ limit: '32kb' }));

  const autenticar = (erro: string) => new Erro(401, 'NAO_AUTENTICADO', erro);
  const enviar = (res: Response, valor: unknown, status = 200) => res.status(status).json({ dados: serializar(valor) });
  const ler = (rota: string, acao: (req: Request) => unknown) =>
    app.get(rota, async (req, res) => { enviar(res, await acao(req)); });
  const parametro = (req: Request): number => {
    if (!/^[1-9]\d*$/.test(String(req.params.id))) throw invalido('Identificador inválido.');
    return id.parse(Number(req.params.id));
  };
  // Rotas sem :id recebem 0 em registro, que nenhuma ação dessas rotas consulta.
  function escrever<S extends z.ZodType | null, R = number>(metodo: Metodo, rota: string, schema: S,
    acao: (tx: Tx, registro: R, dados: S extends z.ZodType ? z.output<S> : undefined) => Promise<unknown>,
    { status = 200, idempotente = false, lerParametro }: OpcoesEscrita<R> = {}) {
    app[metodo](rota, async (req, res) => {
      const registro = lerParametro ? lerParametro(req) : (req.params.id === undefined ? undefined : parametro(req)) as R;
      const dados = (schema ? schema.parse(req.body) : undefined) as S extends z.ZodType ? z.output<S> : undefined;
      const operacao = idempotente ? {
        chave: chaveSchema.parse(req.get('Idempotency-Key')),
        escopo: `${metodo} ${rota} ${registro ?? ''}`, dados: serializar(dados),
        aoRepetir: () => res.set('Idempotency-Replayed', 'true')
      } : undefined;
      const resultado = await mutacao(tx => acao(tx, registro, dados), operacao);
      if (status === 204) { res.sendStatus(204); return; }
      enviar(res, resultado, status);
    });
  }

  ler('/health', async () => {
    await db.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  });
  app.post('/auth/login', rateLimit({
    windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (req, res, next) => next(new Erro(429, 'LIMITE_LOGIN', 'Limite de tentativas atingido. Tente novamente em 15 minutos.'))
  }), async (req, res) => {
    const dados = login.parse(req.body);
    const admin = await db.administrador.findUnique({ where: { id: 1 } });
    if (!admin) {
      log.error({ requestId: req.requestId, codigo: 'ADMIN_SEM_SEED' });
      throw new Erro(503, 'INICIALIZACAO', 'Conta administrativa ainda não inicializada.');
    }
    const senhaValida = await bcrypt.compare(dados.senha, admin.senhaHash);
    if (admin.login !== dados.login || !senhaValida) throw autenticar('Identificador ou senha incorretos.');
    const token = jwt.sign({ sub: String(admin.id) }, segredo, { algorithm: 'HS256', expiresIn: '12h', issuer: 'ajudapet' });
    enviar(res, { token, login: admin.login });
  });

  app.use(async (req, res, next) => {
    const token = req.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) throw autenticar('Inicie a sessão.');
    try {
      const dados = jwt.verify(token, segredo, { algorithms: ['HS256'], issuer: 'ajudapet' });
      if (typeof dados === 'string' || dados.sub !== '1' || !dados.exp) throw new Error();
    } catch {
      throw autenticar('Sessão inválida ou expirada.');
    }
    next();
  });
  ler('/auth/me', async () => {
    const admin = await db.administrador.findUnique({ where: { id: 1 }, select: { login: true } });
    if (!admin) throw autenticar('Conta administrativa indisponível.');
    return admin;
  });

  ler('/clientes', req => clientes(db, texto().optional().parse(req.query.busca || undefined)));
  const rankingQuery = objeto({ busca: texto().optional(), filtro: z.enum(['com-atraso', 'sem-atraso']).optional(), pagina, limite });
  ler('/clientes/ranking', req => snapshot(tx => ranking(tx, rankingQuery.parse(req.query))));
  ler('/clientes/:id/score', req => snapshot(tx => ranking(tx, { clienteId: parametro(req) })));

  const limiteMapas = rateLimit({ windowMs: 60000, limit: 10,
    handler: (req, res, next) => next(new Erro(429, 'MAPAS_LIMITE', 'Aguarde um minuto antes de tentar novamente.'))
  });
  ler('/configuracoes/petshop', async () => ({ atual: await obterPetshop(), sugestao: googleMaps.base || null }));
  app.post('/configuracoes/petshop/validar-endereco', limiteMapas, async (req, res) => {
    enviar(res, await validarPetshop(googleMaps, enderecoPetshop.parse(req.body)));
  });
  app.patch('/configuracoes/petshop', limiteMapas, async (req, res) => {
    enviar(res, await salvarPetshop(googleMaps, objeto({
      endereco: enderecoPetshop, placeId: texto(300), revisao: z.number().int().nonnegative()
    }).parse(req.body)));
  });
  const mapasDaBase = (configuracao: Petshop | null): GoogleMaps => configuracao ? { ...googleMaps, base: textoEndereco(configuracao.endereco) } : googleMaps;
  const navegacao = process.env.MAPS_NATIVE_NAVIGATION_ENABLED === '1';
  const filtroRota = objeto({ tipo: tipoRota, blocoId: z.coerce.number().pipe(id).optional() });
  ler('/rotas/preparacao', async req => {
    const base = await obterPetshop();
    const mapas = mapasDaBase(base);
    return { ...await snapshot(tx => prepararRota(tx, filtroRota.parse(req.query), mapas)),
      navegacao, baseConfirmada: Boolean(base) };
  });
  ler('/rotas/situacao', req => situacaoRota(db, idsSituacao.parse(req.query.ids)));
  const limiteRotas = rateLimit({ windowMs: 60000, limit: 10, keyGenerator: () => 'administrador:1',
    handler: (req, res, next) => next(new Erro(429, 'MAPAS_LIMITE', 'Aguarde um minuto antes de calcular outra rota.'))
  });
  let calculos = 0;
  async function calcularComPrazo(req: Request, res: Response,
    executar: (signal: AbortSignal, provider: GoogleMaps) => Promise<unknown>) {
    if (calculos >= 2) throw new Erro(429, 'MAPAS_OCUPADO', 'Já há cálculos em andamento. Tente novamente em instantes.');
    const controle = new AbortController();
    const timeout = new Erro(504, 'MAPAS_TIMEOUT', 'O cálculo demorou demais. Tente novamente.');
    const desconectou = () => { if (!res.writableEnded) controle.abort(); };
    res.on('close', desconectou);
    const timer = setTimeout(() => controle.abort(timeout), prazoRotasMs);
    const inicio = performance.now();
    const etapas: Record<string, { chamadas: number; duracaoMs: number }> = {};
    async function medir<T>(nome: string, chamar: () => Promise<T>): Promise<T> {
      const etapa = etapas[nome] ??= { chamadas: 0, duracaoMs: 0 };
      const inicio = performance.now();
      etapa.chamadas++;
      try { return await chamar(); }
      finally { etapa.duracaoMs += Math.round(performance.now() - inicio); }
    }
    const monitorado: GoogleMaps = {
      ...googleMaps,
      geocodificar: (...args) => medir('geocodificar', () => googleMaps.geocodificar(...args)),
      geocodificarCoordenadas: (...args) => medir('geocodificarCoordenadas', () => googleMaps.geocodificarCoordenadas(...args)),
      rota: (...args) => medir('rota', () => googleMaps.rota(...args)),
      mapa: (...args) => medir('mapa', () => googleMaps.mapa(...args))
    };
    calculos++;
    try {
      const resultado = await executar(controle.signal, monitorado);
      controle.signal.throwIfAborted();
      enviar(res, resultado);
    } catch (erro) {
      if (!res.destroyed) throw erro;
    } finally {
      calculos--;
      controle.abort();
      clearTimeout(timer);
      res.off('close', desconectou);
      log.info({ requestId: req.requestId, evento: 'calculo_rota', etapas, duracaoMs: Math.round(performance.now() - inicio) });
    }
  }
  app.post('/rotas/calcular', limiteRotas, (req, res) => calcularComPrazo(req, res, async (signal, provider) => {
    const { integrada, ...entrada } = z.looseObject({ integrada: z.boolean().optional() }).parse(req.body);
    const dados = calcularSchema.parse(entrada);
    const configuracao = await obterPetshop();
    if (!configuracao) throw invalido('Confirme o endereço do petshop nas configurações.');
    const resultado = await calcularRota(dados, { ...provider, base: textoEndereco(configuracao.endereco) }, undefined, configuracao,
      Boolean(integrada && navegacao), signal);
    const planoToken = resultado.paradas
      ? assinarPlano(segredo, dados, resultado, configuracao.revisao, textoEndereco(configuracao.endereco)) : undefined;
    return { ...resultado, planoToken, modoNavegacao: integrada && navegacao ? 'integrada' : 'externa' };
  }));
  async function apresentarRota(rota: Rota | null, tx: Tx = db) {
    if (!rota) return rota;
    const base = await obterPetshop(tx);
    const baseValida = base !== null && base.revisao === rota.plano.revisaoBase;
    const enderecosInvalidos = rota.status === 'ATIVA'
      ? await enderecosAlterados(tx, await pendenciasRota(tx, rota)) : [];
    const podeNavegar = baseValida && !enderecosInvalidos.length;
    return { ...rota, baseValida, enderecosInvalidos, modoNavegacao: podeNavegar ? navegacao ? 'integrada' : 'externa' : 'lista',
      plano: { ...rota.plano, ...(baseValida && { enderecoBase: textoEndereco(base.endereco) }) } };
  }
  ler('/rotas/ativa', () => snapshot(async tx => apresentarRota(await rotaAtiva(tx), tx)));
  ler('/rotas/:id', req => snapshot(async tx => apresentarRota(await rotaPorId(tx, parametro(req)), tx)));
  escrever('post', '/rotas', objeto({ planoToken: texto(31000) }), async (tx, id, dados) =>
    apresentarRota(await iniciarRota(segredo)(tx, id, dados), tx), { status: 201, idempotente: true });
  const acaoTrajeto = (reotimizar: boolean): RequestHandler => (req, res) => calcularComPrazo(req, res, async (signal, provider) => {
    if (!reotimizar && !navegacao) throw new Erro(503, 'NAVEGACAO_DESATIVADA', 'Use o Google Maps externo ou a lista de paradas.');
    const { revisao, origem } = objeto({ revisao: id, origem: ponto }).parse(req.body);
    const rotaId = parametro(req);
    const { rota, paradas } = await snapshot(async tx => {
      const rota = await rotaPorId(tx, rotaId);
      if (rota.status !== 'ATIVA' || rota.revisao !== revisao) throw conflito('A rota mudou. Atualize as paradas.');
      const paradas = await pendenciasRota(tx, rota);
      if ((await enderecosAlterados(tx, paradas)).length) throw conflito('Um endereço mudou. Confira as paradas antes de recalcular.');
      return { rota, paradas };
    });
    if (reotimizar && (paradas.length < 2 || paradas[0].id === rota.plano.progresso?.paradaId)) {
      throw conflito('Conclua a parada em atendimento e mantenha pelo menos duas paradas pendentes para reotimizar.');
    }
    const configuracao = await obterPetshop();
    if (!configuracao || configuracao.revisao !== rota.plano.revisaoBase) throw conflito('A base mudou. Planeje outra rota.');
    const [base, partida] = await Promise.all([
      provider.geocodificar(textoEndereco(configuracao.endereco), signal),
      provider.geocodificarCoordenadas(origem, signal)
    ]);
    if (!base || !partida || base.placeId !== configuracao.placeId || !naArea(partida, base, configuracao.endereco)) {
      throw invalido('A localização atual precisa estar na área de atendimento confirmada.');
    }
    const trajeto = await provider.rota(partida, rota.plano.destino, paradas.map(item => item.ponto),
      { validarTrechos: true, otimizar: reotimizar, signal });
    const ids = paradas.map(p => p.id);
    const verificarAtual = async (tx: Tx) => {
      const atual = await rotaPorId(tx, rotaId);
      const baseAtual = await tx.configuracaoPetshop.findUnique({ where: { id: 1 } });
      if (atual.status !== 'ATIVA' || atual.revisao !== revisao || baseAtual?.revisao !== configuracao.revisao) {
        throw conflito('A rota mudou. Atualize as paradas.');
      }
      const pendentes = await pendenciasRota(tx, atual);
      if (ids.join(',') !== pendentes.map(p => p.id).join(',')) throw conflito('A rota mudou. Atualize as paradas.');
      if ((await enderecosAlterados(tx, pendentes)).length) throw conflito('Um endereço mudou. Confira as paradas antes de recalcular.');
      return atual;
    };
    if (!reotimizar) {
      await snapshot(verificarAtual);
      return { ...trajeto, revisao, paradas: ids, calculadaEm: Date.now() };
    }
    signal.throwIfAborted();
    return mutacao(async tx => {
      signal.throwIfAborted();
      const atual = await verificarAtual(tx);
      const ordem = trajeto.ordem.map(i => paradas[i]);
      const pendentes = new Set(ids);
      let indice = 0;
      const registro = await salvarPlano(tx, rotaId, { ...atual.plano, versaoPlano: 2, paradas: atual.plano.paradas.map(parada =>
        pendentes.has(parada.id) ? ordem[indice++] : parada) });
      return { ...trajeto, registro: await apresentarRota(registro, tx), paradas: ordem.map(p => p.id), calculadaEm: Date.now() };
    });
  });
  app.post('/rotas/:id/trajeto', limiteRotas, acaoTrajeto(false));
  app.post('/rotas/:id/reotimizar', limiteRotas, acaoTrajeto(true));
  escrever('patch', '/rotas/:id/progresso', objeto({
    revisao: id, paradaId: id.nullable(), acao: z.enum(['chegar', 'continuar'])
  }), async (tx, id, dados) => apresentarRota(await mudarProgresso(tx, id, dados), tx));
  escrever('patch', '/rotas/:id/paradas/:parada', objeto({ revisao: id, pulada: z.boolean() }),
    async (tx, ids: { rota: number; parada: number }, dados) => apresentarRota(await mudarParada(tx, ids, dados), tx), {
    lerParametro: req => ({ rota: parametro(req), parada: id.parse(Number(req.params.parada)) })
  });
  escrever('post', '/rotas/:id/finalizar', null, encerrarRota('CONCLUIDA'));
  escrever('post', '/rotas/:id/cancelar', null, encerrarRota('CANCELADA'));

  const filtroInadimplencia = objeto({
    data: dataLocal.refine(valor => valor <= dataCivil(new Date())).optional(),
    filtro: z.enum(['VENCIDO', 'INADIMPLENTE', 'A_VENCER', 'QUITADO']).optional(),
    faixa: z.enum(['1-6', '7-14', '15-30', '31+']).optional(),
    ordem: z.enum(['saldo', 'atraso']).optional(), busca: texto().optional(), pagina, limite
  });
  ler('/gestao/inadimplencia', req => snapshot(tx => relatorio(tx, filtroInadimplencia.parse(req.query))));
  ler('/gestao/inadimplencia/clientes/:id', req => snapshot(tx =>
    relatorio(tx, { ...filtroInadimplencia.parse(req.query), clienteId: parametro(req) })));
  const cursorRelatorio = objeto({ data: dataLocal, versao: texto(32) });
  ler('/gestao/inadimplencia/relatorios', req => {
    if (req.query.formato !== 'cursor') return db.relatorioInadimplencia.findMany({
      orderBy: [{ dataLocal: 'desc' }, { versaoPolitica: 'desc' }],
      skip: (pagina.parse(req.query.pagina) - 1) * 20, take: 20
    });
    const cursor = req.query.antes === undefined ? undefined : cursorRelatorio.parse({
      data: req.query.antes, versao: req.query.versao
    });
    return historicoRelatorios(db, limite.parse(req.query.limite), cursor);
  });
  ler('/gestao/inadimplencia/relatorios/:data', async req => {
    const registro = await db.relatorioInadimplencia.findUnique({ where: { dataLocal_versaoPolitica: {
      dataLocal: dataBanco(dataLocal.parse(req.params.data)), versaoPolitica: texto(32).default(politicaVencimento).parse(req.query.versao)
    } } });
    if (!registro) throw ausente('Relatório diário não encontrado.');
    return registro;
  });
  ler('/dispositivos/push/status', () => ({ habilitado: process.env.INADIMPLENCIA_PUSH === '1' }));
  escrever('post', '/dispositivos/push', objeto({
    instalacao: z.uuid(), token: z.string().max(128).regex(/^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$/),
    plataforma: z.enum(['android', 'ios'])
  }), async (tx, id, dados) => {
    if (process.env.INADIMPLENCIA_PUSH !== '1') throw new Erro(503, 'PUSH_DESATIVADO', 'O servidor ainda não envia notificações para o aparelho.');
    return registrarDispositivo(tx, id, dados);
  });
  escrever('delete', '/dispositivos/push/:id', null, async (tx, id) => {
    await tx.dispositivoPush.updateMany({ where: { id }, data: { ativo: false } });
  }, { status: 204 });
  ler('/notificacoes', async req => {
    const { pagina: atual, limite: tamanho, naoLidas } = objeto({
      pagina, limite, naoLidas: z.enum(['true', 'false']).optional()
    }).parse(req.query);
    const pendentes = { lidaEm: null, resolvidaEm: null };
    const [totalNaoLidas, itens] = await Promise.all([
      db.alertaInadimplencia.count({ where: pendentes }),
      db.alertaInadimplencia.findMany({
        where: naoLidas === 'true' ? pendentes : undefined,
        include: { divida: { select: { atendimento: { select: {
          animal: { select: { cliente: { select: { id: true, nome: true } } } }
        } } } } },
        orderBy: { id: 'desc' }, skip: (atual - 1) * tamanho, take: tamanho
      })
    ]);
    return { totalNaoLidas, itens };
  });
  escrever('patch', '/notificacoes/:id/lida', null, async (tx, id) => {
    const alerta = await tx.alertaInadimplencia.findUnique({ where: { id } });
    if (!alerta) throw ausente('Notificação não encontrada.');
    return alerta.lidaEm ? alerta : tx.alertaInadimplencia.update({ where: { id }, data: { lidaEm: new Date() } });
  });

  ler('/gestao/precificacao', async () => {
    const registro = await db.configuracaoPrecificacao.findUnique({ where: { id: 1 } });
    if (!registro) return null;
    const dados = configuracaoPreco.parse(registro.dados);
    return { dados, custoHora: custoMensal(dados).div(dados.horas).div(100).toFixed(2) };
  });
  escrever('patch', '/gestao/precificacao', configuracaoPreco, (tx, _, dados) =>
    tx.configuracaoPrecificacao.upsert({ where: { id: 1 }, create: { id: 1, dados }, update: { dados } }));
  app.post('/gestao/precificacao/estimar-vida-util',
    rateLimit({ windowMs: 60000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false,
      handler: (_req, _res, next) => next(new Erro(429, 'LIMITE_GEMINI', 'Aguarde um minuto para consultar novamente.')) }),
    async (req, res) => enviar(res, await estimarVidaUtil(pedidoGemini.parse(req.body).equipamento)));
  app.post('/precificacao/cotar', async (req, res) => {
    const pedido = pedidoPreco.parse(req.body);
    enviar(res, await snapshot(tx => cotarPreco(tx, pedido)));
  });

  ler('/gestao/transportes/:data', req => snapshot(tx => transportesDoDia(tx, dataLocal.parse(req.params.data))));
  ler('/gestao/balanco-semanal', req => snapshot(tx => balanco(tx, dataLocal.optional().parse(req.query.data))));
  const dataParametro = (req: Request): string => dataLocal.parse(req.params.data);
  const filtroFechamentos = objeto({ inicio: dataLocal.optional(), fim: dataLocal.optional(), pagina });
  ler('/gestao/fechamentos', req => snapshot(tx => fechamentos(tx, filtroFechamentos.parse(req.query))));
  ler('/gestao/fechamentos/:data/previa', req => snapshot(tx => previaFechamento(tx, dataParametro(req))));
  ler('/gestao/fechamentos/:data', req => snapshot(tx =>
    fechamentos(tx, { pagina: pagina.parse(req.query.pagina) }, dataParametro(req))));
  escrever('post', '/gestao/fechamentos/:data', confirmarFechamento, fecharDia, {
    idempotente: true, lerParametro: dataParametro
  });

  ler('/clientes/:id', req => perfil(db, parametro(req)));
  ler('/clientes/:id/animais', async req => (await perfil(db, parametro(req))).animais);
  ler('/animais/:id', async req => {
    const animal = await db.animal.findUnique({ where: { id: parametro(req) }, include: { cliente: true } });
    if (!animal) throw ausente('Animal não encontrado.');
    return animal;
  });
  ler('/animais/:id/historico', req => historico(db, 'animal', parametro(req), req.query));
  ler('/clientes/:id/historico', req => historico(db, 'cliente', parametro(req), req.query));
  escrever('post', '/clientes', clienteSchema, (tx, _, data) => tx.cliente.create({ data }), { status: 201, idempotente: true });
  escrever('patch', '/clientes/:id', clienteSchema.partial(), (tx, id, data) => tx.cliente.update({ where: { id }, data }));
  escrever('post', '/clientes/:id/animais', animalSchema, async (tx, clienteId, dados) => {
    await clienteExistente(tx, clienteId);
    return tx.animal.create({ data: { ...dados, clienteId } });
  }, { status: 201, idempotente: true });
  escrever('patch', '/animais/:id', animalSchema.partial(), (tx, id, data) => tx.animal.update({ where: { id }, data }));

  ler('/servicos', () => db.servico.findMany({ orderBy: [{ ativo: 'desc' }, { nome: 'asc' }] }));
  escrever('post', '/servicos', servicoSchema, (tx, _, data) => tx.servico.create({ data }), { status: 201 });
  escrever('patch', '/servicos/:id', servicoSchema.partial(), (tx, id, data) => tx.servico.update({ where: { id }, data }));

  const filtroSeries = objeto({ pagina, limite, busca: texto().optional(),
    estado: z.enum(['ATIVA', 'PAUSADA', 'ENCERRADA']).optional() });
  ler('/recorrencias', req => snapshot(tx => listarSeries(tx, filtroSeries.parse(req.query))));
  ler('/recorrencias/conflitos', req => snapshot(tx => conflitosData(tx, dataLocal.parse(req.query.data))));
  ler('/recorrencias/:id', req => snapshot(tx => detalheSerie(tx, parametro(req), pagina.parse(req.query.pagina))));
  app.post('/recorrencias/previa', async (req, res) => {
    const dados = previaSchema.parse(req.body);
    enviar(res, await snapshot(tx => previaSerie(tx, dados)));
  });
  escrever('post', '/recorrencias', salvarSchema, salvarSerie, { idempotente: true, status: 201 });
  escrever('patch', '/recorrencias/:id', editarSchema, salvarSerie, { idempotente: true });
  escrever('post', '/recorrencias/sincronizar', sincronizarSchema, (tx, _, dados) => sincronizarData(tx, dados.data), { idempotente: true });
  for (const [acao, estado] of [['pausar', 'PAUSADA'], ['retomar', 'ATIVA'], ['encerrar', 'ENCERRADA']] as const) {
    escrever('post', `/recorrencias/:id/${acao}`, estadoSchema, (tx, id, dados) => mudarEstado(tx, id, dados, estado), { idempotente: true });
  }
  escrever('post', '/recorrencias/:id/ocorrencias/resolver', resolverSchema, resolverOcorrencia, { idempotente: true });

  const excecoes = (tx: Tx, filtro: Prisma.AtendimentoWhereInput, removida = false) => tx.ocorrenciaRecorrencia.updateMany({
    where: { atendimento: filtro }, data: { excecao: true, ...(removida && { estado: 'IGNORADA' }) }
  });
  ler('/agenda', req => agenda(req.query.data));
  ler('/operacional', req => operacional(req.query.data));
  escrever('post', '/agenda/blocos', intervalo, (tx, _, dados) => criarBloco(tx, dados), { status: 201 });
  escrever('post', '/agenda/blocos/troca', trocaBlocos, async (tx, _, dados) => {
    const resultado = await trocarBlocos(tx, dados);
    await excecoes(tx, { blocoHorarioId: { in: resultado.map(b => b.id) } });
    return resultado;
  });
  escrever('patch', '/agenda/blocos/:id', z.union([intervalo, moverBloco]), async (tx, id, dados) => {
    const bloco = await editarBloco(tx, id, dados);
    await excecoes(tx, { blocoHorarioId: id });
    return bloco;
  });
  escrever('delete', '/agenda/blocos/:id', null, removerBloco, { status: 204 });
  escrever('post', '/atendimentos', novoAtendimento, (tx, _, dados) => criarAtendimento(tx, dados), { status: 201, idempotente: true });
  escrever('patch', '/atendimentos/:id', editarAtendimentoSchema, async (tx, id, dados) => {
    const visita = await editarAtendimento(tx, id, dados);
    if (Object.keys(dados).length) await excecoes(tx, { id });
    return visita;
  });
  escrever('delete', '/atendimentos/:id', null, async (tx, id) => {
    await excecoes(tx, { id }, true);
    return removerAtendimento(tx, id);
  }, { status: 204 });
  escrever('patch', '/atendimentos/:id/status', objeto({ status: z.literal('RECEBIDO') }), receber);
  escrever('post', '/atendimentos/:id/finalizar', fimAtendimento, finalizar, { idempotente: true });

  ler('/clientes/:id/financeiro', req => db.$transaction(tx => financeiro(tx, parametro(req)), { isolationLevel: 'RepeatableRead' }));
  for (const [rota, tipo] of [['pagamentos', 'PAGAMENTO'], ['compensacoes', 'COMPENSACAO']] as const) {
    escrever('post', `/clientes/:id/${rota}`, movimento, async (tx, id, dados) => {
      await clienteExistente(tx, id);
      return baixarFIFO(tx, id, tipo, dados.valor, dados.observacoes);
    }, { status: 201, idempotente: true });
  }
  escrever('patch', '/dividas/:id', ajuste, ajustarDivida, { idempotente: true });
  escrever('patch', '/movimentacoes/:id', ajuste, ajustarMovimento, { idempotente: true });
  ler('/clientes/:id/cobranca', req => db.$transaction(tx => previaCobranca(tx, parametro(req)), { isolationLevel: 'RepeatableRead' }));
  ler('/clientes/:id/cobrancas', async req => {
    const id = parametro(req);
    await clienteExistente(db, id);
    return historicoCobranca(db, id);
  });
  escrever('post', '/clientes/:id/cobranca/preparar', null, prepararCobranca, { status: 201 });
  escrever('post', '/clientes/:id/cobrancas', objeto({ cobrancaId: id }), (tx, id, dados) => confirmarCobranca(tx, id, dados.cobrancaId));

  app.use((req, res, next) => next(ausente('Rota não encontrada.')));
  app.use((erro: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(erro);
    const { type: tipoCorpo } = (erro ?? {}) as { type?: string };
    const codigo = codigoDaFalha(erro);
    let resposta = erro;
    if (erro instanceof z.ZodError) {
      const item = erro.issues[0];
      const falha = invalido(`Dados inválidos${item.path.length ? ' em ' + item.path.join('.') : ''}. ${/^[A-Z]/.test(item.message) && !item.message.startsWith('Invalid') ? item.message : 'Confira o formato informado.'}`);
      falha.detalhes = { campo: item.path.at(-1), tipo: item.code };
      resposta = falha;
    } else if (tipoCorpo === 'entity.parse.failed') resposta = new Erro(400, 'JSON_INVALIDO', 'O corpo deve ser JSON válido.');
    else if (tipoCorpo === 'entity.too.large') resposta = new Erro(413, 'CORPO_GRANDE', 'O corpo excede o tamanho permitido.');
    else if (['P2024', 'P2028'].includes(codigo)) resposta = new Erro(503, 'BANCO_OCUPADO', 'A consulta demorou demais. Tente novamente.');
    else if (codigo === 'P2025') resposta = ausente();
    else if (codigo === 'P2002' || codigo === 'P2003') resposta = conflito('Já existe um registro correspondente ou o vínculo impede a operação.');
    if (!(resposta instanceof Erro)) {
      log.error({ requestId: req.requestId, rota: req.route?.path, metodo: req.method,
        tipo: erro instanceof Error ? erro.name : typeof erro, codigo });
      resposta = new Erro(500, 'ERRO_INTERNO', 'Não foi possível concluir a operação.');
    }
    const final = resposta as Erro;
    res.status(final.status).json({
      erro: { codigo: final.codigo, mensagem: final.message, requestId: req.requestId, detalhes: serializar(final.detalhes) }
    });
  });
  return app;
}
