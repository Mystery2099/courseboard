import { FIELD_ENCRYPTION_KEY } from '$app/env/private';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { FieldCipher } from './FieldCipher.ts';
import {
	FieldEncryptionKeyRefusedError,
	FieldEncryptionMigration
} from './FieldEncryptionMigration.ts';

const RETRY_DELAY_MILLISECONDS = 30_000;
/** A stalled MongoDB operation would otherwise keep the migration, and readiness, pending forever. */
const MIGRATION_TIMEOUT_MILLISECONDS = 120_000;

/**
 * Owns the process's FieldCipher. Every caller waits for the database check and migration, so no
 * value is read or written under a key the database doesn't use, and none stays plaintext.
 */
class FieldCipherProvider {
	private cipher: FieldCipher | null = null;
	private pendingMigration: Promise<void> | null = null;
	private ready = false;
	private keyRefused = false;

	/** Throws at startup for a malformed or placeholder key, before any request is served. */
	createCipher(): FieldCipher {
		this.cipher ??= new FieldCipher(Buffer.from(FIELD_ENCRYPTION_KEY, 'base64'));
		return this.cipher;
	}

	/**
	 * Resolves once the key is verified and old plaintext is encrypted. After a failure, callers
	 * get that failure until the background retry starts again, so an outage isn't retried per request.
	 */
	async getCipher(): Promise<FieldCipher> {
		const cipher = this.createCipher();
		this.pendingMigration ??= FieldCipherProvider.withTimeout(
			new FieldEncryptionMigration(mongoClientProvider.getDatabase(), cipher).run()
		).then(
			() => {
				this.ready = true;
			},
			(error: unknown) => {
				// A refused key stays refused until the process restarts with another.
				if (error instanceof FieldEncryptionKeyRefusedError) this.keyRefused = true;
				throw error;
			}
		);
		await this.pendingMigration;
		return cipher;
	}

	/** The migration is safe to repeat, so a timed-out run that later finishes does no harm. */
	private static withTimeout(migration: Promise<void>): Promise<void> {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(
				() => reject(new Error('The field encryption migration timed out.')),
				MIGRATION_TIMEOUT_MILLISECONDS
			);
			timer.unref();
		});
		return Promise.race([migration, timeout]).finally(() => clearTimeout(timer));
	}

	/** False until the key is verified and the migration has finished. */
	isReady(): boolean {
		return this.ready;
	}

	/** Starts the check and migration at startup, retrying while MongoDB is unreachable. */
	prepareInBackground(): void {
		this.getCipher().catch((error: unknown) => {
			const reason = error instanceof Error ? error.message : String(error);
			if (this.keyRefused) {
				console.error(`Field encryption is off: ${reason}`);
				return;
			}
			console.error(`Field encryption isn't ready; retrying in 30 seconds: ${reason}`);
			setTimeout(() => {
				this.pendingMigration = null;
				this.prepareInBackground();
			}, RETRY_DELAY_MILLISECONDS).unref();
		});
	}
}

export const fieldCipherProvider = new FieldCipherProvider();
