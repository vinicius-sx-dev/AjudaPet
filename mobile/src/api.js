import * as SecureStore from 'expo-secure-store';
import rede from './requisicao.cjs';

const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
const sessao = 'ajudapet.sessao';
const rascunho = 'ajudapet.cobranca';

export const lerSessao = () => SecureStore.getItemAsync(sessao);
export const salvarSessao = token => SecureStore.setItemAsync(sessao, token);
export const apagarSessao = () => SecureStore.deleteItemAsync(sessao);
export const lerRascunho = () => SecureStore.getItemAsync(rascunho);
export const salvarRascunho = valor => SecureStore.setItemAsync(rascunho, JSON.stringify(valor));
export const apagarRascunho = () => SecureStore.deleteItemAsync(rascunho);

export function api(rota, opcoes) {
  return rede.requisicao(base, rota, opcoes);
}
