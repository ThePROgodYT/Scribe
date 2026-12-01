// doors.ts, for an answer that has to be waited for (a signature check). A copy, so that the source hash of practice's compiler does not move.

declare const process: any;

const close = (o: object, names: string[]) => {
  for (const k of names) {
    try {
      Object.defineProperty(o, k, { value: undefined, writable: false, configurable: false });
    } catch {
      /* it has none */
    }
  }
};

/** One request on standard input, one answer on standard output, and then the process ends. */
export function serve(hash: string, answer: (req: any) => unknown): void {
  const { stdin, stdout } = process;
  const exit = process.exit.bind(process);
  close(globalThis, ['fetch', 'WebSocket', 'EventSource', 'Worker', 'WebAssembly', 'navigator', 'localStorage', 'sessionStorage', 'BroadcastChannel', 'MessageChannel']);
  close(process, ['getBuiltinModule', 'binding', '_linkedBinding', 'dlopen', 'env', 'kill', 'chdir', 'report', 'mainModule']);
  let text = '';
  stdin.setEncoding('utf8');
  stdin.on('data', (d: string) => {
    text += d;
  });
  stdin.on('end', async () => {
    let out: string;
    try {
      out = JSON.stringify({ engine: hash, result: await answer(JSON.parse(text)) });
    } catch {
      return exit(3); // what went wrong could quote the words, so it is not said
    }
    stdout.write(out, () => exit(0));
  });
}
