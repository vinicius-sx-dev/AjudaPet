import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PrismaClient, type Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

const [, , modo, tamanhoTexto, origem = 'src'] = process.argv;
const tamanho = Number(tamanhoTexto);
const url = new URL(process.env.DATABASE_URL ?? '');
if (url.protocol !== 'mysql:' || url.hostname !== '127.0.0.1' || !/^\/ajudapet_bench_\d+_test$/.test(url.pathname) ||
    ![1000, 10000, 50000].includes(tamanho) || !['fixture', 'medir'].includes(modo ?? '')) {
  throw new Error('Use MySQL loopback e banco descartável ajudapet_bench_N_test, com 1000, 10000 ou 50000 atendimentos.');
}

const db = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
const corte = new Date('2026-12-09T12:00:00Z');
const entregueEm = new Date('2026-08-31T12:00:00Z');
const pagamentoEm = new Date('2026-09-10T12:00:00Z');
const lotes = async (n: number, gravar: (ids: number[]) => Promise<unknown>) => {
  for (let i = 1; i <= n; i += 500) {
    await gravar(Array.from({ length: Math.min(500, n - i + 1) }, (_, j) => i + j));
  }
};

async function fixture() {
  if (await db.cliente.count()) throw new Error('A fixture exige um banco descartável vazio.');
  const n = tamanho / 10;
  const clientes = (id: number) => ({ id, nome: 'Tutor ' + id, endereco: 'Rua Fixture, 1', telefone: '5541900000000' });
  await lotes(n, ids => db.cliente.createMany({ data: ids.map(clientes) }));
  await lotes(n, ids => db.animal.createMany({ data: ids.map(id => ({ id, clienteId: id, nome: 'Pét ' + id, porte: 'Médio' })) }));
  await db.blocoHorario.createMany({ data: Array.from({ length: 10 }, (_, i) => ({
    id: i + 1, inicio: new Date(+entregueEm + i * 3600000), fim: new Date(+entregueEm + (i + 1) * 3600000)
  })) });
  await db.servico.createMany({ data: [{ id: 1, nome: 'Banho' }, { id: 2, nome: 'Tosa' }], skipDuplicates: true });
  const clienteId = (id: number) => (id - 1) % n + 1;
  await lotes(tamanho, async ids => {
    await db.atendimento.createMany({ data: ids.map(id => ({
      id, animalId: clienteId(id), blocoHorarioId: Math.ceil(id / n), valorPrevisto: '90.23', valorFinal: '90.23',
      modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PETSHOP', statusOperacional: 'ENTREGUE', entregueEm
    })) });
    await db.atendimentoServico.createMany({ data: ids.flatMap(atendimentoId =>
      (atendimentoId % 2 ? [1] : [1, 2]).map(servicoId => ({
        atendimentoId, servicoId, nomeServicoSnapshot: servicoId === 1 ? 'Banho' : 'Tosa'
      }))) });
    await db.divida.createMany({ data: ids.map(id => ({
      id, atendimentoId: id, valorOriginal: '90.23', valorAtual: id % 4 ? '90.23' : '85.07', createdAt: entregueEm,
      vencimento: id % 3 ? new Date('2026-09-30T00:00:00Z') : null
    })) });
    await db.movimentacao.createMany({ data: ids.map(id => ({
      id, clienteId: clienteId(id), tipo: id % 5 ? 'PAGAMENTO' : 'COMPENSACAO',
      valor: '27.12', createdAt: pagamentoEm, estornadaEm: id % 7 ? null : new Date('2026-10-10T12:00:00Z')
    })) });
    await db.abatimento.createMany({ data: ids.map(id => ({
      id, dividaId: id, movimentacaoId: id, valor: '27.12', createdAt: pagamentoEm
    })) });
    await db.ajusteFinanceiro.createMany({ data: ids.filter(id => id % 4 === 0).map(id => ({
      dividaId: id, valorAnterior: '90.23', valorPosterior: '85.07', motivo: 'Fixture',
      createdAt: new Date('2026-10-01T12:00:00Z')
    })) });
  });
}

function percentil(valores: number[], p: number): number {
  return [...valores].sort((a, b) => a - b)[Math.ceil(valores.length * p) - 1] ?? 0;
}

async function medir() {
  // Revisões anteriores à migração ainda usam .js.
  const importar = (modulo: string) => import(pathToFileURL(
    [resolve(origem, modulo + '.ts'), resolve(origem, modulo + '.js')].find(existsSync) ?? modulo).href);
  const { ranking } = await importar('score');
  const { relatorio } = await importar('inadimplencia');
  let sql = 0;
  db.$on('query', () => sql++);
  const consultas = {
    ranking: (tx: Tx): Promise<unknown> => ranking(tx, {}, corte),
    inadimplencia: (tx: Tx): Promise<unknown> => relatorio(tx, { filtro: 'VENCIDO' }, corte)
  };
  const amostras = [];
  for (const [nome, consulta] of Object.entries(consultas)) {
    const tempos: number[] = [];
    const cpus: number[] = [];
    const contagens: number[] = [];
    let picoHeap = 0;
    let picoRss = 0;
    let resultado: unknown;
    const amostrar = () => {
      const { heapUsed, rss } = process.memoryUsage();
      picoHeap = Math.max(picoHeap, heapUsed);
      picoRss = Math.max(picoRss, rss);
    };
    for (let i = 0; i < 8; i++) {
      global.gc?.();
      sql = 0;
      const inicio = performance.now();
      const cpu = process.cpuUsage();
      const timer = setInterval(amostrar, 5);
      try {
        resultado = await db.$transaction(tx => consulta(tx), {
          isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 60000
        });
        amostrar();
      } finally {
        clearInterval(timer);
      }
      const gasto = process.cpuUsage(cpu);
      cpus.push((gasto.user + gasto.system) / 1000);
      tempos.push(performance.now() - inicio);
      contagens.push(sql);
    }
    // Ordenação de chaves evita diferenças meramente estruturais da serialização JS.
    const ordenar = (valor: any): unknown => Array.isArray(valor) ? valor.map(ordenar)
      : valor?.constructor === Object ? Object.fromEntries(Object.keys(valor).sort().map(chave => [chave, ordenar(valor[chave])]))
        : valor;
    const json = JSON.stringify(ordenar(resultado));
    amostras.push({ nome, tamanho, friaMs: Math.round(tempos[0]), p50Ms: Math.round(percentil(tempos.slice(1), 0.5)),
      p95Ms: Math.round(percentil(tempos.slice(1), 0.95)),
      cpuP50Ms: Math.round(percentil(cpus.slice(1), 0.5)), heapMiB: Math.round(picoHeap / 2 ** 20),
      rssMiB: Math.round(picoRss / 2 ** 20), sql: contagens.at(-1), bytes: Buffer.byteLength(json),
      sha256: createHash('sha256').update(json).digest('hex') });
  }
  console.log(JSON.stringify(amostras));
  const explain = await db.$queryRaw`EXPLAIN SELECT id FROM Atendimento
    WHERE id > ${Math.floor(tamanho / 2)} AND entregueEm < ${corte} AND statusOperacional = 'ENTREGUE'
    ORDER BY id LIMIT 1000`;
  console.log(JSON.stringify(explain, (_, valor) => typeof valor === 'bigint' ? String(valor) : valor));
}

try {
  if (modo === 'fixture') await fixture(); else await medir();
} finally {
  await db.$disconnect();
}
