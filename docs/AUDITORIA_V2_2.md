# Auditoria e migração V2.2

Base: `c07ec32` (`fix/v2-1-rotas-financeiro-envio`) unida a `582a447` (`main`). O histórico é linear. A branch V2.1 contém todas as outras, e a `main` só tinha a mais os perfis do EAS. Resultado na branch `refactor/typescript-v2-2`.

## Defeitos corrigidos

| ID | Gravidade | Problema | Causa | Regressão |
|---|---|---|---|---|
| D1 | Crítica | Um pagamento podia não ser lançado. Depois de um envio sem resposta, um pagamento igual do mesmo cliente, mesmo semanas depois, recebia o registro antigo como se fosse sucesso | Chave de idempotência guardada no aparelho sem prazo | `regressoes`: repetição segura |
| D2 | Crítica | O GPS integrado nunca iniciava em aparelho real | `startUpdatingLocation()` não devolve Promise no SDK 0.19.1 e o app chamava `.catch()`. O mock do teste escondia | `navegacao` |
| D3 | Alta | "Previstos", "previsão" e "aguardando" sempre zerados no fechamento e no balanço | Filtro por `createdAt` que a consulta não carregava | AUD-01 |
| D4 | Alta | Pet recebido antes do dia agendado sumia do Operacional de hoje | Filtro só incluía recebidos de dias anteriores | AUD-02 |
| D5 | Alta | Sem GPS integrado, o motorista não conseguia registrar chegada nem avançar com um pet pendente. Só restava pular a casa | Ação existia apenas no fluxo nativo | rota sem GPS, ID 09/10/12 |
| D6 | Alta | Atrás de proxy, 20 senhas erradas de qualquer pessoa bloqueavam o login da loja | IP do proxy usado para todos | AUD-06 |
| D7 | Média | Abrir o app sem internet exigia digitar a senha de novo | Falha de rede tratada como sessão inválida | sessão |
| D8 | Média | Sair da conta falhava sem internet quando os avisos estavam ativos | Cancelamento remoto obrigatório | sessão |
| D9 | Média | Tela mostrava dados antigos sem avisar que a atualização falhou | Erro de atualização ignorado | dados em cache |
| D10 | Média | Cobrança abria o WhatsApp sem prévia | Prévia existia só na API | cobrança |
| D11 | Média | Prazo, cota, base e endereço apareciam como erro genérico | Mensagens do servidor sem tradução. Agora um teste varre o backend | mensagens |
| D12 | Média | Remarcar ocorrência que cruza a meia-noite sugeria fim antes do início | Fim montado na mesma data | datas |
| D13 | Média | App pedia permissão de microfone e serviço de áudio em segundo plano | Padrão do plugin `expo-audio` | conferir no próximo APK |
| D14 | Baixa | API aceitava rota de retirada para bloco de outro dia | Regra aplicada só na interface | AUD-05 |
| D15 | Baixa | Linha da prévia do mapa sem a cor e a espessura definidas | Nomes de propriedade inexistentes no SDK | verificação de tipos |

Ergonomia: seletor de dia em uma linha, horários sem data repetida, lista do Operacional visível sem rolar em 360 × 720, datas em DD/MM/AAAA, gesto entre Agenda e Operacional (pedido no documento e ausente no código).

## Desempenho

Massa local com 3.105 dívidas e 94 clientes, mediana de 9 execuções.

| Consulta | Antes | Depois |
|---|---:|---:|
| Lista de clientes | 602 ms | 31 ms |
| Prévia do fechamento do dia | 227 ms | 125 ms |

A nova consulta do fechamento foi comparada com o código anterior em 316 prévias e balanços sobre 3.000 visitas aleatórias, com estornos, compensações e ajustes. Fora os três campos do D3, os resultados são idênticos.

## TypeScript

`strict` nos dois projetos. O backend roda `.ts` direto em desenvolvimento e compila para `dist` em produção. O contrato da API no aplicativo está em `mobile/src/tipos.ts`. Continuam em JavaScript `app.config.js`, `withNavigation.js`, `jest.config.cjs` e `tests/setup.cjs`, lidos diretamente pelas ferramentas. Os testes são `.ts`, mas ficam fora da checagem de tipos por usarem substitutos parciais.

Os tipos de `tipos.ts` são declarados à mão e não validam a resposta em execução.

## Verificação

| Verificação | Resultado |
|---|---|
| Backend unitário | 68 aprovados |
| Integração HTTP + MySQL | 44 aprovados (35 anteriores e 9 novos) |
| Mobile | 81 aprovados (65 anteriores e 16 novos) |
| Pacotes Android e iOS (`expo export`) | Gerados. Não comprova GPS nem gestos |
| App (versão web temporária) + API + MySQL, resposta da entrega descartada e repetida | Uma dívida, uma baixa, saldo de R$ 60,00 |

Ambiente: Node 22.24, MySQL 8.0.46. O motor nativo do Prisma não pôde ser baixado, então a integração usou o motor WASM do mesmo Prisma 6.19.3 com driver MariaDB, e as migrations foram aplicadas pelo cliente MySQL. O fluxo de CI em `.github/workflows` repete tudo com motor nativo, `migrate deploy`, Node 24 e MySQL 8.4.

## Matriz do documento de passagem

| Situação | IDs |
|---|---|
| Aprovado por teste automatizado | 02, 03, 04, 05, 06, 07, 08, 09, 10, 11 (falha do mapa), 12, 14, 15, 16 |
| Parcial | 01 (sessão expirada coberta, sem formulário aberto), 13 (hash e revisões cobertos, sem corte das 18h30, por decisão do responsável), 17 (teclado e gesto exigem aparelho), 18 (rota legada coberta, atualização de APK não) |

## Implantação

1. Sem migration nova. Defina `TRUST_PROXY=1` na hospedagem.
2. Publique a API antes do aplicativo. O aplicativo anterior continua compatível.
3. Fechamentos antigos com visitas previstas passam a indicar "Há alterações após o fechamento", porque o D3 muda o resumo. As revisões gravadas não são alteradas.
4. Para reverter, volte a imagem anterior da API. Não há mudança de dados a desfazer.

## Pendências

- Aparelho: GPS integrado, arraste, gesto entre abas, teclado sobre campos no Android e retorno do WhatsApp.
- Resolvido em 25/12/2026: o dia pode ser fechado a qualquer hora, porque a loja não tem horário fixo. O corte das 18h30 do documento de passagem não se aplica.
- Ausentes: troca de senha pelo aplicativo (no servidor, use `implantacao/trocar-senha.sh`) e limpeza da tabela `Operacao`, que só cresce.
- O verificador diário de inadimplência percorre todas as dívidas vencidas, inclusive quitadas, a cada 15 minutos.
- `npm audit` aponta falhas apenas em ferramentas de build (CLI do Prisma e do Expo). A correção exige versões principais novas.
