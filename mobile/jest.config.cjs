module.exports = {
  preset: 'jest-expo',
  testMatch: ['**/tests/**/*.test.{ts,tsx}'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.cjs'],
  collectCoverageFrom: ['App.tsx', 'src/**/*.{ts,tsx}', '!src/tipos.ts'],
  coverageReporters: ['text', 'json-summary', 'lcov']
};
