import { FIELD_ENCRYPTION_KEY } from '$app/env/private';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { FieldCipher } from './FieldCipher.ts';
import {
	FieldEncryptionKeyRefusedError,
	FieldEncryptionMigration
} from './FieldEncryptionMigration.ts';

const RETRY_DELAY_MILLISECONDS = 30_000;

/**
 * Owns the process's FieldCipher. Every caller waits for the database check and migration, so no
 * value is read or written under a key the database doesn't use, and none stays plaintext.
 */
class FieldCipherProvider {
	private cipher: FieldCipher | null = null;
	private pendingMigration: Promise<void> | null = null;
	private keyRefused = false;

	/** Throws at startup for a malformed or placeholder key, before any request is served. */
	createCipher(): FieldCipher {
		this.cipher ??= new FieldCipher(Buffer.from(FIELD_ENCRYPTION_KEY, 'base64'));
		return this.cipher;
	}

	/** Resolves once the key is verified and old plaintext is encrypted. After a failure, the next call tries again. */
	async getCipher(): Promise<FieldCipher> {
		const cipher = this.createCipher();
		this.pendingMigration ??= new FieldEncryptionMigration(
			mongoClientProvider.getDatabase(),
			cipher
		)
			.run()
			.catch((error: unknown) => {
				// A refused key stays refused until the process restarts with another.
				if (error instanceof FieldEncryptionKeyRefusedError) this.keyRefused = true;
				else this.pendingMigration = null;
				throw error;
			});
		await this.pendingMigration;
		return cipher;
	}

	isKeyRefused(): boolean {
		return this.keyRefused;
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
			setTimeout(() => this.prepareInBackground(), RETRY_DELAY_MILLISECONDS).unref();
		});
	}
}

export const fieldCipherProvider = new FieldCipherProvider();
