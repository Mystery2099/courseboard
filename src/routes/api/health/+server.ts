import { json } from '@sveltejs/kit';
import { healthEndpoints } from '#lib/contracts/HealthContract.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { fieldCipherProvider } from '#lib/server/security/FieldCipherProvider.ts';

export const { GET } = ApiRoute.serve(healthEndpoints.getHealth, 'public', async () => {
	const databaseReachable = await mongoClientProvider.isReachable();
	// A refused key fails the deploy's health check, so Render keeps the previous release.
	const encryptionKeyAccepted = !fieldCipherProvider.isKeyRefused();
	if (databaseReachable && encryptionKeyAccepted) {
		return { status: 'ok' as const, databaseReachable, encryptionKeyAccepted };
	}
	return json({ status: 'degraded', databaseReachable, encryptionKeyAccepted }, { status: 503 });
});
