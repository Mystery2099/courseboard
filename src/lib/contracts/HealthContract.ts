import { ApiEndpoint } from './ApiEndpoint.ts';

export interface HealthResponse {
	status: 'ok' | 'degraded';
	databaseReachable: boolean;
	/** False until the field encryption key is verified against the database and old plaintext is encrypted. */
	fieldEncryptionReady: boolean;
}

export const healthEndpoints = {
	/** Public, for the host's health check; 503 while MongoDB is unreachable or refuses the key, and until field encryption is ready. */
	getHealth: ApiEndpoint.get('/api/health').returning<HealthResponse>()
};
