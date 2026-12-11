import type { ActionResult, SubmitFunction } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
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

	get canShowResult(): boolean {
		return !this.isPending && !this.failureMessage;
	}

	/** Counts submissions, so only the latest one that hasn't been abandoned applies its result. */
	private latestSubmissionNumber = 0;

	constructor(private readonly options: FormActionSubmissionOptions = {}) {}

	/** Ignores the result of a submission still waiting, such as when its editor is cancelled. */
	abandon(): void {
		this.latestSubmissionNumber += 1;
		this.isPending = false;
		this.failureMessage = null;
	}

	readonly submit: SubmitFunction = ({ formElement }) => {
		const submissionNumber = ++this.latestSubmissionNumber;
		const submittedFrom = FormActionSubmission.currentPageAddress();
		this.isPending = true;
		this.failureMessage = null;
		return async ({ result, update }) => {
			// Leaving the page abandons the submission, so a late result doesn't navigate back to it. A
			// form that applies its result in place, such as Follow beside every channel, still shows it.
			if (
				submissionNumber === this.latestSubmissionNumber &&
				this.options.updateOptions?.navigate !== false &&
				FormActionSubmission.currentPageAddress() !== submittedFrom
			) {
				this.abandon();
			}
			if (submissionNumber !== this.latestSubmissionNumber) {
				// A newer submission or a closed editor owns the message, but saved data still refreshes.
				if (result.type === 'success') await invalidateAll();
				return;
			}
			try {
				if (result.type === 'error') {
					// A refusal the server explained, such as a suspension, carries its code.
					this.failureMessage = describeRequestFailure(result.error, m.error_internal_error);
				} else {
					await update({ reset: false, ...this.options.updateOptions });
				}
			} finally {
				// A submit or abandon made while `update` ran owns the state from here.
				if (submissionNumber === this.latestSubmissionNumber) this.isPending = false;
			}
			if (submissionNumber !== this.latestSubmissionNumber) return;
			await this.options.afterResult?.(result, formElement);
		};
	};

	private static currentPageAddress(): string {
		return location.pathname + location.search;
	}
}
