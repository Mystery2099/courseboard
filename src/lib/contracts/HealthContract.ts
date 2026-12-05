import { ApiEndpoint } from './ApiEndpoint.ts';

export interface HealthResponse {
	status: 'ok' | 'degraded';
	databaseReachable: boolean;
}

export const healthEndpoints = {
	/** Public, for the host's health check; 503 while MongoDB is unreachable. */
	getHealth: ApiEndpoint.get('/api/health').returning<HealthResponse>()
};
