import type { ExternalCalendarEvent, ExternalCalendarSource } from '../contracts/types';

function unfoldIcsLines(raw: string): string[] {
	// RFC 5545 Section 3.1: CRLF/LF followed by a single space or tab is a line continuation
	const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
	return normalized.replace(/\n[ \t]/g, '').split('\n');
}

function unescapeIcsText(val: string): string {
	return val
		.replace(/\\n/gi, '\n')
		.replace(/\\,/g, ',')
		.replace(/\\;/g, ';')
		.replace(/\\\\/g, '\\')
		.trim();
}

function pad2(n: number): string {
	return String(n).padStart(2, '0');
}

function parseIcsDateTime(rawValue: string): {
	date: string;
	time?: string;
	allDay: boolean;
} | null {
	const v = rawValue.trim();
	// All-day: YYYYMMDD
	const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
	if (dateOnly) {
		return {
			date: `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`,
			allDay: true,
		};
	}

	// Date-time: YYYYMMDDTHHMMSS(Z?)
	const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(v);
	if (!dt) return null;

	const year = Number(dt[1]);
	const month = Number(dt[2]) - 1;
	const day = Number(dt[3]);
	const hour = Number(dt[4]);
	const min = Number(dt[5]);
	const isUtc = Boolean(dt[7]);

	if (isUtc) {
		const local = new Date(Date.UTC(year, month, day, hour, min));
		return {
			date: `${local.getFullYear()}-${pad2(local.getMonth() + 1)}-${pad2(local.getDate())}`,
			time: `${pad2(local.getHours())}:${pad2(local.getMinutes())}`,
			allDay: false,
		};
	}

	return {
		date: `${dt[1]}-${dt[2]}-${dt[3]}`,
		time: `${dt[4]}:${dt[5]}`,
		allDay: false,
	};
}

export function normalizeCalendarUrl(url: string): string {
	const trimmed = url.trim();
	if (/^webcal:\/\//i.test(trimmed)) {
		return trimmed.replace(/^webcal:\/\//i, 'https://');
	}
	return trimmed;
}

const MOODLE_DEADLINE_KEYWORD_RE =
	/\b(due|deadline|closes?|closing|submission|cut-?off|assignment|quiz)\b|到期|截止|關閉|繳交|期限|作業|測驗/i;

/**
 * Determines whether an external calendar event represents a Moodle deadline.
 * Matches explicit deadline keywords (EN / ZH) as well as Moodle's standard
 * point-in-time due events (where DTSTART === DTEND or DTEND is omitted).
 */
export function isMoodleDeadlineEvent(
	ev: Pick<ExternalCalendarEvent, 'title' | 'allDay' | 'startTime' | 'endTime'>,
): boolean {
	if (MOODLE_DEADLINE_KEYWORD_RE.test(ev.title)) {
		return true;
	}
	// Moodle typically exports assignment/activity deadlines as zero-duration timed events
	if (!ev.allDay && ev.startTime && (!ev.endTime || ev.startTime === ev.endTime)) {
		return true;
	}
	return false;
}

/**
 * Pure RFC 5545 iCalendar (.ics) VEVENT parser supporting Google Calendar,
 * Apple iCloud, Outlook, Fastmail, Moodle, and standard CalDAV feeds.
 */
export function parseIcsFeed(
	rawIcs: string,
	source: Pick<ExternalCalendarSource, 'id' | 'name' | 'color' | 'provider'>,
): ExternalCalendarEvent[] {
	const lines = unfoldIcsLines(rawIcs);
	const events: ExternalCalendarEvent[] = [];

	let inEvent = false;
	let uid = '';
	let summary = '';
	let dtStartRaw = '';
	let dtEndRaw = '';
	let location = '';
	let description = '';
	let url = '';
	let categories: string[] = [];

	const resetEvent = () => {
		uid = '';
		summary = '';
		dtStartRaw = '';
		dtEndRaw = '';
		location = '';
		description = '';
		url = '';
		categories = [];
	};

	for (const line of lines) {
		const trimmed = line.trim();
		if (trimmed === 'BEGIN:VEVENT') {
			inEvent = true;
			resetEvent();
			continue;
		}
		if (trimmed === 'END:VEVENT') {
			if (inEvent && dtStartRaw) {
				const start = parseIcsDateTime(dtStartRaw);
				const end = dtEndRaw ? parseIcsDateTime(dtEndRaw) : null;
				if (start) {
					const title = summary || '(No title)';
					const isMoodle = source.provider === 'moodle';
					const ev: ExternalCalendarEvent = {
						uid: uid || `${source.id}-${events.length}-${start.date}`,
						calendarId: source.id,
						calendarName: source.name,
						provider: source.provider,
						color: source.color,
						title,
						date: start.date,
						startTime: start.time,
						endTime: end?.time,
						allDay: start.allDay,
						location: location || undefined,
						description: description || undefined,
						url: url || undefined,
						categories: categories.length > 0 ? [...categories] : undefined,
						isDeadline: isMoodle
							? isMoodleDeadlineEvent({
									title,
									allDay: start.allDay,
									startTime: start.time,
									endTime: end?.time,
								})
							: undefined,
					};
					events.push(ev);
				}
			}
			inEvent = false;
			resetEvent();
			continue;
		}

		if (!inEvent) continue;
		const colonIdx = line.indexOf(':');
		if (colonIdx < 0) continue;

		const left = line.slice(0, colonIdx).toUpperCase();
		const propName = left.split(';')[0];
		const value = line.slice(colonIdx + 1);

		switch (propName) {
			case 'UID':
				uid = value.trim();
				break;
			case 'SUMMARY':
				summary = unescapeIcsText(value);
				break;
			case 'DTSTART':
				dtStartRaw = value.trim();
				break;
			case 'DTEND':
				dtEndRaw = value.trim();
				break;
			case 'LOCATION':
				location = unescapeIcsText(value);
				break;
			case 'DESCRIPTION':
				description = unescapeIcsText(value);
				break;
			case 'URL':
				url = value.trim();
				break;
			case 'CATEGORIES': {
				const parsedCats = value
					.split(/(?<!\\),/)
					.map((c) => unescapeIcsText(c))
					.filter(Boolean);
				for (const c of parsedCats) {
					if (!categories.includes(c)) categories.push(c);
				}
				break;
			}
		}
	}

	return events;
}
