import { m } from '#lib/paraglide/messages.js';
import type { ModerationActionKind, RemovalReason } from '#lib/contracts/ModerationContract.ts';

export const REMOVAL_REASON_LABELS = {
	spam: m.removal_reason_spam,
	harassment: m.removal_reason_harassment,
	'exam-answers': m.removal_reason_exam_answers,
	'personal-information': m.removal_reason_personal_information,
	other: m.removal_reason_other
} as const satisfies Record<RemovalReason, () => string>;

export const MODERATION_ACTION_LABELS = {
	'post-removed': m.moderation_action_post_removed,
	'post-restored': m.moderation_action_post_restored,
	'post-locked': m.moderation_action_post_locked,
	'post-unlocked': m.moderation_action_post_unlocked,
	'member-suspended': m.moderation_action_member_suspended,
	'member-reinstated': m.moderation_action_member_reinstated
} as const satisfies Record<ModerationActionKind, () => string>;
