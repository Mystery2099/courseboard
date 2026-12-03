import { describe, expect, it, vi } from 'vitest';
import { BoundedRequestBody, RequestBodyTimeoutError } from './BoundedRequestBody.ts';

function requestWithBody(chunks: Uint8Array[], onCancel: () => void, staysOpen = false): Request {
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(chunk);
			if (!staysOpen) controller.close();
		},
		cancel: onCancel
	});
	return new Request('http://localhost/upload', {
		method: 'POST',
		body,
		duplex: 'half'
	} as RequestInit);
}

// Cancelling the body would close the connection before the error response is sent.
describe('bounded request body', () => {
	it('stops at the size limit without cancelling the body', async () => {
		const onCancel = vi.fn();
		const request = requestWithBody([new Uint8Array(6), new Uint8Array(6)], onCancel, true);
		expect(await BoundedRequestBody.read(request, 10)).toBeNull();
		expect(onCancel).not.toHaveBeenCalled();
	});

	it('times out a body that stops arriving without cancelling it', async () => {
		const onCancel = vi.fn();
		const request = requestWithBody([new Uint8Array(2)], onCancel, true);
		await expect(BoundedRequestBody.read(request, 10, 20)).rejects.toBeInstanceOf(
			RequestBodyTimeoutError
		);
		expect(onCancel).not.toHaveBeenCalled();
	});

	it('returns a complete body', async () => {
		const request = requestWithBody([new Uint8Array([1, 2]), new Uint8Array([3])], vi.fn());
		expect([...((await BoundedRequestBody.read(request, 10)) ?? [])]).toEqual([1, 2, 3]);
	});
});
