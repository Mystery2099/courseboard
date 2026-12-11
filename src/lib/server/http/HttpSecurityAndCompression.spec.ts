import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
	selectCompressionEncoding,
	withResponseCompression
} from '../../../../server/ResponseCompression.js';
import { isAllowedSocketOrigin } from '../../../../server/SocketServerAttacher.js';
import { ApiInputError, requireSameOriginWrite } from './ApiResponse.ts';
import { SecurityHeaderPolicy } from './SecurityHeaderPolicy.ts';

describe('same-origin write hardening', () => {
	it('rejects cross-site Sec-Fetch-Site even when Origin is absent', () => {
		const request = new Request('https://courseboard.example/api/posts/1', {
			method: 'DELETE',
			headers: { 'sec-fetch-site': 'cross-site' }
		});
		expect(() => requireSameOriginWrite(request)).toThrow(ApiInputError);
	});

	it('rejects cross-origin or malformed Referer when Origin is absent', () => {
		const crossOrigin = new Request('https://courseboard.example/api/posts/1', {
			method: 'DELETE',
			headers: { referer: 'https://evil.example/page' }
		});
		const malformed = new Request('https://courseboard.example/api/posts/1', {
			method: 'DELETE',
			headers: { referer: 'not a url' }
		});
		expect(() => requireSameOriginWrite(crossOrigin)).toThrow(ApiInputError);
		expect(() => requireSameOriginWrite(malformed)).toThrow(ApiInputError);
	});

	it('allows same-origin writes with Sec-Fetch-Site and matching Origin or Referer', () => {
		const withOrigin = new Request('https://courseboard.example/api/posts/1', {
			method: 'DELETE',
			headers: { origin: 'https://courseboard.example', 'sec-fetch-site': 'same-origin' }
		});
		const withReferer = new Request('https://courseboard.example/api/posts/1', {
			method: 'DELETE',
			headers: { referer: 'https://courseboard.example/courses/1', 'sec-fetch-site': 'same-origin' }
		});
		expect(() => requireSameOriginWrite(withOrigin)).not.toThrow();
		expect(() => requireSameOriginWrite(withReferer)).not.toThrow();
	});
});

describe('security headers', () => {
	it('sets defense-in-depth headers including COOP, cross-domain policies, and expanded permissions', () => {
		const headers = new Headers();
		SecurityHeaderPolicy.apply(headers, true);
		expect(headers.get('cross-origin-opener-policy')).toBe('same-origin-allow-popups');
		expect(headers.get('x-permitted-cross-domain-policies')).toBe('none');
		expect(headers.get('permissions-policy')).toContain('payment=()');
		expect(headers.get('strict-transport-security')).toBe('max-age=31536000');
	});
});

describe('socket origin validation', () => {
	it('allows same-origin upgrades and rejects cross-origin ones', () => {
		const previousProtoHeader = process.env.PROTOCOL_HEADER;
		const previousOrigin = process.env.ORIGIN;
		delete process.env.ORIGIN;
		process.env.PROTOCOL_HEADER = 'x-forwarded-proto';
		try {
			const makeRequest = (headers: Record<string, string>) =>
				({ headers, socket: {} }) as unknown as import('node:http').IncomingMessage;

			expect(
				isAllowedSocketOrigin(
					makeRequest({
						host: 'courseboard.example',
						'x-forwarded-proto': 'https',
						origin: 'https://courseboard.example'
					})
				)
			).toBe(true);
			expect(
				isAllowedSocketOrigin(
					makeRequest({
						host: 'courseboard.example',
						'x-forwarded-proto': 'https',
						origin: 'https://evil.example'
					})
				)
			).toBe(false);
			expect(isAllowedSocketOrigin(makeRequest({ host: 'courseboard.example' }))).toBe(true);
		} finally {
			if (previousProtoHeader === undefined) delete process.env.PROTOCOL_HEADER;
			else process.env.PROTOCOL_HEADER = previousProtoHeader;
			if (previousOrigin === undefined) delete process.env.ORIGIN;
			else process.env.ORIGIN = previousOrigin;
		}
	});
});

describe('dynamic HTTP response compression', () => {
	it('prefers brotli over gzip while respecting q=0 exclusions', () => {
		expect(selectCompressionEncoding('gzip, deflate, br')).toBe('br');
		expect(selectCompressionEncoding('br;q=0, gzip;q=0.8')).toBe('gzip');
		expect(selectCompressionEncoding('br;q=0, gzip;q=0')).toBeNull();
	});

	it('compresses compressible responses >= 1 KB, propagates drain on multi-chunk streams, and leaves small or binary responses raw', async () => {
		const largeJson = JSON.stringify({ items: Array.from({ length: 120 }, (_, i) => `item-${i}`) });
		const binaryPayload = Buffer.alloc(2048, 0xab);
		const streamChunks = Array.from(
			{ length: 6 },
			(_, i) => `${i}: ${'chunked-sveltekit-html-payload-'.repeat(800)}\n`
		);
		const expectedStreamBody = streamChunks.join('');
		const server = createServer((req, res) => {
			withResponseCompression(req, res, (request, response) => {
				if (request.url === '/large') {
					response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
					response.end(largeJson);
					return;
				}
				if (request.url === '/stream') {
					response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
					let index = 0;
					const writeNext = () => {
						while (index < streamChunks.length) {
							const canContinue = response.write(streamChunks[index++]);
							if (!canContinue) {
								response.once('drain', writeNext);
								return;
							}
						}
						response.end();
					};
					writeNext();
					return;
				}
				if (request.url === '/small') {
					response.writeHead(200, { 'content-type': 'application/json' });
					response.end('{"ok":true}');
					return;
				}
				response.writeHead(200, { 'content-type': 'image/webp' });
				response.end(binaryPayload);
			});
		});

		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;
		try {
			const rawGet = (path: string, acceptEncoding: string) =>
				new Promise<{ headers: import('node:http').IncomingHttpHeaders; body: Buffer }>(
					(resolve, reject) => {
						import('node:http').then(({ get }) => {
							get(
								{ host: '127.0.0.1', port, path, headers: { 'accept-encoding': acceptEncoding } },
								(res) => {
									const chunks: Buffer[] = [];
									res.on('data', (chunk: Buffer) => chunks.push(chunk));
									res.on('end', () =>
										resolve({ headers: res.headers, body: Buffer.concat(chunks) })
									);
									res.on('error', reject);
								}
							).on('error', reject);
						}, reject);
					}
				);

			const brRaw = await rawGet('/large', 'gzip, br');
			expect(brRaw.headers['content-encoding']).toBe('br');
			expect(brRaw.headers.vary).toContain('Accept-Encoding');
			expect(brRaw.body.byteLength).toBeLessThan(Buffer.byteLength(largeJson) / 2);
			expect(brotliDecompressSync(brRaw.body).toString('utf8')).toBe(largeJson);

			const gzRaw = await rawGet('/large', 'gzip');
			expect(gzRaw.headers['content-encoding']).toBe('gzip');
			expect(gunzipSync(gzRaw.body).toString('utf8')).toBe(largeJson);

			const brStream = await rawGet('/stream', 'br, gzip');
			expect(brStream.headers['content-encoding']).toBe('br');
			expect(brotliDecompressSync(brStream.body).toString('utf8')).toBe(expectedStreamBody);

			const gzStream = await rawGet('/stream', 'gzip');
			expect(gzStream.headers['content-encoding']).toBe('gzip');
			expect(gunzipSync(gzStream.body).toString('utf8')).toBe(expectedStreamBody);

			const smallRaw = await rawGet('/small', 'br, gzip');
			expect(smallRaw.headers['content-encoding']).toBeUndefined();
			expect(smallRaw.body.toString('utf8')).toBe('{"ok":true}');

			const webpRaw = await rawGet('/image', 'br, gzip');
			expect(webpRaw.headers['content-encoding']).toBeUndefined();
			expect(webpRaw.body).toEqual(binaryPayload);
		} finally {
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	});
});
