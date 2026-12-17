/** Formats byte counts in decimal units, matching how the storage limit is stated. */
export class ByteSizeFormatter {
	private static readonly UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;

	constructor(private readonly locale: string) {}

	format(bytes: number): string {
		const largestExponent = ByteSizeFormatter.UNITS.length - 1;
		let exponent = Math.min(Math.floor(Math.log10(Math.max(bytes, 1)) / 3), largestExponent);
		// 999,950 bytes would round to "1,000 kB", so it moves up to "1 MB".
		const fractionDigits = exponent === 0 ? 0 : 1;
		if (
			exponent < largestExponent &&
			Number((bytes / 1000 ** exponent).toFixed(fractionDigits)) >= 1000
		) {
			exponent += 1;
		}
		return new Intl.NumberFormat(this.locale, {
			style: 'unit',
			unit: ByteSizeFormatter.UNITS[exponent],
			maximumFractionDigits: exponent === 0 ? 0 : 1
		}).format(bytes / 1000 ** exponent);
	}
}
