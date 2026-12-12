// Tests run in Node, so they can read fixture files. The app tsconfig leaves out
// Node types on purpose; this declares only what the tests use.
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array
}
