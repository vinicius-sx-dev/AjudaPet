import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { ErroVisivel } from './erros';
import type { PropsTela, Requisitar } from './tipos';
import { Erro, Item, useDados, useEnvio } from './ui';

interface Registro { instalacao: string; id: number; ativo: boolean }

const chave = 'ajudapet.push';
// O projectId do EAS também existe em builds sem FCM/APNs. Só o indicador push habilita o módulo nativo.
const projeto: string | undefined = Constants.expoConfig?.extra?.push ? Constants.expoConfig.extra.eas?.projectId : undefined;
const notificacoes = () => require('expo-notifications') as typeof import('expo-notifications');

async function dadosLocais(): Promise<Registro | null> {
  return JSON.parse(await SecureStore.getItemAsync(chave) ?? 'null');
}

async function registrar(requisitar: Requisitar, instalacao: string) {
  const api = notificacoes();
  if (Platform.OS === 'android') await api.setNotificationChannelAsync('pagamentos-atrasados', {
    name: 'Pagamentos em atraso', importance: api.AndroidImportance.DEFAULT
  });
  const token = (await api.getExpoPushTokenAsync({ projectId: projeto })).data;
  const registro = await requisitar<{ id: number }>('/dispositivos/push', { metodo: 'POST', dados: {
    instalacao, token, plataforma: Platform.OS
  } });
  await SecureStore.setItemAsync(chave, JSON.stringify({ instalacao, id: registro.id, ativo: true }));
}

export async function desativarPush(requisitar: Requisitar) {
  const dados = await dadosLocais();
  if (!dados?.ativo) return;
  await requisitar('/dispositivos/push/' + dados.id, { metodo: 'DELETE' });
  await SecureStore.setItemAsync(chave, JSON.stringify({ ...dados, ativo: false }));
}

export function usarPush(token: string | null, requisitar: Requisitar, abrirRelatorio: () => void) {
  useEffect(() => {
    if (!token || !projeto) return;
    const api = notificacoes();
    let cancelado = false;
    function abrir(resposta: import('expo-notifications').NotificationResponse | null) {
      if (!cancelado && resposta?.notification.request.content.data?.tela === 'inadimplencia') {
        abrirRelatorio();
        api.clearLastNotificationResponse();
      }
    }
    async function atualizar() {
      const dados = await dadosLocais();
      if (!cancelado && dados?.ativo) {
        if ((await api.getPermissionsAsync()).granted) await registrar(requisitar, dados.instalacao);
        else await desativarPush(requisitar);
      }
    }
    void atualizar().catch(() => {});
    abrir(api.getLastNotificationResponse());
    const toque = api.addNotificationResponseReceivedListener(abrir);
    const troca = api.addPushTokenListener(() => { void atualizar().catch(() => {}); });
    return () => { cancelado = true; toque.remove(); troca.remove(); };
  }, [token, requisitar, abrirRelatorio]);
}

export function PreferenciaPush({ app }: PropsTela) {
  const status = useDados<{ habilitado: boolean }>(app.requisitar, '/dispositivos/push/status', app.versao);
  const [ativo, definirAtivo] = useState(false);
  const envio = useEnvio(app.requisitar);
  useEffect(() => { dadosLocais().then(dados => definirAtivo(Boolean(dados?.ativo))).catch(() => {}); }, []);
  return <>
    <Erro mensagem={envio.erro} />
    <Item icone="sino" titulo="Avisos de atraso" ligado={ativo}
      descricao={!projeto || !status.dados?.habilitado ? 'Ainda não disponíveis neste aparelho' : 'Uma notificação quando houver pagamento em atraso'}
      disabled={envio.ocupado || (!ativo && (!projeto || !status.dados?.habilitado))}
      onPress={() => envio.executar(async () => {
        if (ativo) await desativarPush(app.requisitar);
        else {
          const api = notificacoes();
          if (Platform.OS === 'android') await api.setNotificationChannelAsync('pagamentos-atrasados', {
            name: 'Pagamentos em atraso', importance: api.AndroidImportance.DEFAULT
          });
          if (!(await api.requestPermissionsAsync()).granted) {
            throw new ErroVisivel('Autorize notificações nos ajustes do aparelho.');
          }
          const anterior = await dadosLocais();
          await registrar(app.requisitar, anterior?.instalacao ?? randomUUID());
        }
        definirAtivo(!ativo);
      })} />
  </>;
}
