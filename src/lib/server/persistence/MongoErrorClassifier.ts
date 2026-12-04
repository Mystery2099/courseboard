import { MongoServerError } from 'mongodb';

const DUPLICATE_KEY_ERROR_CODE = 11000;
const NAMESPACE_NOT_FOUND_ERROR_CODE = 26;
const INDEX_NOT_FOUND_ERROR_CODE = 27;

export class MongoErrorClassifier {
	/** True when a write broke a unique index. */
	static isDuplicateKeyError(cause: unknown): boolean {
		return cause instanceof MongoServerError && cause.code === DUPLICATE_KEY_ERROR_CODE;
	}

	/** True when an index to drop isn't there, or neither is its collection. */
	static isIndexNotFoundError(cause: unknown): boolean {
		return (
			cause instanceof MongoServerError &&
			(cause.code === INDEX_NOT_FOUND_ERROR_CODE || cause.code === NAMESPACE_NOT_FOUND_ERROR_CODE)
		);
	}
}
