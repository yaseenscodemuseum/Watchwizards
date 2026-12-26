import { errorResponse, UserError } from '@/lib/server/http.ts';
import { rateLimit } from '@/lib/server/rate-limit.ts';
import { recommend } from '@/lib/server/recommend.ts';
import { parseRequest } from '@/lib/validate.ts';

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    await rateLimit(request, 'recommend', 12, 60);
    const body = await request.json().catch(() => { throw new UserError('That request could not be read.'); });
    return Response.json(await recommend(parseRequest(body)));
  } catch (error) {
    return errorResponse(error);
  }
}
