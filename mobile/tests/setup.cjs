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

// Fontes carregadas e tocador nativo simulado. Cada teste decide se o vídeo existe no aparelho.
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: () => [true, null] }));
jest.mock('expo-video', () => ({
  useVideoPlayer: jest.fn((arquivo, preparar) => {
    const player = { play: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) };
    preparar(player);
    return player;
  }),
  VideoView: jest.fn(props => require('react').createElement('VideoView', props))
}));
