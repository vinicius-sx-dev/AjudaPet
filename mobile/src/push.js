import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Botao, Erro, Texto, useDados, useEnvio } from './ui';

const chave = 'ajudapet.push';
const projeto = Constants.expoConfig?.extra?.eas?.projectId;
const notificacoes = () => require('expo-notifications');

async function dadosLocais() {
  return JSON.parse(await SecureStore.getItemAsync(chave) ?? 'null');
}

async function registrar(requisitar, instalacao) {
  const api = notificacoes();
  if (Platform.OS === 'android') await api.setNotificationChannelAsync('pagamentos-atrasados', {
    name: 'Pagamentos em atraso', importance: api.AndroidImportance.DEFAULT
  });
  const token = (await api.getExpoPushTokenAsync({ projectId: projeto })).data;
  const registro = await requisitar('/dispositivos/push', { metodo: 'POST', dados: {
    instalacao, token, plataforma: Platform.OS
  } });
  await SecureStore.setItemAsync(chave, JSON.stringify({ instalacao, id: registro.id, ativo: true }));
}

export async function desativarPush(requisitar) {
  const dados = await dadosLocais();
  if (!dados?.ativo) return;
  await requisitar('/dispositivos/push/' + dados.id, { metodo: 'DELETE' });
  await SecureStore.setItemAsync(chave, JSON.stringify({ ...dados, ativo: false }));
}

export function usarPush(token, requisitar, abrirRelatorio) {
  useEffect(() => {
    if (!token || !projeto) return;
    const api = notificacoes();
    let cancelado = false;
    function abrir(resposta) {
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

export function PreferenciaPush({ app }) {
  const status = useDados(app.requisitar, '/dispositivos/push/status', app.versao);
  const [ativo, definirAtivo] = useState(false);
  const envio = useEnvio(app.requisitar);
  useEffect(() => { dadosLocais().then(dados => definirAtivo(Boolean(dados?.ativo))).catch(() => {}); }, []);
  return <>
    <Texto suave>{ativo ? 'Avisos no aparelho ativados' : 'Avisos no aparelho desativados'}</Texto>
    <Erro mensagem={envio.erro} />
    <Botao titulo={ativo ? 'Desativar avisos no aparelho' : 'Ativar avisos no aparelho'} tipo="leve"
      disabled={envio.ocupado || (!ativo && (!projeto || !status.dados?.habilitado))}
      onPress={() => envio.executar(async () => {
        if (ativo) await desativarPush(app.requisitar);
        else {
          const api = notificacoes();
          if (Platform.OS === 'android') await api.setNotificationChannelAsync('pagamentos-atrasados', {
            name: 'Pagamentos em atraso', importance: api.AndroidImportance.DEFAULT
          });
          if (!(await api.requestPermissionsAsync()).granted) {
            throw new (require('./erros.cjs').ErroVisivel)('Autorize notificações nos ajustes do aparelho.');
          }
          const anterior = await dadosLocais();
          await registrar(app.requisitar, anterior?.instalacao ?? randomUUID());
        }
        definirAtivo(!ativo);
      })} />
  </>;
}
