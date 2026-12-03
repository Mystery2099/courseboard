/** Reads a request body into memory, stopping once it passes `maxBytes`. */
export class BoundedRequestBody {
	/** Null when the body is larger than `maxBytes`. */
	static async read(request: Request, maxBytes: number): Promise<Buffer | null> {
		const declaredLength = Number(request.headers.get('content-length'));
		if (declaredLength > maxBytes) return null;
		if (!request.body) return Buffer.alloc(0);
		const chunks: Uint8Array[] = [];
		let receivedBytes = 0;
		for await (const chunk of request.body) {
			receivedBytes += chunk.byteLength;
			if (receivedBytes > maxBytes) return null;
			chunks.push(chunk);
		}
		return Buffer.concat(chunks);
	}
}
