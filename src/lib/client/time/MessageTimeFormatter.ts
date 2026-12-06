import { m } from '#lib/paraglide/messages.js';

/**
 * Formats when a message was sent the way chat apps do: the time alone today, "Yesterday at" the
 * time, and otherwise the short date and time. Days follow the given time zone, or the browser's.
 */
export class MessageTimeFormatter {
	private readonly timeFormat: Intl.DateTimeFormat;
	private readonly dateTimeFormat: Intl.DateTimeFormat;
	private readonly fullDateTimeFormat: Intl.DateTimeFormat;
	/** Writes a calendar day as `YYYY-MM-DD`, so two days compare as strings. */
	private readonly dayKeyFormat: Intl.DateTimeFormat;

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
		this.dayKeyFormat = new Intl.DateTimeFormat('en-CA', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		});
	}

	format(isoDate: string, now = Date.now()): string {
		const sentAt = new Date(isoDate);
		const sentDay = this.dayKeyFormat.format(sentAt);
		const today = this.dayKeyFormat.format(now);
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

	private static dayBefore(dayKey: string): string {
		const day = new Date(`${dayKey}T00:00:00Z`);
		day.setUTCDate(day.getUTCDate() - 1);
		return day.toISOString().slice(0, 10);
	}
}
