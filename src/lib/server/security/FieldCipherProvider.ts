import { FIELD_ENCRYPTION_KEY } from '$app/env/private';
import { FieldCipher } from './FieldCipher.ts';

/** Owns the process's FieldCipher, created at startup so a bad key fails before any request. */
class FieldCipherProvider {
	private cipher: FieldCipher | null = null;

	getCipher(): FieldCipher {
		this.cipher ??= new FieldCipher(Buffer.from(FIELD_ENCRYPTION_KEY, 'base64'));
		return this.cipher;
	}
}

export const fieldCipherProvider = new FieldCipherProvider();
