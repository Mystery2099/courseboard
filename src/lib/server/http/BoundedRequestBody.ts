/** Thrown when a request body doesn't finish arriving in time. */
export class RequestBodyTimeoutError extends Error {}

/**
 * Reads a request body into memory, stopping once it passes `maxBytes` or its time runs out. It
 * stops by releasing the body rather than cancelling it: cancelling closes the connection before
 * the error response can be sent, while the Node adapter discards an unread body after responding.
 */
export class BoundedRequestBody {
	private static readonly DEFAULT_TIMEOUT_MILLISECONDS = 60_000;
	private static readonly INITIAL_CAPACITY_BYTES = 64 * 1024;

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
		// Releasing the body rejects the read waiting on it, which ends the loop below.
		const deadline = setTimeout(() => {
			hasTimedOut = true;
			reader.releaseLock();
		}, timeoutMilliseconds);
		try {
			// Chunks are copied into one buffer, so many tiny chunks cost no more than one large one. It
			// grows with what arrives, not with what the client claims it will send.
			let body = Buffer.allocUnsafe(Math.min(maxBytes, BoundedRequestBody.INITIAL_CAPACITY_BYTES));
			let receivedBytes = 0;
			for (;;) {
				const result = await reader.read().catch((cause: unknown) => {
					throw hasTimedOut ? new RequestBodyTimeoutError() : cause;
				});
				if (result.done) return body.subarray(0, receivedBytes);
				const chunk = result.value;
				const requiredBytes = receivedBytes + chunk.byteLength;
				if (requiredBytes > maxBytes) return null;
				if (requiredBytes > body.byteLength) {
					const grown = Buffer.allocUnsafe(
						Math.min(maxBytes, Math.max(requiredBytes, body.byteLength * 2))
					);
					body.copy(grown, 0, 0, receivedBytes);
					body = grown;
				}
				body.set(chunk, receivedBytes);
				receivedBytes = requiredBytes;
			}
		} finally {
			clearTimeout(deadline);
			if (!hasTimedOut) reader.releaseLock();
		}
	}
}
