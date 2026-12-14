import { randomBytes } from 'node:crypto';
import { Binary } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { FieldCipher } from './FieldCipher.ts';

const cipher = new FieldCipher(randomBytes(FieldCipher.MASTER_KEY_BYTES));

describe('FieldCipher', () => {
	it('round-trips a value without storing it readably', () => {
		const stored = cipher.encrypt('Ask about the lab rubric 👩‍💻', 'notes:1');

		expect(stored.buffer).not.toEqual(
			cipher.encrypt('Ask about the lab rubric 👩‍💻', 'notes:1').buffer
		);
		expect(cipher.decrypt(stored, 'notes:1')).toBe('Ask about the lab rubric 👩‍💻');
	});

	it('refuses a value moved to another context, altered, or encrypted under another key', () => {
		const stored = cipher.encrypt('private', 'notes:1');
		const payload = Buffer.from(stored.buffer);
		payload[payload.length - 1] ^= 1;
		const otherCipher = new FieldCipher(randomBytes(FieldCipher.MASTER_KEY_BYTES));

		expect(() => cipher.decrypt(stored, 'notes:2')).toThrow();
		expect(() => cipher.decrypt(new Binary(payload), 'notes:1')).toThrow();
		expect(() => otherCipher.decrypt(stored, 'notes:1')).toThrow();
	});

	it('returns strings stored before encryption unchanged', () => {
		expect(cipher.decrypt('enc:v1: written before encryption', 'notes:1')).toBe(
			'enc:v1: written before encryption'
		);
	});

	it('gives the same lookup hash only for the same value under the same key', () => {
		const masterKey = randomBytes(FieldCipher.MASTER_KEY_BYTES);
		const restartedCipher = new FieldCipher(Buffer.from(masterKey));
		const otherCipher = new FieldCipher(randomBytes(FieldCipher.MASTER_KEY_BYTES));

		expect(new FieldCipher(masterKey).computeLookupHash('ana@example.edu')).toBe(
			restartedCipher.computeLookupHash('ana@example.edu')
		);
		expect(restartedCipher.computeLookupHash('sam@example.edu')).not.toBe(
			restartedCipher.computeLookupHash('ana@example.edu')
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
