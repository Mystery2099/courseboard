import type { ApiErrorResponse } from '#lib/contracts/ApiContract.ts';
import {
	FILE_REQUEST_BODY,
	type AnyApiEndpoint,
	type ApiCallArguments,
	type ApiResponseOf
} from '#lib/contracts/ApiEndpoint.ts';

export class ApiRequestError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		/** The word to remove, with a `blocked-term` refusal. */
		readonly blockedTerm?: string
	) {
		super(message);
	}
}

/** The arguments may be left out when the endpoint needs none. */
type ApiCallArgumentList<Endpoint extends AnyApiEndpoint> =
	Partial<ApiCallArguments<Endpoint>> extends ApiCallArguments<Endpoint>
		? [call?: ApiCallArguments<Endpoint>]
		: [call: ApiCallArguments<Endpoint>];

/** Same-origin calls to the HTTP API, turning error responses into `ApiRequestError`. */
export class ApiRequest {
	/** Resolves to undefined for an empty 204 response. */
	static async send<Endpoint extends AnyApiEndpoint>(
		endpoint: Endpoint,
		...[call]: ApiCallArgumentList<Endpoint>
	): Promise<ApiResponseOf<Endpoint>> {
		const { params, query, body } = (call ?? {}) as {
			params?: Parameters<Endpoint['pathFor']>[0];
			query?: Record<string, unknown>;
			body?: unknown;
		};
		const response = await fetch(endpoint.urlFor(params ?? {}, query), {
			method: endpoint.method,
			...ApiRequest.requestBody(endpoint, body)
		});
		if (!response.ok) throw await ApiRequest.toError(response);
		if (response.status === 204) return undefined as ApiResponseOf<Endpoint>;
		const responseBody = endpoint.responseFormat === 'file' ? response.blob() : response.json();
		return (await responseBody) as ApiResponseOf<Endpoint>;
	}

	private static requestBody(endpoint: AnyApiEndpoint, body: unknown): RequestInit {
		if (endpoint.bodyFormat === null) return {};
		if (endpoint.bodyFormat === FILE_REQUEST_BODY) {
			const file = body as Blob;
			return {
				headers: { 'content-type': file.type || 'application/octet-stream' },
				body: file
			};
		}
		return {
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body ?? {})
		};
	}

	private static async toError(response: Response): Promise<ApiRequestError> {
		try {
			const { error } = (await response.json()) as ApiErrorResponse;
			return new ApiRequestError(response.status, error.code, error.message, error.blockedTerm);
		} catch {
			return new ApiRequestError(
				response.status,
				'unavailable',
				'Something went wrong. Try again.'
			);
		}
	}
}
