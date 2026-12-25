import * as SecureStore from 'expo-secure-store';
import { requisicao } from './requisicao';
import type { Opcoes, Rascunho } from './tipos';

const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
const sessao = 'ajudapet.sessao';
const rascunho = 'ajudapet.cobranca';

export const lerSessao = () => SecureStore.getItemAsync(sessao);
export const salvarSessao = (token: string) => SecureStore.setItemAsync(sessao, token);
export const apagarSessao = () => SecureStore.deleteItemAsync(sessao);
export const lerRascunho = () => SecureStore.getItemAsync(rascunho);
export const salvarRascunho = (valor: Rascunho) => SecureStore.setItemAsync(rascunho, JSON.stringify(valor));
export const apagarRascunho = () => SecureStore.deleteItemAsync(rascunho);

export function api<T = unknown>(rota: string, opcoes?: Opcoes): Promise<T> {
  return requisicao<T>(base, rota, opcoes);
}
