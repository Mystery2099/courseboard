import { untrack } from 'svelte';
import type { AccountLocalData } from './AccountLocalData.ts';

/**
 * Runs `forgetPreviousAccount` whenever the signed-in account changes, including a sign-out. For
 * state held in memory by a component that can outlast a switch, such as uploaded images or a
 * request still in flight, so the next account never sends or sees it. Call it during setup.
 */
export function onAccountChange(
	accountLocalData: AccountLocalData,
	forgetPreviousAccount: () => void
): void {
	let knownAccountId = untrack(() => accountLocalData.currentAccountId);
	$effect.pre(() => {
		const accountId = accountLocalData.currentAccountId;
		if (accountId === knownAccountId) return;
		knownAccountId = accountId;
		untrack(forgetPreviousAccount);
	});
}
