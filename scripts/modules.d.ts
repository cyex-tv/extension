// Build-time constants set by scripts/build.mjs.
declare const __TARGET__: 'chrome' | 'firefox';

// Vite's raw imports: the file's text (the menu's styles, put into its shadow root).
declare module '*?raw' {
  const text: string;
  export default text;
}
