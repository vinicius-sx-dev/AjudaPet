import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as esperar } from 'node:timers/promises';

const diretorio = process.argv[2] ?? 'src';
// Revisões anteriores à migração ainda usam .js.
const arquivo = existsSync(resolve(diretorio, 'rotas.ts')) ? 'rotas.ts' : 'rotas.js';
const { calcularRota } = await import(pathToFileURL(resolve(diretorio, arquivo)).href);
const cidade = { pais: 'BR', uf: 'PR', municipio: 'Fixture', lat: -24.5, lng: -51.6 };
const configuracao = { placeId: 'base',
  endereco: { municipio: 'Fixture', uf: 'PR', raioKm: 30, municipiosVizinhos: [] } };
const p = { lat: cidade.lat, lng: cidade.lng };
for (const n of [1, 3, 12]) {
  const tempos: number[] = [];
  let contagem = { geocoding: 0, routes: 0 };
  for (let i = 0; i < 20; i++) {
    contagem = { geocoding: 0, routes: 0 };
    const google = {
      configurado: true, base: 'base',
      geocodificar: async (placeId: string) => {
        contagem.geocoding++;
        await esperar(10);
        return { ...cidade, placeId };
      },
      geocodificarCoordenadas: async () => {
        contagem.geocoding++;
        await esperar(10);
        return cidade;
      },
      rota: async (_: unknown, __: unknown, pontos: unknown[]) => {
        contagem.routes++;
        await esperar(15);
        return { ordem: pontos.map((_, i) => i), metros: 100, segundos: 50, linha: '??' };
      }
    };
    const clientes = Array.from({ length: n }, (_, i) => ({ id: i + 1, endereco: 'Casa ' + i, itens: [{ id: i + 1 }] }));
    const inicio = performance.now();
    const resultado = await calcularRota({ tipo: 'entrega', origem: p, clientes }, google, async () => clientes, configuracao, true);
    if (resultado.paradas?.length !== n) throw new Error('Fixture da rota incompleta.');
    tempos.push(performance.now() - inicio);
  }
  tempos.sort((a, b) => a - b);
  console.log(JSON.stringify({ n, p50Ms: Math.round(tempos[9]), p95Ms: Math.round(tempos[18]), ...contagem }));
}
