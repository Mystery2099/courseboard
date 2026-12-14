import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FieldCipher } from './FieldCipher.ts';

const cipher = new FieldCipher(randomBytes(FieldCipher.MASTER_KEY_BYTES));

describe('FieldCipher', () => {
	it('round-trips a value without storing it readably', () => {
		const stored = cipher.encrypt('Ask about the lab rubric 👩‍💻', 'notes:1');

		expect(stored).not.toContain('rubric');
		expect(stored).not.toBe(cipher.encrypt('Ask about the lab rubric 👩‍💻', 'notes:1'));
		expect(cipher.decrypt(stored, 'notes:1')).toBe('Ask about the lab rubric 👩‍💻');
	});

	it('refuses a value moved to another context, altered, or encrypted under another key', () => {
		const stored = cipher.encrypt('private', 'notes:1');
		const payload = Buffer.from(stored.slice(FieldCipher.CIPHERTEXT_PREFIX.length), 'base64');
		payload[payload.length - 1] ^= 1;
		const altered = FieldCipher.CIPHERTEXT_PREFIX + payload.toString('base64');
		const otherCipher = new FieldCipher(randomBytes(FieldCipher.MASTER_KEY_BYTES));

		expect(() => cipher.decrypt(stored, 'notes:2')).toThrow();
		expect(() => cipher.decrypt(altered, 'notes:1')).toThrow();
		expect(() => otherCipher.decrypt(stored, 'notes:1')).toThrow();
	});

	it('returns values stored before encryption unchanged', () => {
		expect(cipher.decrypt('Written before encryption', 'notes:1')).toBe(
			'Written before encryption'
		);
	});

	it('gives the same lookup hash for the same value only under the same key', () => {
		const otherCipher = new FieldCipher(randomBytes(FieldCipher.MASTER_KEY_BYTES));

		expect(cipher.computeLookupHash('ana@example.edu')).toBe(
			cipher.computeLookupHash('ana@example.edu')
		);
		expect(cipher.computeLookupHash('ana@example.edu')).not.toBe(
			otherCipher.computeLookupHash('ana@example.edu')
		);
	});

	it('refuses the placeholder and wrongly sized keys', () => {
		expect(() => new FieldCipher(Buffer.alloc(FieldCipher.MASTER_KEY_BYTES))).toThrow();
		expect(() => new FieldCipher(randomBytes(16))).toThrow();
	});
});
