/** Runs at most `max` jobs at once; the rest wait their turn. */
export function limiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>(resolve => waiting.push(resolve));
    else active++;
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next(); else active--;
    }
  };
}

export const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** An error that is safe to show to a visitor. */
export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof UserError) return Response.json({ error: error.message }, { status: error.status });
  console.error(error);
  return Response.json({ error: 'The spell fizzled. Please try again in a moment.' }, { status: 500 });
}
