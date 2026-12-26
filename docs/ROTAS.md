# Rotas de retirada e devolução

## Ativar o Google Maps, passo a passo

São duas chaves, porque cada uma fica em um lugar e tem uma proteção diferente.

| O que liga | Onde configurar | Variável |
|---|---|---|
| Cálculo da rota e conferência de endereços | Servidor (Northflank) | `GOOGLE_MAPS_API_KEY` |
| Permissão para navegar no aplicativo | Servidor (Northflank) | `MAPS_NATIVE_NAVIGATION_ENABLED=1` |
| Mapa e navegação dentro do aplicativo | Expo, antes de gerar o APK | `GOOGLE_NAV_ANDROID_KEY` |

1. No [Google Cloud](https://console.cloud.google.com/), crie um projeto e ative o faturamento. Crie também um alerta de orçamento.
2. Em APIs e serviços, ative **Geocoding API**, **Routes API**, **Maps Static API**, **Navigation SDK** e **Maps SDK for Android**.
3. Crie a **chave do servidor**. Em restrições de API, permita só Geocoding, Routes e Maps Static. Restrição por IP só funciona se a hospedagem tiver IP de saída fixo.
4. Crie a **chave do aplicativo**. Em restrições de aplicativo, escolha Android, informe o pacote `com.ajudapet.app` e o SHA-1 da assinatura. Em restrições de API, permita só Navigation SDK e Maps SDK for Android. O SHA-1 aparece com `npx eas-cli credentials --platform android`, perfil `preview`.
5. Na Northflank, preencha as duas variáveis do servidor e reinicie o serviço.
6. Em `mobile`, grave a chave do aplicativo e gere um APK novo:

   ```powershell
   npx eas-cli env:create --environment preview --name GOOGLE_NAV_ANDROID_KEY --value CHAVE_DO_APLICATIVO --visibility sensitive
   npx eas-cli build --platform android --profile preview
   ```

7. No aplicativo, confirme o endereço em **Configurações > Endereço do petshop**. O raio e os municípios vizinhos definem até onde a rota pode ir, inclusive o ponto de partida.

A tela da rota informa qual dessas partes ainda falta. Se o Google recusar uma chave, o motivo aparece nos logs do servidor na linha `google_maps_negado`, sem mostrar a chave.

## Operação

1. No **Operacional**, abra a rota de retirada ou de entrega. A retirada usa um bloco de hoje. A entrega inclui pets recebidos e ainda aguardando devolução pelo petshop.
2. Confira o endereço do petshop em **Configurações**. Selecione até 12 casas e a partida por GPS, base ou endereço digitado. Endereços recusados podem ser corrigidos na seleção ou removidos. A correção vale para essa rota.
3. Confira a ordem da prévia e confirme. Uma rota ativa é compartilhada pelos dispositivos autenticados. **Minimizar mapa** mantém a rota disponível ao circular pelo AjudaPet.
4. O **Iniciar navegação** pede consentimento e posição atual. O app usa um token recente quando a origem e os destinos correspondem. Se o SDK rejeitar o token, ele pode calcular com a ordem aprovada e exibe **Trajeto recalculado pelo GPS**.
5. Durante o trajeto, o mapa ocupa a tela e ela não apaga. **Ver paradas** mostra a lista. Na chegada, a casa atual aparece primeiro, com os pets para confirmar.
6. **Google Maps externo** abre trechos consecutivos da mesma ordem, com até três intermediários por link para compatibilidade com navegador móvel. Use os controles de trecho para continuar ou navegue só até a próxima parada. Abrir ou voltar do Google Maps deixa os atendimentos como estavam.
7. **Usar lista** permite seguir a ordem e confirmar os atendimentos sem orientação. Se geocodificação ou Routes estiverem indisponíveis, o **Operacional** continua acessível para confirmações manuais.
8. Pular e reincluir exige confirmação do servidor. Quando a base ou o endereço de uma pendência muda, o plano sinaliza a mudança e interrompe a orientação. Confira o endereço e planeje outra rota ou resolva a pendência pela lista. A reinclusão volta à posição aprovada, inclusive quando exige retorno. **Reotimizar paradas restantes** é uma ação explícita que usa a posição atual e exclui as paradas resolvidas da nova otimização.
9. Chegada e atendimento têm registros separados. No Google Maps externo e na lista, use **Cheguei em…** para registrar a chegada. Na chegada, confirme os pets atendidos ou use **Continuar com pendências nesta parada**. Uma confirmação parcial mantém a parada pendente. Na base, a orientação se encerra e o fechamento operacional segue manual.

## Configuração e custos

- Configure Geocoding e Routes no projeto do backend. Habilite Static Maps se usar a prévia externa. Restrinja a chave às APIs necessárias e ao IP de saída quando disponível. `GOOGLE_MAPS_BASE_ADDRESS` preenche uma sugestão. A base confirmada no cadastro determina município, UF, municípios vizinhos e raio.
- `MAPS_NATIVE_NAVIGATION_ENABLED=1` habilita a opção nativa. Configure chaves de desenvolvimento restritas ao pacote Android e ao SHA-1 da assinatura, ou ao bundle ID iOS. Habilite faturamento e o Navigation SDK da plataforma. Use uma nova build nativa para incorporar módulos, configurações e imagens.
- Os tetos REST mensais padrão são 8.000 geocodificações, 4.000 chamadas de Routes e 8.000 mapas estáticos. O banco reserva tentativas atomicamente no mês UTC. Uma tentativa enviada pode ser cobrada após cancelamento. O SDK cliente tem consumo próprio fora desse contador. Otimização pode usar SKU avançada. Acompanhe cotas e alertas no Cloud Console. Alertas orçamentários informam consumo.
- Cálculo e atualização de trajeto compartilham 10 solicitações por minuto por administrador, com até dois cálculos simultâneos por processo. O backend tem orçamento de 45 s e o cliente de 55 s. Confirme o timeout do proxy na homologação.
- A chave de servidor e o segredo de assinatura ficam no backend. Use `GOOGLE_NAV_ANDROID_KEY` e `GOOGLE_NAV_IOS_KEY` para chaves de cliente restritas. Trate o `expo config` bruto como sensível.

## Dados de localização

- Localização é solicitada em primeiro plano para partida, orientação ou reotimização. O backend recebe pontos de partida para calcular os trechos solicitados. Histórico de localização contínua fica fora do fluxo.
- `planoToken` autentica a prévia interna por até 15 minutos. O `routeToken` pertence ao Google e serve para orientar o trajeto. O app aceita a prévia de orientação por até dois minutos quando a posição está a menos de aproximadamente 100 m em cada eixo. O SDK pode adaptar caminhos a trânsito, bloqueios e desvios.
- O plano durável contém a ordem, atendimentos, endereços digitados, Place IDs, coordenadas fornecidas diretamente e progresso. Geometria, imagens e tokens do provedor ficam em memória para o uso imediato. A prévia confirmada expira em dois minutos e a sessão de orientação substitui os trechos conforme necessário. Ao recuperar a rota, o app consulta o plano canônico e pode gerar nova estimativa a partir dos destinos restantes.
- A prévia integrada desenha geometria em mapa Google. As posições dos marcadores podem vir dos pontos da prévia ou do fim dos trechos. Se a posição estiver ausente, os tipos e números continuam disponíveis na lista. Revise termos de uso, política de privacidade e atribuição na homologação.

## Homologação nativa

Compile Android com e sem chave de homologação e faça o percurso de 12 casas fictícias e retorno. Teste partida deslocada da prévia, pulo antes e durante orientação para a casa, reinclusão, reotimização, chegada duplicada, retirada parcial, minimização, logout e encerramento em outro aparelho. Valide até a base e verifique que o fechamento ainda exige ação manual. Capture marcadores por tipo e compare a orientação integrada com a ordem e o modo externo. Repita a verificação em build iOS quando possível.

[Documentação de tokens](https://developers.google.com/maps/documentation/routes/route_token) · [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) · [Políticas de Routes](https://developers.google.com/maps/documentation/routes/policies) · [Cobrança do SDK](https://developers.google.com/maps/documentation/navigation/android-sdk/pricing)
