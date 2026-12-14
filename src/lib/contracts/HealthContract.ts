import { ApiEndpoint } from './ApiEndpoint.ts';

export interface HealthResponse {
	status: 'ok' | 'degraded';
	databaseReachable: boolean;
	/** False when the configured field encryption key isn't the database's key. */
	encryptionKeyAccepted: boolean;
}

export const healthEndpoints = {
	/** Public, for the host's health check; 503 while MongoDB is unreachable or refuses the key. */
	getHealth: ApiEndpoint.get('/api/health').returning<HealthResponse>()
};
