/** Runs tasks one after another in this process, in the order they arrive. */
export class SerialTaskQueue {
	private tail: Promise<unknown> = Promise.resolve();

	run<Result>(task: () => Promise<Result>): Promise<Result> {
		const result = this.tail.then(task);
		// A failed task must not stop the ones queued after it.
		this.tail = result.catch(() => undefined);
		return result;
	}
}
