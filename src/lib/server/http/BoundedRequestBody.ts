/** Thrown when a request body doesn't finish arriving in time. */
export class RequestBodyTimeoutError extends Error {}

/**
 * Reads a request body into memory, stopping once it passes `maxBytes` or its time runs out. It
 * stops by releasing the body rather than cancelling it: cancelling closes the connection before
 * the error response can be sent, while the Node adapter discards an unread body after responding.
 */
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
		let deadline: ReturnType<typeof setTimeout> | undefined;
		const timedOut = new Promise<'timed-out'>((resolve) => {
			deadline = setTimeout(() => resolve('timed-out'), timeoutMilliseconds);
		});
		try {
			const chunks: Uint8Array[] = [];
			let receivedBytes = 0;
			for (;;) {
				const result = await Promise.race([reader.read(), timedOut]);
				if (result === 'timed-out') throw new RequestBodyTimeoutError();
				if (result.done) return Buffer.concat(chunks);
				receivedBytes += result.value.byteLength;
				if (receivedBytes > maxBytes) return null;
				chunks.push(result.value);
			}
		} finally {
			clearTimeout(deadline);
			// Rejects a read still waiting, which nothing awaits any more.
			reader.releaseLock();
		}
	}
}
