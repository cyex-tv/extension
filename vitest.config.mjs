// Several tests load the whole content script themselves, which takes longer than vitest's own 5 s on a busy machine.
export default { test: { testTimeout: 20_000, exclude: ['node_modules/**', 'dist/**', '.claude/**'] } };
