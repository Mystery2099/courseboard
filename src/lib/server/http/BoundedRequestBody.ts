/** Thrown when a request body doesn't finish arriving in time. */
export class RequestBodyTimeoutError extends Error {}

/** Reads a request body into memory, stopping once it passes `maxBytes` or its time runs out. */
export class BoundedRequestBody {
	private static readonly DEFAULT_TIMEOUT_MILLISECONDS = 60_000;

	/** Null when the body is larger than `maxBytes`. */
	static async read(
		request: Request,
		maxBytes: number,
		timeoutMilliseconds = BoundedRequestBody.DEFAULT_TIMEOUT_MILLISECONDS
	): Promise<Buffer | null> {
		const declaredLength = Number(request.headers.get('content-length'));
		if (declaredLength > maxBytes) return null;
		if (!request.body) return Buffer.alloc(0);
		const reader = request.body.getReader();
		let hasTimedOut = false;
		const deadline = setTimeout(() => {
			hasTimedOut = true;
			void reader.cancel();
		}, timeoutMilliseconds);
		try {
			const chunks: Uint8Array[] = [];
			let receivedBytes = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (hasTimedOut) throw new RequestBodyTimeoutError();
				if (done) return Buffer.concat(chunks);
				receivedBytes += value.byteLength;
				if (receivedBytes > maxBytes) {
					void reader.cancel();
					return null;
				}
				chunks.push(value);
			}
		} finally {
			clearTimeout(deadline);
		}
	}
}
