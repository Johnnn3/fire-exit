// A promise that never settles (for example a browser-wallet call when no wallet extension is installed) must
// not freeze the page. withTimeout gives up after `ms` milliseconds with a TimeoutError carrying a plain message.
// It does not cancel the original call: if that settles later, its result is ignored.

export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

export function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(message)), ms);
  });
  return Promise.race([work, giveUp]).finally(() => clearTimeout(timer));
}
