import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { ErroVisivel, mensagemDaFalha } from './erros';
import { valorEditavel, reais } from './formatos';
import { Botao, Campo, Erro, Estado, Grupo, Texto, estilo, useAtraso, useDados, useEnvio } from './ui';
import type { AnimalResumo, DadosPreco, PerfilPreco, PropsTela, Servico } from './tipos';

const portes = ['P', 'M', 'G'] as const;
const categorias = ['Fixo', 'Variável', 'Salário', 'Pró-labore'] as const;
type Porte = typeof portes[number];
type ValoresPorte = Record<Porte, number>;
type Config = {
  horas: number; margem: number; minimo: number; arredondamento: number;
  custos: { nome: string; categoria: typeof categorias[number]; mensal: number }[];
  equipamentos: { nome: string; preco: number; meses: number }[];
  produtos: ValoresPorte; minutosLavagem: ValoresPorte; servicos: Record<number, ValoresPorte>;
};
type ConfigSalva = { dados: Config; custoHora: string };
const rota = '/gestao/precificacao';
const zeros = { P: 0, M: 0, G: 0 };
const inicial: Config = {
  horas: 0, margem: 0, minimo: 0, arredondamento: 0, custos: [], equipamentos: [],
  produtos: zeros, minutosLavagem: zeros, servicos: {}
};

const moeda = (valor: number) => valorEditavel((valor / 100).toFixed(2));

function Numero({ rotulo, valor, mudar, monetario = false, opcional = false }:
  { rotulo: string; valor: number | null; mudar: (valor: number | null) => void; monetario?: boolean; opcional?: boolean }) {
  const formatar = (numero: number | null) => numero === null ? '' : monetario ? moeda(numero) : String(numero);
  const [rascunho, definir] = useState(() => formatar(valor));
  const [foco, definirFoco] = useState(false);
  return <Campo rotulo={rotulo} value={foco ? rascunho : formatar(valor)}
    keyboardType={monetario ? 'decimal-pad' : 'number-pad'}
    onFocus={() => { definir(formatar(valor).replace(/\./g, '')); definirFoco(true); }}
    onBlur={() => definirFoco(false)}
    onChangeText={texto => {
      if (!(monetario ? /^\d{0,7}(?:[.,]\d{0,2})?$/ : /^\d{0,5}$/).test(texto)) return;
      definir(texto);
      const numero = Number(texto.replace(',', '.'));
      mudar(texto === '' && opcional ? null : Math.round((Number.isFinite(numero) ? numero : 0) * (monetario ? 100 : 1)));
    }} />;
}

export function Precificacao({ app }: PropsTela) {
  const recurso = useDados<ConfigSalva | null>(app.requisitar, rota, app.versao);
  const servicos = useDados<Servico[]>(app.requisitar, '/servicos', app.versao);
  return <Estado recurso={recurso}>{recurso.dados !== undefined &&
    <Editor app={app} registro={recurso.dados} servicos={servicos.dados ?? []} />}
    {servicos.erro && <Erro mensagem={servicos.erro} />}
  </Estado>;
}

function Editor({ app, registro, servicos }: PropsTela & { registro: ConfigSalva | null; servicos: Servico[] }) {
  const [rascunho, definir] = useState<Config | null>(null);
  const config = rascunho ?? registro?.dados ?? inicial;
  const envio = useEnvio(app.requisitar);
  const gemini = useEnvio(app.requisitar);
  const [sugestao, sugerir] = useState<{ indice: number; meses: number | null; justificativa: string } | null>(null);
  const alterar = (dados: Partial<Config>) => definir(atual => ({ ...(atual ?? config), ...dados }));
  const custos = (indice: number, dados: Partial<Config['custos'][number]>) =>
    alterar({ custos: config.custos.map((item, i) => i === indice ? { ...item, ...dados } : item) });
  const equipamento = (indice: number, dados: Partial<Config['equipamentos'][number]>) =>
    alterar({ equipamentos: config.equipamentos.map((item, i) => i === indice ? { ...item, ...dados } : item) });
  const mensal = config.custos.reduce((total, item) => total + item.mensal, 0)
    + config.equipamentos.reduce((total, item) => total + (item.meses > 0 ? item.preco / item.meses : 0), 0);

  return <>
    <Grupo titulo="Preço por hora">
      <Numero rotulo="Horas produtivas por mês" valor={config.horas} mudar={horas => alterar({ horas: horas ?? 0 })} />
      {config.horas > 0 && <Texto>Custo por hora: {reais((mensal / config.horas / 100).toFixed(2))}</Texto>}
      <Numero rotulo="Margem sobre o preço de venda (%)" valor={config.margem} mudar={margem => alterar({ margem: margem ?? 0 })} />
      <Numero rotulo="Preço mínimo (R$)" valor={config.minimo} monetario mudar={minimo => alterar({ minimo: minimo ?? 0 })} />
      <Numero rotulo="Arredondar para cima em múltiplos de (R$)" valor={config.arredondamento} monetario mudar={arredondamento => alterar({ arredondamento: arredondamento ?? 0 })} />
    </Grupo>
    <Grupo titulo="Custos mensais">
      <Texto suave>Registre aqui os gastos mensais. Lance os produtos usados em cada lavagem no bloco de produtos.</Texto>
      {config.custos.map((item, indice) => <View key={indice} style={estilo.painel}>
        <Campo rotulo="Nome do custo" value={item.nome} maxLength={120} onChangeText={nome => custos(indice, { nome })} />
        <View style={estilo.linha}>{categorias.map(categoria => <Botao key={categoria} titulo={categoria} tipo="leve"
          selecionado={item.categoria === categoria} onPress={() => custos(indice, { categoria })} />)}</View>
        <Numero rotulo="Valor mensal (R$)" valor={item.mensal} monetario mudar={mensal => custos(indice, { mensal: mensal ?? 0 })} />
        <Botao titulo="Remover custo" tipo="discreto" onPress={() => alterar({ custos: config.custos.filter((_, i) => i !== indice) })} />
      </View>)}
      <Botao titulo="Adicionar custo" tipo="leve" disabled={config.custos.length >= 50}
        onPress={() => alterar({ custos: [...config.custos, { nome: '', categoria: 'Fixo', mensal: 0 }] })} />
    </Grupo>
    <Grupo titulo="Desgaste de equipamentos">
      {config.equipamentos.map((item, indice) => <View key={indice} style={estilo.painel}>
        <Campo rotulo="Equipamento, marca e modelo" value={item.nome} maxLength={120} editable={!gemini.ocupado}
          onChangeText={nome => { sugerir(null); equipamento(indice, { nome }); }} />
        <Numero rotulo="Preço de compra (R$)" valor={item.preco} monetario mudar={preco => equipamento(indice, { preco: preco ?? 0 })} />
        <Numero rotulo="Vida útil em meses" valor={item.meses} mudar={meses => equipamento(indice, { meses: meses ?? 0 })} />
        <Botao titulo={gemini.ocupado ? 'Consultando Gemini…' : 'Estimar vida útil com Gemini'} tipo="leve"
          disabled={gemini.ocupado || !item.nome.trim()} onPress={() => gemini.executar(async enviar => {
            sugerir(null);
            const resposta = await enviar<{ meses: number | null; justificativa: string }>(
              rota + '/estimar-vida-util', 'POST', { equipamento: item.nome.trim() }
            );
            sugerir({ indice, ...resposta });
          })} />
        {sugestao?.indice === indice && <>
          <Texto>{sugestao.meses === null ? '' : `${sugestao.meses} meses. `}{sugestao.justificativa}</Texto>
          {sugestao.meses !== null && <Botao titulo="Usar estimativa" tipo="leve"
            onPress={() => { equipamento(indice, { meses: sugestao.meses ?? 0 }); sugerir(null); }} />}
        </>}
        <Botao titulo="Remover equipamento" tipo="discreto" disabled={gemini.ocupado}
          onPress={() => { sugerir(null); alterar({ equipamentos: config.equipamentos.filter((_, i) => i !== indice) }); }} />
      </View>)}
      <Erro mensagem={gemini.erro} />
      <Botao titulo="Adicionar equipamento" tipo="leve" disabled={config.equipamentos.length >= 50}
        onPress={() => alterar({ equipamentos: [...config.equipamentos, { nome: '', preco: 0, meses: 0 }] })} />
    </Grupo>
    <Grupo titulo="Produtos e tempo por lavagem">
      {portes.map(porte => <View key={porte} style={estilo.painel}>
        <Numero rotulo={`Porte ${porte} · Produto por lavagem (R$)`} valor={config.produtos[porte]} monetario
          mudar={valor => alterar({ produtos: { ...config.produtos, [porte]: valor ?? 0 } })} />
        <Numero rotulo={`Porte ${porte} · Minutos por lavagem`} valor={config.minutosLavagem[porte]}
          mudar={valor => alterar({ minutosLavagem: { ...config.minutosLavagem, [porte]: valor ?? 0 } })} />
      </View>)}
    </Grupo>
    <Grupo titulo="Tempo base dos serviços">
      <Texto suave>Inclua secagem, tosa e acabamento no tempo base. O app acrescenta o tempo das lavagens ao estimar o total.</Texto>
      {servicos.filter(servico => servico.ativo).map(servico => <View key={servico.id} style={estilo.painel}>
        <Text style={estilo.subtitulo}>{servico.nome}</Text>
        {portes.map(porte => <Numero key={porte} rotulo={`Porte ${porte} · Minutos`} valor={config.servicos[servico.id]?.[porte] ?? 0}
          mudar={valor => alterar({ servicos: { ...config.servicos,
            [servico.id]: { ...(config.servicos[servico.id] ?? zeros), [porte]: valor ?? 0 }
          } })} />)}
      </View>)}
    </Grupo>
    <Erro mensagem={envio.erro} />
    <Botao titulo={envio.ocupado ? 'Salvando…' : 'Salvar custos e regras'} disabled={envio.ocupado || !rascunho}
      onPress={() => envio.executar(async enviar => {
        if (config.margem > 95) throw new ErroVisivel('Informe uma margem entre 0% e 95%.');
        if (Object.values(config.minutosLavagem).some(minutos => minutos > 120)
          || Object.values(config.servicos).some(tempos => Object.values(tempos).some(minutos => minutos > 720))) {
          throw new ErroVisivel('Informe até 120 minutos por lavagem e até 720 minutos por serviço.');
        }
        if (!config.horas || config.equipamentos.some(item => !item.meses || !item.nome.trim()) || config.custos.some(item => !item.nome.trim())) {
          throw new ErroVisivel('Informe as horas produtivas, os nomes dos itens e a vida útil dos equipamentos.');
        }
        await enviar(rota, 'PATCH', config);
        app.atualizar();
        app.concluir();
      })} />
  </>;
}

export function perfilInicial(animal: Pick<AnimalResumo, 'perfilPreco' | 'porte'>): PerfilPreco {
  if (animal.perfilPreco) return animal.perfilPreco;
  const porte = animal.porte.trim().toLowerCase();
  return {
    porte: /^(g|gg|grande|gigante)$/.test(porte) ? 'G' : /^(m|médio|medio)$/.test(porte) ? 'M' : 'P',
    lavagens: 1, minutos: null, comportamento: '', adicional: 0
  };
}

export function CamposPreco({ dados, mudar }: { dados: PerfilPreco; mudar: (dados: PerfilPreco) => void }) {
  return <>
    <Texto>Porte para cálculo</Texto>
    <View style={estilo.linha}>{portes.map(porte => <Botao key={porte} titulo={porte} tipo="leve" selecionado={dados.porte === porte}
      onPress={() => mudar({ ...dados, porte })} />)}</View>
    <Numero rotulo="Lavagens neste atendimento" valor={dados.lavagens} mudar={lavagens => mudar({ ...dados, lavagens: lavagens ?? 0 })} />
    <Numero rotulo="Tempo total em minutos (vazio para estimar)" valor={dados.minutos} opcional
      mudar={minutos => mudar({ ...dados, minutos })} />
    <Campo rotulo="Comportamento" value={dados.comportamento} maxLength={120}
      onChangeText={comportamento => mudar({ ...dados, comportamento })} />
    <Numero rotulo="Adicional de comportamento (R$)" valor={dados.adicional} monetario
      mudar={adicional => mudar({ ...dados, adicional: adicional ?? 0 })} />
  </>;
}

export function DescontoPreco({ valor, mudar }: { valor: number; mudar: (valor: number) => void }) {
  return <Numero rotulo="Desconto (R$)" valor={valor} monetario mudar={desconto => mudar(desconto ?? 0)} />;
}

type Cotacao = { sugerido: string; combinado: boolean; minutos: number | null; custoHora?: string };
export function useCotacao(app: PropsTela['app'], animalId: number | undefined, servicoIds: number[], dados: DadosPreco | null) {
  const pedido = animalId && servicoIds.length && dados ? JSON.stringify({ animalId, servicoIds, dados }) : '';
  const estavel = useAtraso(pedido);
  const { requisitar, versao } = app;
  const [resposta, definir] = useState<{ pedido: string; versao: number; cotacao?: Cotacao; erro?: string }>();
  useEffect(() => {
    if (!estavel || estavel !== pedido) return;
    const controle = new AbortController();
    requisitar<Cotacao>('/precificacao/cotar', { metodo: 'POST', dados: JSON.parse(estavel), signal: controle.signal })
      .then(cotacao => { if (!controle.signal.aborted) definir({ pedido: estavel, versao, cotacao }); })
      .catch(erro => { if (!controle.signal.aborted) definir({ pedido: estavel, versao, erro: mensagemDaFalha(erro) }); });
    return () => controle.abort();
  }, [requisitar, pedido, estavel, versao]);
  const atual = resposta?.pedido === pedido && resposta.versao === versao ? resposta : undefined;
  return { cotacao: atual?.cotacao, erro: atual?.erro, carregando: Boolean(pedido && !atual) };
}
