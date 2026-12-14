import {
	createCipheriv,
	createDecipheriv,
	createHmac,
	hkdfSync,
	randomBytes,
	timingSafeEqual
} from 'node:crypto';
import { Binary } from 'mongodb';

/** A stored encrypted field: BSON binary once encrypted, a string while it predates encryption. */
export type EncryptedField = Binary | string;

/**
 * Encrypts individual database fields with AES-256-GCM so a database read, backup, or export
 * doesn't reveal them. Each value is bound to a context (its collection, field, and document id),
 * so a ciphertext copied into another document fails to decrypt. Lookup hashes are keyed HMACs,
 * which allow exact-match queries without storing the value or an unkeyed, guessable hash.
 */
export class FieldCipher {
	static readonly MASTER_KEY_BYTES = 32;
	private static readonly FORMAT_VERSION = 1;
	private static readonly ALGORITHM = 'aes-256-gcm';
	private static readonly NONCE_BYTES = 12;
	private static readonly AUTHENTICATION_TAG_BYTES = 16;

	private readonly encryptionKey: Buffer;
	private readonly lookupKey: Buffer;

	constructor(masterKey: Buffer) {
		if (masterKey.length !== FieldCipher.MASTER_KEY_BYTES) {
			throw new Error(`The field encryption key must be ${FieldCipher.MASTER_KEY_BYTES} bytes.`);
		}
		if (timingSafeEqual(masterKey, Buffer.alloc(FieldCipher.MASTER_KEY_BYTES))) {
			throw new Error('The field encryption key is the all-zero placeholder; generate a real one.');
		}
		this.encryptionKey = FieldCipher.deriveKey(masterKey, 'courseboard field encryption');
		this.lookupKey = FieldCipher.deriveKey(masterKey, 'courseboard lookup hash');
	}

	/** Stored as one version byte, the nonce, the ciphertext, and the authentication tag. */
	encrypt(plaintext: string, context: string): Binary {
		const nonce = randomBytes(FieldCipher.NONCE_BYTES);
		const cipher = createCipheriv(FieldCipher.ALGORITHM, this.encryptionKey, nonce, {
			authTagLength: FieldCipher.AUTHENTICATION_TAG_BYTES
		});
		cipher.setAAD(Buffer.from(context, 'utf8'));
		const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
		return new Binary(
			Buffer.concat([Buffer.of(FieldCipher.FORMAT_VERSION), nonce, ciphertext, cipher.getAuthTag()])
		);
	}

	/**
	 * Returns a string written before encryption unchanged; the startup migration encrypts those.
	 * Throws when an encrypted value was altered, belongs to another context, or used another key.
	 */
	decrypt(storedValue: EncryptedField, context: string): string {
		if (typeof storedValue === 'string') return storedValue;
		const payload = Buffer.from(storedValue.buffer);
		const nonceEnd = 1 + FieldCipher.NONCE_BYTES;
		const ciphertextEnd = payload.length - FieldCipher.AUTHENTICATION_TAG_BYTES;
		if (payload[0] !== FieldCipher.FORMAT_VERSION || ciphertextEnd < nonceEnd) {
			throw new Error('The encrypted field has an unknown format.');
		}
		const decipher = createDecipheriv(
			FieldCipher.ALGORITHM,
			this.encryptionKey,
			payload.subarray(1, nonceEnd),
			{ authTagLength: FieldCipher.AUTHENTICATION_TAG_BYTES }
		);
		decipher.setAAD(Buffer.from(context, 'utf8'));
		decipher.setAuthTag(payload.subarray(ciphertextEnd));
		return Buffer.concat([
			decipher.update(payload.subarray(nonceEnd, ciphertextEnd)),
			decipher.final()
		]).toString('utf8');
	}

	computeLookupHash(value: string): string {
		return createHmac('sha256', this.lookupKey).update(value, 'utf8').digest('hex');
	}

	private static deriveKey(masterKey: Buffer, purpose: string): Buffer {
		return Buffer.from(hkdfSync('sha256', masterKey, Buffer.alloc(0), purpose, 32));
	}
}
