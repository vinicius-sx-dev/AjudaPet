import React, { useState } from 'react';
import { View } from 'react-native';
import { Botao, Campo, Erro, Estado, Texto, estilo, useDados, useEnvio } from './ui';

const campos = [
  ['nome', 'Nome do petshop'], ['logradouro', 'Logradouro'], ['numero', 'Número'],
  ['complemento', 'Complemento'], ['bairro', 'Bairro'], ['municipio', 'Município'],
  ['uf', 'UF'], ['cep', 'CEP'], ['raioKm', 'Raio em km'], ['municipiosVizinhos', 'Municípios vizinhos na mesma UF (separados por vírgula)']
];

function Editor({ app, atual, sugestao }) {
  const [dados, definirDados] = useState({ raioKm: 30, ...atual?.endereco,
    municipiosVizinhos: atual?.endereco.municipiosVizinhos.join(', ') ?? '' });
  const [validado, definirValidado] = useState(null);
  const envio = useEnvio(app.requisitar);
  function endereco() {
    const campos = Object.fromEntries(Object.entries(dados).filter(([, valor]) => String(valor).trim()));
    return { ...campos, uf: dados.uf?.trim().toUpperCase(), raioKm: Number(dados.raioKm),
      municipiosVizinhos: dados.municipiosVizinhos.split(',').map(nome => nome.trim()).filter(Boolean) };
  }
  return <>
    {sugestao && !atual && <Texto suave>Endereço usado na configuração anterior: {sugestao}</Texto>}
    <View style={estilo.painel}>{campos.map(([chave, rotulo]) => <Campo key={chave} rotulo={rotulo}
      value={String(dados[chave] ?? '')} editable={!envio.ocupado}
      keyboardType={['cep', 'raioKm'].includes(chave) ? 'number-pad' : 'default'}
      onChangeText={valor => {
        definirValidado(null);
        definirDados(anteriores => ({ ...anteriores, [chave]: valor }));
      }} />)}</View>
    <Erro mensagem={envio.erro} />
    <Botao titulo="Validar endereço" disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
      definirValidado(await enviar('/configuracoes/petshop/validar-endereco', 'POST', endereco()));
    })} />
    {validado && <View style={estilo.painel}>
      <Texto>{validado.endereco}</Texto>
      <Botao titulo="Confirmar endereço da base" disabled={envio.ocupado} onPress={() => envio.executar(async enviar => {
        await enviar('/configuracoes/petshop', 'PATCH', {
          endereco: endereco(), placeId: validado.placeId, revisao: atual?.revisao ?? 0
        });
        app.concluir();
      })} />
    </View>}
  </>;
}

export function Petshop({ app }) {
  const recurso = useDados(app.requisitar, '/configuracoes/petshop', app.versao);
  return <Estado recurso={recurso}>
    {recurso.dados && <Editor app={app} {...recurso.dados} />}
  </Estado>;
}
