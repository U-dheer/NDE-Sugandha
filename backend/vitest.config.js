const path = require('path');
const { defineConfig } = require('vitest/config');

const mockDbPath = path.resolve(__dirname, 'src/__tests__/testMocks/db.js');

module.exports = defineConfig({
  resolve: {
    alias: [
      { find: /[/\\]config[/\\]db$/, replacement: mockDbPath },
      { find: /[/\\]config[/\\]db\.js$/, replacement: mockDbPath },
    ],
  },  test: {
    globals: true,
    environment: 'node',
    setupFiles: [path.resolve(__dirname, 'src/__tests__/setup.js')],
    include: ['src/__tests__/**/*.test.js'],
    testTimeout: 30_000,
  },
});
