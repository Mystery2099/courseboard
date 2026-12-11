import { json } from '@sveltejs/kit';
import { ZodError } from 'zod';
import type { ApiErrorResponse } from '#lib/contracts/ApiContract.ts';
import type { RequestErrorCode } from '#lib/contracts/ErrorContract.ts';
import { AccessDeniedError, AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { RateLimitExceededError } from '#lib/server/limits/RateLimitExceededError.ts';
import { BlockedTermError } from '#lib/server/profanity/ProfanityFilter.ts';
import { BoundedRequestBody, RequestBodyTimeoutError } from './BoundedRequestBody.ts';

/** Far above any JSON write, while the image route's body limit applies to every route. */
const JSON_BODY_MAX_BYTES = 512 * 1024;

const ACCESS_DENIED_STATUSES: Partial<Record<AccessDeniedError['code'], number>> = {
	unauthenticated: 401,
	'onboarding-required': 409
};

export function apiError(
	status: number,
	code: RequestErrorCode,
	message: string,
	details: Pick<ApiErrorResponse['error'], 'blockedTerm'> = {}
): Response {
	const body: ApiErrorResponse = { error: { code, message, ...details } };
	return json(body, { status, headers: { 'cache-control': 'no-store' } });
}

/** Keeps expected service failures in the API contract without exposing unexpected errors. */
export async function apiResponse(operation: () => Promise<Response>): Promise<Response> {
	try {
		const response = await operation();
		// Force no-store on all API responses except immutable assets opting into private revalidation.
		if (response.headers.get('cache-control') !== 'private, no-cache') {
			response.headers.set('cache-control', 'no-store');
		}
		return response;
	} catch (cause) {
		if (cause instanceof ApiInputError) {
			return apiError(cause.status, 'invalid-input', cause.message);
		}
		if (cause instanceof AccessDeniedError) {
			return apiError(ACCESS_DENIED_STATUSES[cause.code] ?? 403, cause.code, cause.message);
		}
		if (cause instanceof RateLimitExceededError) {
			const response = apiError(429, cause.code, cause.message);
			response.headers.set('retry-after', String(cause.retryAfterSeconds));
			return response;
		}
		if (cause instanceof BlockedTermError) {
			return apiError(422, 'blocked-term', cause.message, { blockedTerm: cause.term });
		}
		if (cause instanceof RequestBodyTimeoutError) {
			return apiError(408, 'invalid-input', 'The request took too long to arrive.');
		}
		if (cause instanceof ZodError) {
			return apiError(400, 'invalid-input', 'Check the supplied request details.');
		}
		console.error('Unexpected API failure:', cause);
		return apiError(500, 'internal-error', 'The request could not be completed.');
	}
}

export function requireApiIdentity(locals: App.Locals): string {
	return AccessPolicy.requireIdentity(locals.auth().userId);
}

/** No cross-origin cookie API is enabled, so writes from another origin are rejected. */
export function requireSameOriginWrite(request: Request): void {
	const expectedOrigin = new URL(request.url).origin;
	const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase();
	if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
		throw new ApiInputError(403, 'Cross-origin writes are not allowed.');
	}
	const origin = request.headers.get('origin');
	if (origin) {
		if (origin !== expectedOrigin) {
			throw new ApiInputError(403, 'Cross-origin writes are not allowed.');
		}
		return;
	}
	const referer = request.headers.get('referer');
	if (referer) {
		let refererOrigin: string;
		try {
			refererOrigin = new URL(referer).origin;
		} catch {
			throw new ApiInputError(403, 'Cross-origin writes are not allowed.');
		}
		if (refererOrigin !== expectedOrigin) {
			throw new ApiInputError(403, 'Cross-origin writes are not allowed.');
		}
	}
}

/** JSON-only writes reject browser form submissions. */
export async function readApiJson(request: Request): Promise<unknown> {
	requireSameOriginWrite(request);
	if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
		throw new ApiInputError(415, 'Use application/json.');
	}
	const body = await BoundedRequestBody.read(request, JSON_BODY_MAX_BYTES);
	if (!body) throw new ApiInputError(413, 'The request body is too large.');
	try {
		// TextDecoder drops a byte-order mark, as request.json() does.
		return JSON.parse(new TextDecoder().decode(body));
	} catch {
		throw new ApiInputError(400, 'Supply a valid JSON body.');
	}
}

export class ApiInputError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
	}
}
