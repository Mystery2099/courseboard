import { json, type RequestEvent, type RequestHandler } from '@sveltejs/kit';
import {
	FILE_REQUEST_BODY,
	type AnyApiEndpoint,
	type ApiBodyOf,
	type ApiMethodOf,
	type ApiParamsOf,
	type ApiPathOf,
	type ApiQueryOf,
	type ApiResponseOf
} from '#lib/contracts/ApiEndpoint.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import type { ApplicationUser, OnboardedUser } from '#lib/server/users/ApplicationUser.ts';
import {
	apiResponse,
	readApiJson,
	requireApiIdentity,
	requireSameOriginWrite
} from './ApiResponse.ts';

/**
 * Who may call an endpoint, checked before its body is read. `signed-in` leaves the rest to the
 * service, which receives the current user when there is one.
 */
export type ApiAccess = 'public' | 'signed-in' | 'admitted' | 'onboarded' | 'administrator';

type ApiActor<Access extends ApiAccess> = Access extends 'onboarded'
	? OnboardedUser
	: Access extends 'admitted' | 'administrator'
		? ApplicationUser
		: ApplicationUser | null;

export interface ApiCall<Endpoint extends AnyApiEndpoint, Access extends ApiAccess> {
	params: ApiParamsOf<Endpoint>;
	query: ApiQueryOf<Endpoint>;
	body: ApiBodyOf<Endpoint>;
	actor: ApiActor<Access>;
	/** The caller's Clerk user id; null only on public endpoints. */
	identity: Access extends 'public' ? null : string;
	request: Request;
}

/**
 * Returns the endpoint's response body, or a `Response` such as an `apiError` for a refusal. Only a
 * `returningFile` endpoint may answer success with its own `Response`.
 */
export type ApiCallHandler<Endpoint extends AnyApiEndpoint, Access extends ApiAccess> = (
	call: ApiCall<Endpoint, Access>
) => Promise<ApiResponseOf<Endpoint> | Response>;

type ApiRouteHandler<Endpoint extends AnyApiEndpoint> = RequestHandler<
	ApiParamsOf<Endpoint>,
	ApiPathOf<Endpoint>
>;

/** Serves `ApiEndpoint` definitions from SvelteKit `+server.ts` files. */
export class ApiRoute {
	private static readonly servedEndpoints = new WeakMap<object, AnyApiEndpoint>();

	/**
	 * Returns the request handler keyed by the endpoint's method, so a route exports it with
	 * `export const { POST } = ApiRoute.serve(...)` and can't export it under another method.
	 */
	static serve<Endpoint extends AnyApiEndpoint, Access extends ApiAccess>(
		endpoint: Endpoint,
		access: Access,
		handle: ApiCallHandler<Endpoint, Access>
	): Record<ApiMethodOf<Endpoint>, ApiRouteHandler<Endpoint>> {
		const handler: ApiRouteHandler<Endpoint> = (event) =>
			apiResponse(() => ApiRoute.handle(endpoint, access, handle, event));
		ApiRoute.servedEndpoints.set(handler, endpoint);
		return { [endpoint.method]: handler } as Record<
			ApiMethodOf<Endpoint>,
			ApiRouteHandler<Endpoint>
		>;
	}

	/** The endpoint a route's exported handler serves, or undefined if it serves none. */
	static endpointServedBy(handler: unknown): AnyApiEndpoint | undefined {
		return typeof handler === 'function' ? ApiRoute.servedEndpoints.get(handler) : undefined;
	}

	private static async handle<Endpoint extends AnyApiEndpoint, Access extends ApiAccess>(
		endpoint: Endpoint,
		access: Access,
		handle: ApiCallHandler<Endpoint, Access>,
		event: RequestEvent
	): Promise<Response> {
		const identity = access === 'public' ? null : requireApiIdentity(event.locals);
		const actor = ApiRoute.authorize(access, event.locals.currentUser);
		const body = await ApiRoute.readBody(endpoint, event.request);
		const query = endpoint.querySchema?.parse(Object.fromEntries(event.url.searchParams));
		const result = await handle({
			params: event.params,
			query,
			body,
			actor,
			identity,
			request: event.request
		} as ApiCall<Endpoint, Access>);
		ApiRoute.requireContractResult(endpoint, result);
		if (result instanceof Response) return result;
		if (endpoint.successStatus === 204) return new Response(null, { status: 204 });
		return json(result, { status: endpoint.successStatus });
	}

	/**
	 * A file endpoint answers success only with its own `Response` at the declared status; any other
	 * endpoint answers success only with a body, which is sent as JSON.
	 */
	private static requireContractResult(endpoint: AnyApiEndpoint, result: unknown): void {
		const isFileEndpoint = endpoint.responseFormat === 'file';
		const isResponse = result instanceof Response;
		const isSuccessResponse = isResponse && result.ok;
		const isContractResult = isFileEndpoint
			? isResponse && (!isSuccessResponse || result.status === endpoint.successStatus)
			: !isSuccessResponse;
		if (!isContractResult) {
			throw new Error(`${endpoint.method} ${endpoint.path} answered outside its contract`);
		}
	}

	private static authorize(
		access: ApiAccess,
		user: ApplicationUser | null
	): ApplicationUser | null {
		switch (access) {
			case 'public':
				return null;
			case 'signed-in':
				return user;
			case 'admitted':
				return AccessPolicy.requireAdmittedUser(user);
			case 'onboarded':
				return AccessPolicy.requireOnboardedUser(user);
			case 'administrator':
				return AccessPolicy.requireAdministrator(user);
		}
	}

	/** Writes refuse other origins; JSON bodies must be `application/json`, which forms can't send. */
	private static async readBody(endpoint: AnyApiEndpoint, request: Request): Promise<unknown> {
		if (endpoint.bodyFormat === FILE_REQUEST_BODY) {
			requireSameOriginWrite(request);
			return request;
		}
		if (endpoint.bodyFormat !== null) {
			return endpoint.bodyFormat.parse(await readApiJson(request));
		}
		if (endpoint.method !== 'GET') requireSameOriginWrite(request);
		return undefined;
	}
}
