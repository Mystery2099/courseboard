import { json } from '@sveltejs/kit';
import { healthEndpoints } from '#lib/contracts/HealthContract.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';

export const { GET } = ApiRoute.serve(healthEndpoints.getHealth, 'public', async () => {
	const databaseReachable = await mongoClientProvider.isReachable();
	if (databaseReachable) return { status: 'ok' as const, databaseReachable };
	return json({ status: 'degraded', databaseReachable }, { status: 503 });
});
