import { describe, expect, it } from 'vitest';
import { ApiEndpoint, type AnyApiEndpoint } from '#lib/contracts/ApiEndpoint.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

const routeModules = import.meta.glob<Record<string, unknown>>('./**/+server.ts', { eager: true });
const contractModules = import.meta.glob<Record<string, unknown>>('/src/lib/contracts/*.ts', {
	eager: true
});

function routeIdOf(modulePath: string): string {
	return modulePath.replace(/^\./, '/api').replace(/\/\+server\.ts$/, '');
}

/** Endpoints exported directly or grouped in an exported object such as `postEndpoints`. */
function definedEndpoints(): AnyApiEndpoint[] {
	return Object.values(contractModules).flatMap((module) =>
		Object.values(module).flatMap((exported) => {
			if (exported instanceof ApiEndpoint) return [exported];
			if (!exported || typeof exported !== 'object') return [];
			return Object.values(exported).filter((value) => value instanceof ApiEndpoint);
		})
	);
}

describe('HTTP API routes', () => {
	it('serve each endpoint at its own path and method, and nothing else', () => {
		const served: AnyApiEndpoint[] = [];
		for (const [modulePath, module] of Object.entries(routeModules)) {
			for (const [method, handler] of Object.entries(module)) {
				const endpoint = ApiRoute.endpointServedBy(handler);
				expect(endpoint, `${method} ${modulePath} serves no endpoint`).toBeDefined();
				expect([endpoint?.method, endpoint?.path]).toEqual([method, routeIdOf(modulePath)]);
				served.push(endpoint!);
			}
		}

		expect(new Set(served)).toEqual(new Set(definedEndpoints()));
		expect(served).toHaveLength(new Set(served).size);
	});
});
