import { constants as zlibConstants, createBrotliCompress, createGzip } from 'node:zlib';

const MINIMUM_COMPRESSIBLE_BYTES = 1024;
const COMPRESSIBLE_CONTENT_TYPE_PATTERN =
	/^(?:text\/|application\/(?:json|javascript|xml|xhtml\+xml)|image\/svg\+xml)/i;

/**
 * Picks the best mutually supported encoding from `Accept-Encoding` (`br`, then `gzip`).
 *
 * @param {string | string[] | undefined} acceptEncoding
 * @returns {'br' | 'gzip' | null}
 */
export function selectCompressionEncoding(acceptEncoding) {
	const header = Array.isArray(acceptEncoding) ? acceptEncoding.join(',') : (acceptEncoding ?? '');
	if (!header) return null;
	const tokens = header.toLowerCase().split(',');
	let allowsBrotli = false;
	let allowsGzip = false;
	for (const rawToken of tokens) {
		const [namePart, ...paramParts] = rawToken.trim().split(';');
		const name = namePart.trim();
		if (name !== 'br' && name !== 'gzip') continue;
		const qualityParam = paramParts.find((part) => part.trim().startsWith('q='));
		const quality = qualityParam ? Number(qualityParam.trim().slice(2)) : 1;
		if (Number.isNaN(quality) || quality <= 0) continue;
		if (name === 'br') allowsBrotli = true;
		if (name === 'gzip') allowsGzip = true;
	}
	if (allowsBrotli) return 'br';
	if (allowsGzip) return 'gzip';
	return null;
}

/**
 * Whether a response with `contentType` and `statusCode` should be compressed dynamically.
 *
 * @param {number} statusCode
 * @param {string | number | string[] | undefined} contentType
 * @param {string | number | string[] | undefined} contentEncoding
 * @returns {boolean}
 */
function isCompressibleResponse(statusCode, contentType, contentEncoding) {
	if (contentEncoding) return false;
	if (statusCode < 200 || statusCode === 204 || statusCode === 205 || statusCode === 304) {
		return false;
	}
	const typeValue = Array.isArray(contentType) ? contentType[0] : String(contentType ?? '');
	return COMPRESSIBLE_CONTENT_TYPE_PATTERN.test(typeValue);
}

/**
 * Converts a Node `write`/`end` chunk into a Buffer without corrupting Uint8Arrays.
 *
 * @param {unknown} chunk
 * @param {BufferEncoding | undefined} encoding
 * @returns {Buffer}
 */
function toBuffer(chunk, encoding) {
	if (Buffer.isBuffer(chunk)) return chunk;
	if (chunk instanceof Uint8Array) {
		return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
	}
	return Buffer.from(String(chunk), encoding ?? 'utf8');
}

/**
 * Appends `Accept-Encoding` to `Vary` without duplicating it.
 *
 * @param {import('node:http').ServerResponse} response
 */
function appendVaryAcceptEncoding(response) {
	const existing = response.getHeader('vary');
	if (!existing) {
		response.setHeader('vary', 'Accept-Encoding');
		return;
	}
	const current = Array.isArray(existing) ? existing.join(', ') : String(existing);
	if (
		current
			.split(',')
			.map((value) => value.trim().toLowerCase())
			.includes('accept-encoding')
	) {
		return;
	}
	response.setHeader('vary', `${current}, Accept-Encoding`);
}

/**
 * Wraps `ServerResponse` to compress dynamic text/HTML/JSON responses on the fly with Brotli or
 * Gzip when the client supports it and the payload is at least 1 KB. Precompressed static assets
 * served by `@sveltejs/adapter-node` already carry `Content-Encoding` and pass through untouched.
 *
 * @param {import('node:http').IncomingMessage} request
 * @param {import('node:http').ServerResponse} response
 * @param {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => void} next
 */
export function withResponseCompression(request, response, next) {
	if (request.method === 'HEAD') {
		next(request, response);
		return;
	}
	const encoding = selectCompressionEncoding(request.headers['accept-encoding']);
	if (!encoding) {
		next(request, response);
		return;
	}

	const rawWriteHead = response.writeHead.bind(response);
	const rawWrite = response.write.bind(response);
	const rawEnd = response.end.bind(response);

	/** @type {import('node:zlib').BrotliCompress | import('node:zlib').Gzip | null} */
	let compressor = null;
	let compressorPaused = false;
	let decided = false;
	/** @type {Array<{ chunk: Buffer; encoding?: BufferEncoding }>} */
	let bufferedChunks = [];
	let bufferedBytes = 0;

	/**
	 * @param {boolean} isEnding
	 * @returns {boolean}
	 */
	const finalizeDecision = (isEnding) => {
		if (decided) return true;
		const statusCode = response.statusCode;
		const contentType = response.getHeader('content-type');
		const contentEncoding = response.getHeader('content-encoding');
		const declaredLength = Number(response.getHeader('content-length'));
		const compressible = isCompressibleResponse(statusCode, contentType, contentEncoding);

		if (compressible) {
			appendVaryAcceptEncoding(response);
		}

		const knownTooSmall =
			(Number.isFinite(declaredLength) &&
				declaredLength >= 0 &&
				declaredLength < MINIMUM_COMPRESSIBLE_BYTES) ||
			(isEnding && bufferedBytes < MINIMUM_COMPRESSIBLE_BYTES);

		if (!compressible || knownTooSmall) {
			decided = true;
			response.writeHead = rawWriteHead;
			if (!response.headersSent) rawWriteHead(statusCode, response.statusMessage);
			let canContinue = true;
			for (const item of bufferedChunks) {
				canContinue = rawWrite(item.chunk);
			}
			bufferedChunks = [];
			return canContinue;
		}

		if (!isEnding && bufferedBytes < MINIMUM_COMPRESSIBLE_BYTES) {
			return true;
		}

		decided = true;
		response.writeHead = rawWriteHead;
		response.removeHeader('content-length');
		response.setHeader('content-encoding', encoding);
		if (!response.headersSent) rawWriteHead(statusCode, response.statusMessage);
		compressor =
			encoding === 'br'
				? createBrotliCompress({
						params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 }
					})
				: createGzip({ level: 4 });
		let emittingCompressorDrain = false;
		compressor.on('data', (compressedChunk) => {
			if (!rawWrite(compressedChunk)) {
				compressorPaused = true;
				compressor?.pause();
			}
		});
		// Forward compressor backpressure release without confusing it with native HTTP socket drain.
		compressor.on('drain', () => {
			emittingCompressorDrain = true;
			try {
				response.emit('drain');
			} finally {
				emittingCompressorDrain = false;
			}
		});
		response.on('drain', () => {
			if (!emittingCompressorDrain && compressorPaused) {
				compressorPaused = false;
				compressor?.resume();
			}
		});
		response.on('close', () => {
			if (!response.writableEnded) compressor?.destroy();
		});
		compressor.on('end', () => rawEnd());
		compressor.on('error', () => response.destroy());

		let canContinue = true;
		for (const item of bufferedChunks) {
			canContinue = compressor.write(item.chunk);
		}
		bufferedChunks = [];
		return canContinue;
	};

	response.writeHead = /** @type {typeof response.writeHead} */ (
		function writeHead(statusCode, statusMessage, headers) {
			if (typeof statusMessage === 'object' && statusMessage !== null) {
				headers = statusMessage;
				statusMessage = undefined;
			}
			response.statusCode = statusCode;
			if (typeof statusMessage === 'string') {
				response.statusMessage = statusMessage;
			}
			if (headers) {
				if (Array.isArray(headers)) {
					for (let index = 0; index < headers.length; index += 2) {
						response.setHeader(String(headers[index]), String(headers[index + 1]));
					}
				} else {
					for (const [key, value] of Object.entries(headers)) {
						if (value !== undefined) response.setHeader(key, value);
					}
				}
			}
			const contentType = response.getHeader('content-type');
			const contentEncoding = response.getHeader('content-encoding');
			if (!isCompressibleResponse(statusCode, contentType, contentEncoding)) {
				decided = true;
				response.writeHead = rawWriteHead;
				const result = rawWriteHead(statusCode, statusMessage ?? response.statusMessage);
				for (const item of bufferedChunks) {
					rawWrite(item.chunk);
				}
				bufferedChunks = [];
				return result;
			}
			return response;
		}
	);

	response.write = /** @type {typeof response.write} */ (
		function write(chunk, chunkEncoding, callback) {
			/** @type {BufferEncoding | undefined} */
			let encodingArg;
			/** @type {((error?: Error | null) => void) | undefined} */
			let callbackArg;
			if (typeof chunkEncoding === 'function') {
				callbackArg = chunkEncoding;
			} else {
				encodingArg = chunkEncoding;
				callbackArg = callback;
			}
			const buffer = toBuffer(chunk, encodingArg);
			if (!decided) {
				bufferedChunks.push({ chunk: buffer });
				bufferedBytes += buffer.byteLength;
				const canContinue = finalizeDecision(false);
				callbackArg?.(null);
				return canContinue;
			}
			if (compressor) {
				return compressor.write(buffer, callbackArg);
			}
			return rawWrite(buffer, callbackArg);
		}
	);

	response.end = /** @type {typeof response.end} */ (
		function end(chunk, chunkEncoding, callback) {
			/** @type {unknown} */
			let chunkArg = chunk;
			/** @type {BufferEncoding | undefined} */
			let encodingArg;
			/** @type {(() => void) | undefined} */
			let callbackArg;
			if (typeof chunk === 'function') {
				callbackArg = chunk;
				chunkArg = undefined;
			} else if (typeof chunkEncoding === 'function') {
				callbackArg = chunkEncoding;
			} else {
				encodingArg = chunkEncoding;
				callbackArg = callback;
			}
			if (chunkArg !== undefined) {
				const buffer = toBuffer(chunkArg, encodingArg);
				if (!decided) {
					bufferedChunks.push({ chunk: buffer });
					bufferedBytes += buffer.byteLength;
				} else if (compressor) {
					compressor.write(buffer);
				} else {
					rawWrite(buffer);
				}
			}
			finalizeDecision(true);
			if (compressor) {
				if (callbackArg) response.once('finish', callbackArg);
				compressor.end();
				return response;
			}
			return rawEnd(callbackArg);
		}
	);

	next(request, response);
}
