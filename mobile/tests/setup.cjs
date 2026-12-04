jest.mock('expo-secure-store', () => {
  const dados = new Map();
  return {
    getItemAsync: jest.fn(async chave => dados.get(chave) ?? null),
    setItemAsync: jest.fn(async (chave, valor) => { dados.set(chave, valor); }),
    deleteItemAsync: jest.fn(async chave => { dados.delete(chave); }),
    limpar: () => dados.clear()
  };
});
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA256' },
  digestStringAsync: jest.fn(async (_, valor) => require('node:crypto').createHash('sha256').update(valor).digest('hex')),
  randomUUID: jest.fn(() => require('node:crypto').randomUUID())
}));
afterEach(() => {
  require('expo-secure-store').limpar();
  jest.clearAllMocks();
});

process.env.EXPO_PUBLIC_API_URL = 'http://fixture';
