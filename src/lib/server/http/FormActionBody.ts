import { error } from '@sveltejs/kit';
import { BoundedRequestBody, RequestBodyTimeoutError } from './BoundedRequestBody.ts';

/** Far above any form in the app, while the image route's body limit applies to every route. */
const FORM_BODY_MAX_BYTES = 512 * 1024;

/** Reads a form action's fields, refusing a body over the form limit. */
export class FormActionBody {
	static async read(request: Request): Promise<FormData> {
		const body = await BoundedRequestBody.read(request, FORM_BODY_MAX_BYTES).catch((cause) => {
			if (cause instanceof RequestBodyTimeoutError) error(408, 'The form took too long to arrive.');
			throw cause;
		});
		if (!body) error(413, 'The form is too large.');
		const contentType = request.headers.get('content-type') ?? '';
		return new Response(new Uint8Array(body), {
			headers: { 'content-type': contentType }
		}).formData();
	}
}
