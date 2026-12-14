import type { ObjectId } from 'mongodb';
import type {
	AcademicTerm,
	HistoryStatus,
	HistoryVisibility
} from '#lib/contracts/AcademicHistoryContract.ts';
import type { ReviewParticipationStatus } from '#lib/contracts/ReviewContract.ts';
import type { EncryptedField } from '#lib/server/security/FieldCipher.ts';

export const ACADEMIC_HISTORIES_COLLECTION_NAME = 'academicHistories';

/** Binds an encrypted note to its entry, so it can't be moved to another. */
export function privateNoteEncryptionContext(entryId: ObjectId): string {
	return `${ACADEMIC_HISTORIES_COLLECTION_NAME}.privateNote:${entryId.toHexString()}`;
}

/**
 * One self-reported attempt at a course. A course can have several entries for repeated attempts,
 * each with its own status, term, and visibility. Independent of following and of reviews.
 */
export interface AcademicHistoryEntryDocument {
	_id: ObjectId;
	userId: ObjectId;
	courseId: ObjectId;
	status: HistoryStatus;
	/** Null only while Planning. */
	term: AcademicTerm | null;
	visibility: HistoryVisibility;
	/** Returned only to the owner; never part of any other projection. */
	privateNote: EncryptedField;
	createdAt: Date;
	updatedAt: Date;
}

/** What the repository takes and returns: the note in plaintext. */
export type HistoryEntryChanges = Pick<
	AcademicHistoryEntryDocument,
	'status' | 'term' | 'visibility'
> & { privateNote: string };

export type NewAcademicHistoryEntry = Omit<AcademicHistoryEntryDocument, 'privateNote'> &
	HistoryEntryChanges;

export interface HistoryEntryCourse {
	courseId: ObjectId;
	code: string;
	title: string;
	institutionId: ObjectId;
	institutionName: string;
}

export interface OwnHistoryEntry extends HistoryEntryChanges {
	_id: ObjectId;
	course: HistoryEntryCourse;
}

export interface VisibleHistoryEntry extends Pick<
	AcademicHistoryEntryDocument,
	'_id' | 'status' | 'term'
> {
	course: HistoryEntryCourse;
}

/** The only history fields a review may copy. Notes and visibility aren't read. */
export interface ReviewAttempt {
	_id: ObjectId;
	status: ReviewParticipationStatus;
	term: AcademicTerm;
}
