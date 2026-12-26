import { increment } from './store.ts';
import { UserError } from './http.ts';

/** Stops one visitor from burning the day's free AI quota for everybody. */
export async function rateLimit(request: Request, bucket: string, max: number, seconds: number) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  let count: number;
  try {
    count = await increment(`rl:${bucket}:${ip}`, seconds);
  } catch (error) {
    console.error('Rate limiter unavailable:', error);
    return;
  }
  if (count > max) throw new UserError('Even wizards need to rest. Please wait a minute and try again.', 429);
}
