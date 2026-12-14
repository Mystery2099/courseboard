import { json } from '@sveltejs/kit';
import { healthEndpoints } from '#lib/contracts/HealthContract.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { fieldCipherProvider } from '#lib/server/security/FieldCipherProvider.ts';

export const { GET } = ApiRoute.serve(healthEndpoints.getHealth, 'public', async () => {
	const databaseReachable = await mongoClientProvider.isReachable();
	// A refused key never becomes ready, so the deploy's health check fails and Render keeps the previous release.
	const fieldEncryptionReady = fieldCipherProvider.isReady();
	if (databaseReachable && fieldEncryptionReady) {
		return { status: 'ok' as const, databaseReachable, fieldEncryptionReady };
	}
	return json({ status: 'degraded', databaseReachable, fieldEncryptionReady }, { status: 503 });
});
