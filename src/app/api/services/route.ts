import { REGIONS } from '@/lib/catalog.ts';
import { errorResponse, UserError } from '@/lib/server/http.ts';
import { listServices } from '@/lib/server/tmdb.ts';

export async function GET(request: Request) {
  try {
    const region = new URL(request.url).searchParams.get('region') ?? '';
    if (!Object.hasOwn(REGIONS, region)) throw new UserError('Unknown region.');
    return Response.json({ services: await listServices(region) }, {
      headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800' }
    });
  } catch (error) {
    return errorResponse(error);
  }
}
