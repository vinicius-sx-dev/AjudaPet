const { getDefaultConfig } = require('expo/metro-config'); const path = require('path');
// Só para gravar a ajuda: troca por substitutos os módulos que não existem na web.
const c = getDefaultConfig(__dirname); const s = f => ({ type: 'sourceFile', filePath: path.join(__dirname, 'ferramentas/ajuda/web', f) });
c.resolver.resolveRequest = (ctx, m, p) => m === 'expo-secure-store' ? s('armazenamento.js') : m.startsWith('@googlemaps/') || m === 'expo-notifications' ? s('vazio.js') : ctx.resolveRequest(ctx, m, p);
module.exports = c;
