import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'shared',
    include: ['test/**/*.test.ts'],
    // The bot and fuzz simulations play hundreds of games; CI machines are slower than a desktop.
    testTimeout: 60_000,
  },
});
