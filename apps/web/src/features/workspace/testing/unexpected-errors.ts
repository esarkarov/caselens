import { ApiError } from '@/shared/api-client';

/** What reaches the page as an unhandled rejection. Vitest's own listener would end the run. */
export async function unhandledDuring(
  work: () => void | Promise<void>,
): Promise<readonly unknown[]> {
  const others = process.listeners('unhandledRejection');
  const seen: unknown[] = [];
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', (reason) => {
    seen.push(reason);
  });
  try {
    await work();
    await new Promise((resolve) => {
      setTimeout(resolve);
    });
  } finally {
    process.removeAllListeners('unhandledRejection');
    for (const listener of others) process.on('unhandledRejection', listener);
  }
  return seen;
}

/** Reading a `418` throws `broken`, as an error in our own code would. Undone by the result. */
export function breakReadingOf418(broken: Error): () => void {
  Object.defineProperty(ApiError, Symbol.hasInstance, {
    configurable: true,
    value: (error: unknown): boolean => {
      if (error instanceof Error && 'status' in error && error.status === 418) throw broken;
      return Function.prototype[Symbol.hasInstance].call(ApiError, error);
    },
  });
  return () => {
    Reflect.deleteProperty(ApiError, Symbol.hasInstance);
  };
}
