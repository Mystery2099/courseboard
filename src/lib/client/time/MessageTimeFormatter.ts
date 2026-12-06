import { m } from '#lib/paraglide/messages.js';

/**
 * Formats when a message was sent the way chat apps do: the time alone today, "Yesterday at" the
 * time, and otherwise the short date and time. Days follow the given time zone, or the browser's.
 */
export class MessageTimeFormatter {
	private static readonly instances = new Map<string, MessageTimeFormatter>();

	private readonly timeFormat: Intl.DateTimeFormat;
	private readonly dateTimeFormat: Intl.DateTimeFormat;
	private readonly fullDateTimeFormat: Intl.DateTimeFormat;
	private readonly dayFormat: Intl.DateTimeFormat;

	constructor(locale: string, timeZone?: string) {
		this.timeFormat = new Intl.DateTimeFormat(locale, { timeZone, timeStyle: 'short' });
		this.dateTimeFormat = new Intl.DateTimeFormat(locale, {
			timeZone,
			dateStyle: 'short',
			timeStyle: 'short'
		});
		this.fullDateTimeFormat = new Intl.DateTimeFormat(locale, {
			timeZone,
			dateStyle: 'full',
			timeStyle: 'short'
		});
		this.dayFormat = new Intl.DateTimeFormat('en-US', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		});
	}

	/** Shared per locale and time zone, since a thread shows many times and each format is costly. */
	static of(locale: string, timeZone?: string): MessageTimeFormatter {
		// The browser's zone is resolved now, so a reader who changes zones gets a new formatter.
		const resolvedTimeZone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
		const key = `${locale}|${resolvedTimeZone}`;
		let formatter = MessageTimeFormatter.instances.get(key);
		if (!formatter) {
			formatter = new MessageTimeFormatter(locale, resolvedTimeZone);
			MessageTimeFormatter.instances.set(key, formatter);
		}
		return formatter;
	}

	format(isoDate: string, now = Date.now()): string {
		const sentAt = new Date(isoDate);
		const sentDay = this.dayKeyOf(sentAt);
		const today = this.dayKeyOf(new Date(now));
		if (sentDay === today) return this.timeFormat.format(sentAt);
		if (sentDay === MessageTimeFormatter.dayBefore(today)) {
			return m.message_time_yesterday({ time: this.timeFormat.format(sentAt) });
		}
		return this.dateTimeFormat.format(sentAt);
	}

	/** The weekday, date, and time, for when the short form isn't enough. */
	formatFull(isoDate: string): string {
		return this.fullDateTimeFormat.format(new Date(isoDate));
	}

	/** The calendar day as `YYYY-MM-DD`, built from its parts so no locale's punctuation leaks in. */
	private dayKeyOf(date: Date): string {
		const parts = Object.fromEntries(
			this.dayFormat.formatToParts(date).map((part) => [part.type, part.value])
		);
		return `${parts.year}-${parts.month}-${parts.day}`;
	}

	private static dayBefore(dayKey: string): string {
		const day = new Date(`${dayKey}T00:00:00Z`);
		day.setUTCDate(day.getUTCDate() - 1);
		return day.toISOString().slice(0, 10);
	}
}
