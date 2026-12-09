declare module "node:test" { const test: (name: string, fn: () => void) => void; export default test; }
declare module "node:assert/strict" { const a: any; export default a; }
declare const console: { log: (...a: any[]) => void };
