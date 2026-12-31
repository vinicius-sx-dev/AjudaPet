import { dadosPreco } from './precificacao.ts';
import { dataBanco, politicaVencimento, vencimentoDe } from './vencimento.ts';
import { Prisma, type TipoMovimentacao } from '@prisma/client';
import { DateTime } from 'luxon';
import { ausente, conflito, invalido, type Tx } from './db.ts';
import { buscarAtendimento } from './agenda.ts';
import { fuso } from './validacao.ts';
import { Decimal, somar, zero } from './indicadoresFinanceiros.ts';

type Ajuste = { valor: string; motivo: string };

const reais = (valor: Decimal): string => 'R$ ' + valor.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.');

export async function clienteExistente(tx: Tx, clienteId: number) {
  const cliente = await tx.cliente.findUnique({ where: { id: clienteId } });
  if (!cliente) throw ausente('Cliente não encontrado.');
  return cliente;
}

export async function dividasCliente(tx: Tx, clienteId: number) {
  const registros = await tx.divida.findMany({
    where: { atendimento: { animal: { clienteId } } },
    include: {
      atendimento: { include: { animal: true, servicos: true } },
      abatimentos: { where: { movimentacao: { estornadaEm: null } }, include: { movimentacao: true } },
      cobrancas: { where: { cobranca: { confirmadaEm: { not: null } } } },
      ajustes: { orderBy: { id: 'desc' } }
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  });
  return registros.map(({ cobrancas, ...registro }) => {
    const abatido = somar(registro.abatimentos.map(abatimento => abatimento.valor));
    const saldo = registro.valorAtual.minus(abatido);
    const cobertura = Decimal.max(zero, ...cobrancas.map(item => item.coberturaVigente));
    return {
      ...registro, abatido, saldo,
      statusPagamento: saldo.isZero() ? 'QUITADO' : abatido.isZero() ? 'PENDENTE' : 'PARCIALMENTE_QUITADO',
      saldoNaoCobrado: Decimal.max(zero, saldo.minus(cobertura)),
      statusCobranca: saldo.gt(cobertura) ? 'NAO_COBRADO' : 'COBRADO'
    };
  });
}

// Mesma regra de dividasCliente, somada no banco para listas com muitos clientes.
export async function saldosClientes(tx: Tx, ids: number[]): Promise<Map<number, ReturnType<typeof resumo>>> {
  if (!ids.length) return new Map();
  const linhas = await tx.$queryRaw<{ clienteId: number; saldo: Decimal; saldoNaoCobrado: Decimal }[]>`
    SELECT Animal.clienteId AS clienteId, SUM(d.saldo) AS saldo,
      SUM(GREATEST(d.saldo - d.cobertura, 0)) AS saldoNaoCobrado
    FROM (
      SELECT Divida.atendimentoId,
        Divida.valorAtual - COALESCE((
          SELECT SUM(Abatimento.valor) FROM Abatimento
          JOIN Movimentacao ON Movimentacao.id = Abatimento.movimentacaoId
          WHERE Abatimento.dividaId = Divida.id AND Movimentacao.estornadaEm IS NULL), 0) AS saldo,
        COALESCE((
          SELECT MAX(CobrancaDivida.coberturaVigente) FROM CobrancaDivida
          JOIN Cobranca ON Cobranca.id = CobrancaDivida.cobrancaId
          WHERE CobrancaDivida.dividaId = Divida.id AND Cobranca.confirmadaEm IS NOT NULL), 0) AS cobertura
      FROM Divida
    ) d
    JOIN Atendimento ON Atendimento.id = d.atendimentoId
    JOIN Animal ON Animal.id = Atendimento.animalId
    WHERE Animal.clienteId IN (${Prisma.join(ids)})
    GROUP BY Animal.clienteId`;
  return new Map(linhas.map(({ clienteId, saldo, saldoNaoCobrado }) =>
    [clienteId, { saldo: new Decimal(saldo), saldoNaoCobrado: new Decimal(saldoNaoCobrado) }]));
}

export function resumo(dividas: { saldo: Decimal; saldoNaoCobrado: Decimal }[]) {
  return {
    saldo: somar(dividas.map(divida => divida.saldo)),
    saldoNaoCobrado: somar(dividas.map(divida => divida.saldoNaoCobrado))
  };
}

// Reduções consomem a cobertura vigente sem alterar o texto ou o saldo original do snapshot.
async function limitarCobertura(tx: Tx, dividaId: number, saldo: Decimal) {
  await tx.cobrancaDivida.updateMany({
    where: { dividaId, coberturaVigente: { gt: saldo } },
    data: { coberturaVigente: saldo }
  });
}

export async function baixarFIFO(tx: Tx, clienteId: number, tipo: TipoMovimentacao, quantia: string,
  observacoes?: string | null, referenciaOriginalId?: number) {
  const valor = new Decimal(quantia);
  if (!valor.gt(0)) throw invalido('O valor da movimentação deve ser positivo.');
  const dividas = await dividasCliente(tx, clienteId);
  if (valor.gt(resumo(dividas).saldo)) throw conflito('O valor informado supera o saldo devedor.');
  let restante = valor;
  const abatimentos: { dividaId: number; valor: Decimal }[] = [];
  for (const divida of dividas) {
    if (restante.isZero()) break;
    const valor = Decimal.min(divida.saldo, restante);
    if (valor.isZero()) continue;
    abatimentos.push({ dividaId: divida.id, valor });
    restante = restante.minus(valor);
    await limitarCobertura(tx, divida.id, divida.saldo.minus(valor));
  }
  return tx.movimentacao.create({
    data: { clienteId, tipo, valor, observacoes, referenciaOriginalId, abatimentos: { create: abatimentos } },
    include: { abatimentos: true }
  });
}

export async function finalizar(tx: Tx, id: number, { valorFinal, pagamentoRecebido }: { valorFinal: string; pagamentoRecebido: string }) {
  const atual = await buscarAtendimento(tx, id);
  if (atual.statusOperacional !== 'RECEBIDO') throw conflito('Confirme o recebimento antes da entrega. Uma entrega concluída não pode ser repetida com outra chave.');
  const clienteId = atual.animal.clienteId;
  const saldoAnterior = resumo(await dividasCliente(tx, clienteId)).saldo;
  const entregueEm = new Date();
  const atendimento = await tx.atendimento.update({
    where: { id }, data: { statusOperacional: 'ENTREGUE', entregueEm, valorFinal }
  });
  const divida = await tx.divida.create({ data: { atendimentoId: id, valorOriginal: valorFinal, valorAtual: valorFinal,
    vencimento: dataBanco(vencimentoDe(entregueEm)), politicaVencimento } });
  const pagamento = new Decimal(pagamentoRecebido).gt(0)
    ? await baixarFIFO(tx, clienteId, 'PAGAMENTO', pagamentoRecebido)
    : null;
  return { atendimento, divida, pagamento, saldoAnterior, saldo: saldoAnterior.plus(valorFinal).minus(pagamentoRecebido) };
}

export async function ajustarDivida(tx: Tx, id: number, { valor, motivo }: Ajuste) {
  const divida = await tx.divida.findUnique({
    where: { id }, include: { abatimentos: { where: { movimentacao: { estornadaEm: null } } } }
  });
  if (!divida) throw ausente('Dívida não encontrada.');
  const abatido = somar(divida.abatimentos.map(item => item.valor));
  if (new Decimal(valor).lt(abatido)) {
    throw conflito('O novo valor é menor que os abatimentos efetivos. Corrija a movimentação primeiro.');
  }
  await limitarCobertura(tx, id, new Decimal(valor).minus(abatido));
  await tx.atendimento.update({ where: { id: divida.atendimentoId }, data: { valorFinal: valor } });
  return tx.divida.update({
    where: { id }, data: {
      valorAtual: valor, ajustes: { create: { valorAnterior: divida.valorAtual, valorPosterior: valor, motivo } }
    }
  });
}

export async function ajustarMovimento(tx: Tx, id: number, { valor, motivo }: Ajuste) {
  const item = await tx.movimentacao.findUnique({ where: { id } });
  if (!item) throw ausente('Movimentação não encontrada.');
  if (item.estornadaEm) throw conflito('A movimentação já foi estornada.');
  await tx.movimentacao.update({ where: { id }, data: { estornadaEm: new Date() } });
  const substituta = new Decimal(valor).gt(0)
    ? await baixarFIFO(tx, item.clienteId, item.tipo, valor, item.observacoes, id)
    : null;
  await tx.ajusteFinanceiro.create({
    data: { movimentacaoId: id, valorAnterior: item.valor, valorPosterior: valor, motivo }
  });
  return { estornadaId: id, substituta };
}

export function historicoCobranca(tx: Tx, clienteId: number) {
  return tx.cobranca.findMany({
    where: { clienteId, confirmadaEm: { not: null } },
    include: { itens: true }, orderBy: [{ confirmadaEm: 'desc' }, { id: 'desc' }]
  });
}

export async function financeiro(tx: Tx, clienteId: number) {
  await clienteExistente(tx, clienteId);
  const dividas = await dividasCliente(tx, clienteId);
  const movimentacoes = await tx.movimentacao.findMany({
    where: { clienteId }, include: { abatimentos: true, ajustes: true }, orderBy: { id: 'desc' }
  });
  return { ...resumo(dividas), dividas, movimentacoes, cobrancas: await historicoCobranca(tx, clienteId) };
}

export async function previaCobranca(tx: Tx, clienteId: number) {
  const cliente = await clienteExistente(tx, clienteId);
  const abertas = (await dividasCliente(tx, clienteId)).filter(divida => divida.saldo.gt(0));
  if (!abertas.length) throw conflito('O cliente não tem saldo a cobrar.');
  const valorTotal = resumo(abertas).saldo;
  const linhas = [`Olá, ${cliente.nome}! Tudo bem?`, '', 'Segue o resumo dos atendimentos pendentes dos seus pets:', ''];
  let pagamentos = zero;
  let compensacoes = zero;
  for (const { atendimento, abatimentos, saldo, createdAt } of abertas) {
    const data = DateTime.fromJSDate(atendimento.entregueEm ?? createdAt, { zone: fuso }).toFormat('dd/MM/yyyy');
    const nomes = atendimento.servicos.map(servico => servico.nomeServicoSnapshot).join(', ');
    linhas.push(`${data} – ${atendimento.animal.nome} – ${nomes}: ${reais(saldo)} em aberto`);
    const preco = dadosPreco.safeParse(atendimento.dadosPreco);
    if (preco.success && preco.data.lavagens > 0) {
      linhas.push(`  Lavagens no atendimento: ${preco.data.lavagens}`);
    }
    if (preco.success && preco.data.adicional > 0 && !preco.data.manual) {
      linhas.push(`  Adicional de atendimento informado: ${reais(new Prisma.Decimal(preco.data.adicional).div(100))}`);
    }
    for (const item of abatimentos) {
      const pagamento = item.movimentacao.tipo === 'PAGAMENTO';
      linhas.push(`  ${pagamento ? 'Pagamento' : 'Compensação'} já abatido: ${reais(item.valor)}`);
      if (pagamento) pagamentos = pagamentos.plus(item.valor);
      else compensacoes = compensacoes.plus(item.valor);
    }
  }
  linhas.push('', `Total dos serviços com saldo em aberto: ${reais(somar(abertas.map(item => item.valorAtual)))}`,
    `Pagamentos abatidos: ${reais(pagamentos)}`, `Compensações abatidas: ${reais(compensacoes)}`,
    '', `*Valor restante: ${reais(valorTotal)}.*`, '', 'Agradecemos pela preferência!');
  return {
    clienteId, telefone: cliente.telefone, valorTotal, mensagem: linhas.join('\n'),
    itens: abertas.map(divida => ({ dividaId: divida.id, saldoContemplado: divida.saldo, coberturaVigente: divida.saldo }))
  };
}

export async function prepararCobranca(tx: Tx, clienteId: number) {
  const { itens, ...cobranca } = await previaCobranca(tx, clienteId);
  return tx.cobranca.create({ data: { ...cobranca, itens: { create: itens } }, include: { itens: true } });
}

export async function confirmarCobranca(tx: Tx, clienteId: number, id: number) {
  const rascunho = await tx.cobranca.findFirst({ where: { id, clienteId }, include: { itens: true } });
  if (!rascunho) throw ausente('Rascunho de cobrança não encontrado.');
  if (rascunho.confirmadaEm) return rascunho;
  return tx.cobranca.update({ where: { id }, data: { confirmadaEm: new Date() }, include: { itens: true } });
}
