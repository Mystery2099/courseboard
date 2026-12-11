import { expect, it, vi } from 'vitest';
import { FormActionSubmission } from '#lib/client/FormActionSubmission.svelte.ts';

it('hides the previous action result during a retry and after a network failure', async () => {
	const submission = new FormActionSubmission();
	const formElement = document.createElement('form');
	const request = {
		action: new URL(location.href),
		controller: new AbortController(),
		formData: new FormData(),
		formElement,
		submitter: null,
		cancel: vi.fn()
	};
	expect(submission.canShowResult).toBe(true);
	const finish = await submission.submit(request);
	expect(submission.canShowResult).toBe(false);
	if (!finish) throw new Error('Expected a form result handler');
	await finish({
		...request,
		result: { type: 'error', status: 500, error: { status: 500, message: 'Failed to fetch' } },
		update: vi.fn()
	});
	expect(submission.isPending).toBe(false);
	expect(submission.failureMessage).toBeTruthy();
	expect(submission.canShowResult).toBe(false);
});
