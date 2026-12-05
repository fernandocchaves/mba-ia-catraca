import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    // Todos os testes compartilham um único banco Postgres real (resetDb por teste):
    // arquivos não podem rodar em paralelo.
    fileParallelism: false,
    // Lista cada teste na saída dos gates (avaliadores conferem itens do contrato por nome).
    reporters: ['verbose'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
