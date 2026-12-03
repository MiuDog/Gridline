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
const MANUAL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function resolveCacheTtlMs(source: ExternalCalendarSource): number {
	if (typeof source.syncIntervalMinutes === 'number') {
		if (source.syncIntervalMinutes <= 0) return MANUAL_CACHE_TTL_MS;
		return source.syncIntervalMinutes * 60 * 1000;
	}
	return source.provider === 'moodle' ? 60 * 60 * 1000 : DEFAULT_CACHE_TTL_MS;
}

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

		const cacheKey = `${source.provider ?? 'generic'}::${url}`;
		const ttlMs = resolveCacheTtlMs(source);
		const cached = this.cache.get(cacheKey);
		if (!forceRefresh && cached && Date.now() - cached.fetchedAt < ttlMs) {
			return cached.events.map((ev) => ({
				...ev,
				calendarId: source.id,
				calendarName: source.name,
				provider: source.provider,
				color: source.color,
			}));
		}

		const response = await requestUrl({
			url,
			method: 'GET',
			throw: true,
		});
		const parsed = parseIcsFeed(response.text, source);
		this.cache.set(cacheKey, { events: parsed, fetchedAt: Date.now() });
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
