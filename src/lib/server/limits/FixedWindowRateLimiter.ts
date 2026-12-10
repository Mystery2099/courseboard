import { RateLimitExceededError, type RateLimitErrorCode } from './RateLimitExceededError.ts';

/**
 * Counts uses per key in fixed time windows, in this process's memory. Render runs one instance, so
 * one process sees every request. Counts reset on restart, which only loosens a limit briefly.
 */
export class FixedWindowRateLimiter {
	/** Expired windows are swept once this many keys are held, so memory stays bounded. */
	private static readonly SWEEP_THRESHOLD = 10_000;
	private readonly windows = new Map<string, { startedAt: number; count: number }>();
	/** Doubles after a sweep that leaves many live keys, so sweeps don't run on every new key. */
	private nextSweepSize = FixedWindowRateLimiter.SWEEP_THRESHOLD;

	constructor(
		private readonly maximumPerWindow: number,
		private readonly windowMilliseconds: number,
		private readonly now: () => number = Date.now
	) {}

	/** Counts one use of `key` and returns true, or returns false when its window is full. */
	tryAcquire(key: string): boolean {
		const now = this.now();
		const currentWindow = this.windows.get(key);
		if (!currentWindow || now - currentWindow.startedAt >= this.windowMilliseconds) {
			if (this.windows.size >= this.nextSweepSize) this.sweepExpired(now);
			this.windows.set(key, { startedAt: now, count: 1 });
			return true;
		}
		if (currentWindow.count >= this.maximumPerWindow) return false;
		currentWindow.count += 1;
		return true;
	}

	/** Counts one use of `key`, or throws when its window is full. */
	acquireOrThrow(key: string, code: RateLimitErrorCode): void {
		if (this.tryAcquire(key)) return;
		const currentWindow = this.windows.get(key);
		const remainingMilliseconds = currentWindow
			? currentWindow.startedAt + this.windowMilliseconds - this.now()
			: 0;
		throw new RateLimitExceededError(code, Math.max(1, Math.ceil(remainingMilliseconds / 1000)));
	}

	/** Whether `key` has a use left in its current window, without counting one. */
	hasCapacity(key: string): boolean {
		const currentWindow = this.windows.get(key);
		return (
			!currentWindow ||
			this.now() - currentWindow.startedAt >= this.windowMilliseconds ||
			currentWindow.count < this.maximumPerWindow
		);
	}

	private sweepExpired(now: number): void {
		for (const [key, currentWindow] of this.windows) {
			if (now - currentWindow.startedAt >= this.windowMilliseconds) this.windows.delete(key);
		}
		this.nextSweepSize = Math.max(FixedWindowRateLimiter.SWEEP_THRESHOLD, this.windows.size * 2);
	}
}
