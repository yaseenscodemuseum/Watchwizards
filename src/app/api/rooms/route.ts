import { errorResponse } from '@/lib/server/http.ts';
import { rateLimit } from '@/lib/server/rate-limit.ts';
import { createRoom, joinRoom } from '@/lib/server/rooms.ts';

/** Create a room, or join one when a code is given. */
export async function POST(request: Request) {
  try {
    await rateLimit(request, 'room', 20, 60);
    const body = await request.json().catch(() => ({}));
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    return Response.json(code ? await joinRoom(code, body.name) : await createRoom(body.name));
  } catch (error) {
    return errorResponse(error);
  }
}
