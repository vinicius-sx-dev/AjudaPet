// API real com dados fictícios e um Google Maps simulado, só para gravar a ajuda. Exige banco local terminado em _test.
import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';

const banco = new URL(process.env.DATABASE_URL ?? '');
if (!['127.0.0.1', 'localhost'].includes(banco.hostname) || !banco.pathname.endsWith('_test')) {
  throw new Error('Use um banco MySQL local com nome terminado em _test. Todos os dados dele serão apagados.');
}
const { criarApp } = await import('../../../backend/src/app.ts');
const { db } = await import('../../../backend/src/db.ts');
const { Prisma } = await import(new URL('../../../backend/node_modules/@prisma/client/index.js', import.meta.url).href);
const { default: bcrypt } = await import(new URL('../../../backend/node_modules/bcrypt/bcrypt.js', import.meta.url).href);

const porta = Number(process.env.PORT ?? 4556);
const senha = 'senha-ficticia-da-ajuda';
const area = { municipio: 'Guarapuava', uf: 'PR', pais: 'BR', cep: '85010000' };
const casas = [
  { rua: 'Rua do Petshop, 10', numero: '10', lat: -25.3950, lng: -51.4620 }, { rua: 'Rua das Araucárias, 120', numero: '120', lat: -25.3885, lng: -51.4745 },
  { rua: 'Rua do Bosque, 45', numero: '45', lat: -25.3840, lng: -51.4590 }, { rua: 'Avenida Central, 800', numero: '800', lat: -25.3915, lng: -51.4470 }
];
// Percurso inventado que liga o petshop às casas de Ana e Fernanda. mapa.png foi desenhado com estes mesmos pontos.
const percurso = [[-25.395, -51.462], [-25.3935, -51.4655], [-25.3915, -51.4655], [-25.3915, -51.4745], [-25.3885, -51.4745], [-25.3885, -51.459],
  [-25.3915, -51.459], [-25.3915, -51.447], [-25.395, -51.447], [-25.395, -51.462]] as const;
function codificar(pontos: readonly (readonly [number, number])[]): string {
  let saida = '';
  let anterior = [0, 0];
  for (const [lat, lng] of pontos) {
    const atual = [Math.round(lat * 1e5), Math.round(lng * 1e5)];
    for (const i of [0, 1]) {
      const delta = (atual[i] ?? 0) - (anterior[i] ?? 0);
      let resto = delta < 0 ? ~(delta << 1) : delta << 1;
      while (resto >= 0x20) { saida += String.fromCharCode((0x20 | (resto & 0x1f)) + 63); resto >>= 5; }
      saida += String.fromCharCode(resto + 63);
    }
    anterior = atual;
  }
  return saida;
}
const googleMaps = {
  configurado: true, base: '',
  geocodificar: async (texto: string) => {
    const casa = casas.find(item => texto.startsWith(item.rua));
    return casa ? { lat: casa.lat, lng: casa.lng, numero: casa.numero, placeId: 'ficticio-' + casa.numero, endereco: casa.rua, ...area } : null;
  },
  geocodificarCoordenadas: async (ponto: { lat: number; lng: number }) => ({ ...ponto, ...area }),
  rota: async (_: unknown, __: unknown, paradas: unknown[]) => ({ ordem: paradas.map((_, i) => i), metros: 6400, segundos: 1260, linha: codificar(percurso) }),
  mapa: async () => readFileSync(new URL('./mapa.png', import.meta.url)).toString('base64')
};

const url = 'http://127.0.0.1:' + porta;
let token: string | undefined;
async function chamar(metodo: string, rota: string, dados?: unknown) {
  const resposta = await fetch(url + rota, { method: metodo, body: dados && JSON.stringify(dados), headers: {
    'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...(token && { Authorization: 'Bearer ' + token }) } });
  const corpo = await resposta.json();
  if (!resposta.ok) throw new Error(rota + ' ' + JSON.stringify(corpo));
  return corpo.dados;
}

async function semear() {
  await db.$transaction(async tx => {
    await tx.$executeRaw`SET FOREIGN_KEY_CHECKS = 0`;
    for (const nome of Object.values(Prisma.ModelName)) await tx.$executeRawUnsafe('DELETE FROM `' + nome + '`');
    await tx.$executeRaw`SET FOREIGN_KEY_CHECKS = 1`;
  });
  await db.administrador.create({ data: { id: 1, login: 'loja', senhaHash: await bcrypt.hash(senha, 4) } });
  await db.servico.createMany({ data: ['Banho', 'Tosa', 'Tosa higiênica'].map(nome => ({ nome })) });
  const servicos = await db.servico.findMany({ orderBy: { id: 'asc' } });
  token = undefined;
  token = (await chamar('POST', '/auth/login', { login: 'loja', senha })).token;
  await chamar('PATCH', '/configuracoes/petshop', { placeId: 'ficticio-10', revisao: 0, endereco: {
    nome: 'Petshop', logradouro: 'Rua do Petshop', numero: '10', municipio: area.municipio, uf: area.uf, cep: '85010-000' } });
  const pets: Record<string, { id: number }> = {};
  for (const [nome, casa, animais] of [
    ['Ana Beatriz Souza', 1, [['Bidu', 'CAO', 'Médio'], ['Mel', 'CAO', 'Pequeno']]], ['Carlos Lima', 2, [['Nina', 'GATO', 'Pequeno']]],
    ['Fernanda Oliveira', 3, [['Thor', 'CAO', 'Grande']]]] as const) {
    const cliente = await chamar('POST', '/clientes', { nome, telefone: '+55 42 90000-0000', endereco: casas[casa]?.rua });
    for (const [pet, especie, porte] of animais) pets[pet] = await chamar('POST', '/clientes/' + cliente.id + '/animais', { nome: pet, especie, porte });
  }
  const dia = (desvio: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + desvio * 86400000));
  const agendar = (pet: string, data: string, inicio: string, fim: string, extra = {}) => chamar('POST', '/atendimentos', {
    animalId: pets[pet]?.id, intervalo: { inicio: `${data}T${inicio}:00-03:00`, fim: `${data}T${fim}:00-03:00` }, servicoIds: [servicos[0]?.id],
    valorPrevisto: '80.00', modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PETSHOP', ...extra });
  const antiga = await agendar('Bidu', dia(-7), '08:00', '09:00', { statusInicial: 'RECEBIDO' });
  await chamar('POST', '/atendimentos/' + antiga.id + '/finalizar', { valorFinal: '30.00' });
  const passado = new Date(Date.now() - 7 * 86400000);
  await db.atendimento.update({ where: { id: antiga.id }, data: { recebidoEm: passado, entregueEm: passado } });
  await db.divida.updateMany({ data: { createdAt: passado } });
  const bloco = await agendar('Bidu', dia(0), '09:00', '10:30', { servicoIds: servicos.slice(0, 2).map(s => s.id) });
  const junto = { animalId: pets.Mel?.id, blocoHorarioId: bloco.blocoHorarioId, servicoIds: [servicos[0]?.id],
    valorPrevisto: '60.00', modalidadeRetirada: 'PETSHOP', modalidadeDevolucao: 'PETSHOP' };
  await chamar('POST', '/atendimentos', junto);
  await chamar('POST', '/atendimentos', { ...junto, animalId: pets.Thor?.id, valorPrevisto: '95.00' });
  await agendar('Nina', dia(0), '11:00', '12:00', { modalidadeRetirada: 'PROPRIETARIO' });
}

const app = criarApp({ segredo: randomBytes(32).toString('hex'), googleMaps, log: { info() {}, error: console.error } }).listen(porta, '127.0.0.1');
await once(app, 'listening');
await semear();
// Cada gravação começa do mesmo ponto.
createServer(async (_, res) => {
  try { await semear(); res.end('ok'); } catch (erro) { console.error(erro); res.statusCode = 500; res.end(); }
}).listen(porta + 10, '127.0.0.1');
console.log('Ajuda pronta para gravar em ' + url);
