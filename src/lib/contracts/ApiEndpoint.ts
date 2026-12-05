import type { EndpointRouteId, RouteParams } from '$app/types';
import { z } from 'zod';

export type ApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type ApiSuccessStatus = 200 | 201 | 204;

/** A raw file sent as the whole request body, typed by its own MIME type. */
export const FILE_REQUEST_BODY = 'file';

/** A JSON body schema, a raw file, or no body at all. */
export type ApiRequestBodyFormat = z.ZodType | typeof FILE_REQUEST_BODY | null;

/** The body of a write that only needs to say "do it"; clients send `{}`. */
export const emptyRequestBodySchema = z.object({});

/**
 * One call of the HTTP API: its method, route, query and body schemas, success status, and response
 * type. The server route serves it and the client calls it, so neither can drift from the other.
 * `Path` must be a SvelteKit route that has a `+server` file.
 */
export class ApiEndpoint<
	Path extends EndpointRouteId,
	Method extends ApiMethod,
	QuerySchema extends z.ZodType | null,
	BodyFormat extends ApiRequestBodyFormat,
	ResponseBody
> {
	/** Carries the response type for callers; it has no runtime value. */
	declare readonly responseBody: ResponseBody;

	private constructor(
		readonly method: Method,
		readonly path: Path,
		readonly querySchema: QuerySchema,
		readonly bodyFormat: BodyFormat,
		readonly successStatus: ApiSuccessStatus
	) {}

	static get<Path extends EndpointRouteId>(path: Path) {
		return new ApiEndpoint<Path, 'GET', null, null, void>('GET', path, null, null, 204);
	}

	static post<Path extends EndpointRouteId>(path: Path) {
		return new ApiEndpoint<Path, 'POST', null, null, void>('POST', path, null, null, 204);
	}

	static put<Path extends EndpointRouteId>(path: Path) {
		return new ApiEndpoint<Path, 'PUT', null, null, void>('PUT', path, null, null, 204);
	}

	static patch<Path extends EndpointRouteId>(path: Path) {
		return new ApiEndpoint<Path, 'PATCH', null, null, void>('PATCH', path, null, null, 204);
	}

	static delete<Path extends EndpointRouteId>(path: Path) {
		return new ApiEndpoint<Path, 'DELETE', null, null, void>('DELETE', path, null, null, 204);
	}

	/** Query parameters, parsed from the URL's search string as strings. */
	withQuery<Schema extends z.ZodType>(schema: Schema) {
		return new ApiEndpoint<Path, Method, Schema, BodyFormat, ResponseBody>(
			this.method,
			this.path,
			schema,
			this.bodyFormat,
			this.successStatus
		);
	}

	withJsonBody<Schema extends z.ZodType>(schema: Schema) {
		return new ApiEndpoint<Path, Method, QuerySchema, Schema, ResponseBody>(
			this.method,
			this.path,
			this.querySchema,
			schema,
			this.successStatus
		);
	}

	withFileBody() {
		return new ApiEndpoint<Path, Method, QuerySchema, typeof FILE_REQUEST_BODY, ResponseBody>(
			this.method,
			this.path,
			this.querySchema,
			FILE_REQUEST_BODY,
			this.successStatus
		);
	}

	/** Responds with `Body` and status 200. */
	returning<Body>() {
		return this.respondingWith<Body>(200);
	}

	/** Responds with the new resource and status 201. */
	creating<Body>() {
		return this.respondingWith<Body>(201);
	}

	/** Builds the request path, encoding each route parameter. */
	pathFor(params: RouteParams<Path>): string {
		const values = params as Record<string, string>;
		return this.path.replace(/\[(\w+)\]/g, (_, name: string) => encodeURIComponent(values[name]));
	}

	/** Builds the request path with a search string; null and undefined query values are left out. */
	urlFor(params: RouteParams<Path>, query?: Record<string, unknown>): string {
		const search = new URLSearchParams();
		for (const [name, value] of Object.entries(query ?? {})) {
			if (value !== undefined && value !== null) search.set(name, String(value));
		}
		const path = this.pathFor(params);
		return search.size === 0 ? path : `${path}?${search}`;
	}

	private respondingWith<Body>(status: ApiSuccessStatus) {
		return new ApiEndpoint<Path, Method, QuerySchema, BodyFormat, Body>(
			this.method,
			this.path,
			this.querySchema,
			this.bodyFormat,
			status
		);
	}
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- matches an endpoint of any shape
export type AnyApiEndpoint = ApiEndpoint<EndpointRouteId, ApiMethod, any, any, any>;

export type ApiPathOf<Endpoint> = Endpoint extends { path: infer Path extends EndpointRouteId }
	? Path
	: never;

export type ApiMethodOf<Endpoint> = Endpoint extends { method: infer Method } ? Method : never;

export type ApiParamsOf<Endpoint extends AnyApiEndpoint> = RouteParams<ApiPathOf<Endpoint>>;

export type ApiResponseOf<Endpoint> = Endpoint extends { responseBody: infer Body } ? Body : never;

/** The query a client supplies, before parsing. */
export type ApiQueryInputOf<Endpoint> = Endpoint extends { querySchema: infer Schema }
	? Schema extends z.ZodType
		? z.input<Schema>
		: never
	: never;

/** The query a server handler receives, after parsing. */
export type ApiQueryOf<Endpoint> = Endpoint extends { querySchema: infer Schema }
	? Schema extends z.ZodType
		? z.output<Schema>
		: never
	: never;

/** The body a client supplies, before parsing. */
export type ApiBodyInputOf<Endpoint> = Endpoint extends { bodyFormat: infer Format }
	? Format extends z.ZodType
		? z.input<Format>
		: Format extends typeof FILE_REQUEST_BODY
			? Blob
			: never
	: never;

/** The body a server handler receives: parsed JSON, or the request whose body is the file. */
export type ApiBodyOf<Endpoint> = Endpoint extends { bodyFormat: infer Format }
	? Format extends z.ZodType
		? z.output<Format>
		: Format extends typeof FILE_REQUEST_BODY
			? Request
			: never
	: never;

/** True when every field is optional, so `{}` is a valid value. */
type HasOnlyOptionalFields<Value> =
	Value extends Record<string, never> ? true : Partial<Value> extends Value ? true : false;

/** A part a caller may leave out when every field in it is optional. */
type ApiCallPart<Name extends string, Value> = [Value] extends [never]
	? { [Key in Name]?: never }
	: HasOnlyOptionalFields<Value> extends true
		? { [Key in Name]?: Value }
		: { [Key in Name]: Value };

/** What a client passes to call the endpoint: route parameters, query, and body, as it needs. */
export type ApiCallArguments<Endpoint extends AnyApiEndpoint> = ApiCallPart<
	'params',
	ApiParamsOf<Endpoint> extends Record<string, never> ? never : ApiParamsOf<Endpoint>
> &
	ApiCallPart<'query', ApiQueryInputOf<Endpoint>> &
	ApiCallPart<'body', ApiBodyInputOf<Endpoint>>;
