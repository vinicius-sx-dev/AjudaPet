module.exports = {
  preset: 'jest-expo',
  testMatch: ['**/tests/**/*.test.jsx'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.cjs'],
  collectCoverageFrom: ['App.js', 'src/**/*.{js,cjs}'],
  coverageReporters: ['text', 'json-summary', 'lcov']
};
