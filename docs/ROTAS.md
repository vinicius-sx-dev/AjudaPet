# Rotas de retirada e devolução

## No aplicativo

1. Em **Operacional**, na data de hoje, abra **Rota de retirada** ou **Rota de entrega**.
2. Na retirada, o bloco em andamento fica selecionado quando tem pets aguardando retirada pelo petshop. Você também pode escolher outro bloco de hoje. As entregas incluem todos os pets já recebidos com devolução pelo petshop, inclusive de blocos anteriores.
3. Marque as casas que deseja incluir. Até 12 podem ser selecionadas por cálculo. Escolha a localização do aparelho, o petshop configurado ou uma partida digitada.
4. Toque em **Iniciar rota**. Se uma casa não tiver endereço localizado com precisão, o app abre o campo alternativo ao lado dela. Informe rua, número, cidade e UF, ou copie do Google Maps a latitude e longitude no formato `-24.51, -51.65`. A correção vale para essa rota. Você também pode desmarcar a casa e calcular com as demais.
5. Use os pinos numerados e a lista de paradas. Para orientação curva a curva, toque em **Navegar**. A ação abre o Google Maps para a próxima parada na ordem escolhida. **Minimizar mapa** mantém a miniatura no AjudaPet ao usar a agenda, cadastros ou o financeiro.
6. Confirme cada retirada ou devolução realizada. A devolução abre o formulário normal de valor final e pagamento. Você pode pular, reincluir ou finalizar a rota com pendências. Finalizar fecha o mapa. O estado dos pets continua disponível no Operacional.
7. Em **Transportes do dia**, acessível também pelo fechamento, confira os nomes dos tutores e pets com retiradas, entregas e pendências. Os registros efetivos vêm das confirmações, inclusive quando feitas fora da rota. As pendências são calculadas com os horários disponíveis e não recuperam visitas excluídas.

A rota usa a ordem otimizada pelo Google, considerando trânsito quando disponível. O fim é o endereço do petshop, quando configurado, ou a partida. O mapa no AjudaPet é uma visão de trajeto. A mini-janela funciona dentro do app. A rota em si fica apenas na sessão atual, enquanto retiradas e entregas confirmadas continuam no banco. A espécie é editável no cadastro do pet. Cadastros antigos recebem uma patinha até a edição.

## Configuração Google Cloud

1. Use um projeto com faturamento habilitado e ative **Routes API**, **Geocoding API** e **Maps Static API**. Crie uma chave restrita a esses serviços. Restrinja pelo IP de saída do backend se a hospedagem usar IP fixo.
2. Configure `GOOGLE_MAPS_API_KEY` no backend. Para assinar URLs de mapas estáticos, configure `GOOGLE_MAPS_STATIC_SECRET` com o segredo de assinatura do mesmo projeto. Não use variáveis `EXPO_PUBLIC_*` para essas credenciais. Configure `GOOGLE_MAPS_BASE_ADDRESS` com endereço completo do petshop se desejar usar a base como ponto de partida ou retorno.
3. Aplique a migração com `npx prisma migrate deploy` no ambiente de teste e gere o cliente Prisma. Use um novo build do Expo SDK 58 se o APK anterior não tiver o módulo nativo de localização.
4. Confirme no Google Cloud as cotas do projeto. Os tetos mensais padrão no backend são 4.000 cálculos de rotas, 8.000 geocodificações e 8.000 mapas estáticos. As variáveis `GOOGLE_MAPS_LIMITE_ROUTES`, `GOOGLE_MAPS_LIMITE_GEOCODING` e `GOOGLE_MAPS_LIMITE_STATIC` permitem reduzi-los. O contador usa mês UTC, reserva tentativas antes das chamadas e é compartilhado pelas instâncias que usam o mesmo banco. Uso de outras aplicações ou bancos no mesmo projeto não entra nesse contador. Configure também limites no Google Cloud para manter o consumo total dentro da franquia do projeto. Se a cota for atingida, o operacional permanece disponível.
5. Valide com uma chave de teste, dois endereços completos, um endereço incompleto e um aparelho Android. Confira os pinos, a miniatura, a permissão de localização, o retorno do Google Maps, a baixa de uma retirada e a permanência de uma pendência depois de finalizar a rota.

[Preços e franquias do Google Maps](https://developers.google.com/maps/billing-and-pricing/pricing?hl=pt-br)
