import type { ActionResult, SubmitFunction } from '$app/forms';
import { describeErrorCode, describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
import { m } from '#lib/paraglide/messages.js';

/** The options of SvelteKit's `update`, which applies a result as a plain form would. */
interface UpdateOptions {
	reset?: boolean;
	navigate?: boolean;
}

interface FormActionSubmissionOptions {
	updateOptions?: UpdateOptions;
	afterResult?: (result: ActionResult, form: HTMLFormElement) => void | Promise<void>;
}

/**
 * A progressively enhanced form action, used as `use:enhance={submission.submit}`. Action results
 * apply as usual without clearing what was typed. A submit that never gets a result, such as one
 * sent offline, stays on the page with a message instead of opening the error page.
 */
export class FormActionSubmission {
	isPending = $state(false);
	failureMessage = $state<string | null>(null);

	constructor(private readonly options: FormActionSubmissionOptions = {}) {}

	readonly submit: SubmitFunction = ({ formElement }) => {
		this.isPending = true;
		this.failureMessage = null;
		return async ({ result, update }) => {
			try {
				if (result.type === 'error') {
					// A refusal the server explained, such as a suspension, carries its code.
					const { code } = result.error;
					this.failureMessage = code
						? describeErrorCode(code)
						: describeRequestFailure(result.error, m.error_internal_error);
				} else {
					await update({ reset: false, ...this.options.updateOptions });
				}
			} finally {
				this.isPending = false;
			}
			await this.options.afterResult?.(result, formElement);
		};
	};
}
