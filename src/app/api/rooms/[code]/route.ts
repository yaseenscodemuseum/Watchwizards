import { errorResponse } from '@/lib/server/http.ts';
import { rateLimit } from '@/lib/server/rate-limit.ts';
import { actOnRoom, readRoom } from '@/lib/server/rooms.ts';

export const maxDuration = 60;

type Context = { params: Promise<{ code: string }> };
const token = (request: Request) => request.headers.get('x-room-token');

export async function GET(request: Request, { params }: Context) {
  try {
    return Response.json(await readRoom((await params).code.toUpperCase(), token(request)));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const body = await request.json().catch(() => ({}));
    if (body.action === 'start') await rateLimit(request, 'recommend', 12, 60);
    return Response.json(await actOnRoom((await params).code.toUpperCase(), token(request), body));
  } catch (error) {
    return errorResponse(error);
  }
}
