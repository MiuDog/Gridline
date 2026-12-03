import { requestUrl } from 'obsidian';
import {
	normalizeCalendarUrl,
	parseIcsFeed,
	type ExternalCalendarEvent,
	type ExternalCalendarSource,
} from '@core/index';

export interface ExternalCalendarFetcher {
	fetchCalendar(source: ExternalCalendarSource, forceRefresh?: boolean): Promise<ExternalCalendarEvent[]>;
	fetchAll(sources: ExternalCalendarSource[], forceRefresh?: boolean): Promise<{
		events: ExternalCalendarEvent[];
		errors: Record<string, string>;
	}>;
}

interface CacheEntry {
	events: ExternalCalendarEvent[];
	fetchedAt: number;
}

const DEFAULT_CACHE_TTL_MS = 15 * 60 * 1000;

/**
 * Uses Obsidian's native `requestUrl` to fetch remote .ics / webcal:// feeds
 * without browser CORS limitations (works on Desktop & Mobile).
 */
export class ObsidianExternalCalendarService implements ExternalCalendarFetcher {
	private cache = new Map<string, CacheEntry>();

	async fetchCalendar(
		source: ExternalCalendarSource,
		forceRefresh = false,
	): Promise<ExternalCalendarEvent[]> {
		const url = normalizeCalendarUrl(source.url);
		if (!url) return [];

		const cached = this.cache.get(url);
		if (!forceRefresh && cached && Date.now() - cached.fetchedAt < DEFAULT_CACHE_TTL_MS) {
			return cached.events.map((ev) => ({
				...ev,
				calendarId: source.id,
				calendarName: source.name,
				color: source.color,
			}));
		}

		const response = await requestUrl({
			url,
			method: 'GET',
			throw: true,
		});
		const parsed = parseIcsFeed(response.text, source);
		this.cache.set(url, { events: parsed, fetchedAt: Date.now() });
		return parsed;
	}

	async fetchAll(
		sources: ExternalCalendarSource[],
		forceRefresh = false,
	): Promise<{ events: ExternalCalendarEvent[]; errors: Record<string, string> }> {
		const enabled = sources.filter((s) => s.enabled && s.url.trim());
		const events: ExternalCalendarEvent[] = [];
		const errors: Record<string, string> = {};

		await Promise.all(
			enabled.map(async (src) => {
				try {
					const list = await this.fetchCalendar(src, forceRefresh);
					events.push(...list);
				} catch (err) {
					errors[src.id] = err instanceof Error ? err.message : 'Failed to fetch calendar';
				}
			}),
		);

		return { events, errors };
	}
}
