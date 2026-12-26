import { useState } from 'react';
import { View } from 'react-native';
import { Botao, Campo, Erro, Estado, Texto, estilo, useDados, useEnvio } from './ui';
import { mascaraCep, mascaraRaio, mascaraUf } from './formatos';
import type { ConfiguracaoBase, Endereco, PropsTela } from './tipos';

type Formulario = Record<string, string | number | undefined> & { municipiosVizinhos: string };
const campos: [string, string][] = [
  ['nome', 'Nome do petshop'], ['logradouro', 'Logradouro'], ['numero', 'Número'],
  ['complemento', 'Complemento'], ['bairro', 'Bairro'], ['municipio', 'Município'],
  ['uf', 'UF'], ['cep', 'CEP'], ['raioKm', 'Raio em km'], ['municipiosVizinhos', 'Municípios vizinhos na mesma UF (separados por vírgula)']
];

const mascaras: Record<string, (valor: string) => string> = { cep: mascaraCep, uf: mascaraUf, raioKm: mascaraRaio };

function Editor({ app, atual, sugestao }: PropsTela & ConfiguracaoBase) {
  const [dados, definirDados] = useState<Formulario>({ raioKm: 30, ...atual?.endereco,
    municipiosVizinhos: atual?.endereco.municipiosVizinhos.join(', ') ?? '' });
  const [validado, definirValidado] = useState<{ endereco: string; placeId: string } | null>(null);
  const envio = useEnvio(app.requisitar);
  function endereco(): Partial<Endereco> {
    const campos = Object.fromEntries(Object.entries(dados).filter(([, valor]) => String(valor ?? '').trim()));
    return { ...campos, uf: String(dados.uf ?? '').trim().toUpperCase() || undefined, raioKm: Number(dados.raioKm),
      municipiosVizinhos: dados.municipiosVizinhos.split(',').map(nome => nome.trim()).filter(Boolean) };
  }
  return <>
    {sugestao && !atual && <Texto suave>Endereço usado na configuração anterior: {sugestao}</Texto>}
    <View style={estilo.painel}>{campos.map(([chave, rotulo]) => <Campo key={chave} rotulo={rotulo}
      value={String(dados[chave] ?? '')} editable={!envio.ocupado}
      keyboardType={['cep', 'raioKm'].includes(chave) ? 'number-pad' : 'default'} mascara={mascaras[chave]}
      autoCapitalize={chave === 'uf' ? 'characters' : 'sentences'}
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

export function Petshop({ app }: PropsTela) {
  const recurso = useDados<ConfiguracaoBase>(app.requisitar, '/configuracoes/petshop', app.versao);
  return <Estado recurso={recurso}>
    {recurso.dados && <Editor app={app} {...recurso.dados} />}
  </Estado>;
}
