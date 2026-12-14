import {
	createCipheriv,
	createDecipheriv,
	createHmac,
	hkdfSync,
	randomBytes,
	timingSafeEqual
} from 'node:crypto';

/**
 * Encrypts individual database fields with AES-256-GCM so a database read, backup, or export
 * doesn't reveal them. Each value is bound to a context (its collection, field, and document id),
 * so a ciphertext copied into another document fails to decrypt. Lookup hashes are keyed HMACs,
 * which allow exact-match queries without storing the value or an unkeyed, guessable hash.
 */
export class FieldCipher {
	static readonly MASTER_KEY_BYTES = 32;
	static readonly CIPHERTEXT_PREFIX = 'enc:v1:';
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

	encrypt(plaintext: string, context: string): string {
		const nonce = randomBytes(FieldCipher.NONCE_BYTES);
		const cipher = createCipheriv(FieldCipher.ALGORITHM, this.encryptionKey, nonce, {
			authTagLength: FieldCipher.AUTHENTICATION_TAG_BYTES
		});
		cipher.setAAD(Buffer.from(context, 'utf8'));
		const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
		const payload = Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]);
		return FieldCipher.CIPHERTEXT_PREFIX + payload.toString('base64');
	}

	/**
	 * Returns a value stored before encryption existed unchanged, so a release can ship before its
	 * migration runs. Throws when an encrypted value was altered or belongs to another context.
	 */
	decrypt(storedValue: string, context: string): string {
		if (!FieldCipher.isEncrypted(storedValue)) return storedValue;
		const payload = Buffer.from(storedValue.slice(FieldCipher.CIPHERTEXT_PREFIX.length), 'base64');
		const ciphertextEnd = payload.length - FieldCipher.AUTHENTICATION_TAG_BYTES;
		if (ciphertextEnd < FieldCipher.NONCE_BYTES)
			throw new Error('The encrypted field is truncated.');
		const decipher = createDecipheriv(
			FieldCipher.ALGORITHM,
			this.encryptionKey,
			payload.subarray(0, FieldCipher.NONCE_BYTES),
			{ authTagLength: FieldCipher.AUTHENTICATION_TAG_BYTES }
		);
		decipher.setAAD(Buffer.from(context, 'utf8'));
		decipher.setAuthTag(payload.subarray(ciphertextEnd));
		return Buffer.concat([
			decipher.update(payload.subarray(FieldCipher.NONCE_BYTES, ciphertextEnd)),
			decipher.final()
		]).toString('utf8');
	}

	computeLookupHash(value: string): string {
		return createHmac('sha256', this.lookupKey).update(value, 'utf8').digest('hex');
	}

	static isEncrypted(storedValue: string): boolean {
		return storedValue.startsWith(FieldCipher.CIPHERTEXT_PREFIX);
	}

	private static deriveKey(masterKey: Buffer, purpose: string): Buffer {
		return Buffer.from(hkdfSync('sha256', masterKey, Buffer.alloc(0), purpose, 32));
	}
}
