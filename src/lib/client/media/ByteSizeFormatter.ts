/** Formats byte counts in decimal units, matching how the storage limit is stated. */
export class ByteSizeFormatter {
	private static readonly UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;

	constructor(private readonly locale: string) {}

	format(bytes: number): string {
		const exponent = Math.min(
			Math.max(Math.floor(Math.log10(Math.max(bytes, 1)) / 3), 0),
			ByteSizeFormatter.UNITS.length - 1
		);
		return new Intl.NumberFormat(this.locale, {
			style: 'unit',
			unit: ByteSizeFormatter.UNITS[exponent],
			maximumFractionDigits: exponent === 0 ? 0 : 1
		}).format(bytes / 1000 ** exponent);
	}
}
