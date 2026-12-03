import { describe, expect, it } from 'vitest';
import {
	isMoodleDeadlineEvent,
	parseIcsFeed,
	type ExternalCalendarSource,
} from '@core/index';
import { PluginNodeStore, type PluginStorageLike } from '@adapters/PluginNodeStore';

function createMemoryStorage(): PluginStorageLike {
	const files = new Map<string, string>();
	const dirs = new Set<string>();
	return {
		exists: async (p) => files.has(p) || dirs.has(p),
		read: async (p) => {
			const v = files.get(p);
			if (v === undefined) throw new Error('ENOENT');
			return v;
		},
		write: async (p, data) => {
			files.set(p, data);
		},
		mkdir: async (p) => {
			dirs.add(p);
		},
		list: async (dir) => {
			const prefix = dir.endsWith('/') ? dir : `${dir}/`;
			const matchedFiles = Array.from(files.keys()).filter((k) => k.startsWith(prefix));
			return { files: matchedFiles, folders: [] };
		},
		remove: async (p) => {
			files.delete(p);
		},
	};
}

const SAMPLE_MOODLE_ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Moodle Pty Ltd//NONSGML Moodle Version 4.1//EN
BEGIN:VEVENT
UID:1001@moodle.edu.tw
SUMMARY:Homework 1 is due
DESCRIPTION:Submit PDF report before midnight.
DTSTART:20261210T235500
DTEND:20261210T235500
CATEGORIES:CS101
URL:https://moodle.edu.tw/mod/assign/view.php?id=1001
END:VEVENT
BEGIN:VEVENT
UID:1002@moodle.edu.tw
SUMMARY:期中測驗 截止
DTSTART:20261212T180000
DTEND:20261212T180000
CATEGORIES:演算法
END:VEVENT
BEGIN:VEVENT
UID:1003@moodle.edu.tw
SUMMARY:Weekly Live Lecture
DTSTART:20261211T100000
DTEND:20261211T120000
CATEGORIES:CS101
END:VEVENT
END:VCALENDAR`;

describe('Moodle ICS parsing & Deadline task sync', () => {
	const moodleSource: ExternalCalendarSource = {
		id: 'moodle-main',
		provider: 'moodle',
		accountLabel: 'Moodle',
		name: 'Moodle Deadlines',
		url: 'https://moodle.edu.tw/calendar/export_execute.php?userid=1&authtoken=abc',
		color: 'red',
		enabled: true,
		syncIntervalMinutes: 60,
		importDeadlinesAsTasks: true,
	};

	it('parses Moodle CATEGORIES and classifies deadline vs non-deadline events accurately', () => {
		const events = parseIcsFeed(SAMPLE_MOODLE_ICS, moodleSource);
		expect(events).toHaveLength(3);

		const hw = events.find((e) => e.uid === '1001@moodle.edu.tw');
		const zhQuiz = events.find((e) => e.uid === '1002@moodle.edu.tw');
		const lecture = events.find((e) => e.uid === '1003@moodle.edu.tw');

		expect(hw).toMatchObject({
			title: 'Homework 1 is due',
			date: '2026-12-10',
			startTime: '23:55',
			categories: ['CS101'],
			isDeadline: true,
		});
		expect(zhQuiz).toMatchObject({
			title: '期中測驗 截止',
			date: '2026-12-12',
			categories: ['演算法'],
			isDeadline: true,
		});
		expect(lecture).toMatchObject({
			title: 'Weekly Live Lecture',
			date: '2026-12-11',
			startTime: '10:00',
			endTime: '12:00',
			isDeadline: false,
		});
		expect(
			isMoodleDeadlineEvent({
				title: 'Project Checkpoint',
				allDay: false,
				startTime: '23:59',
				endTime: '23:59',
			}),
		).toBe(true);
	});

	it('syncs Moodle deadlines into PluginNodeStore as taskMode=deadline and preserves done status on re-sync', async () => {
		const store = new PluginNodeStore(createMemoryStorage(), '.obsidian/plugins/gridline', '0.8.0');
		await store.load();

		const events = parseIcsFeed(SAMPLE_MOODLE_ICS, moodleSource);
		const firstSync = store.syncExternalDeadlineEvents(moodleSource, events);

		expect(firstSync).toEqual({
			created: 2,
			updated: 0,
			unchanged: 0,
			totalDeadlines: 2,
		});

		// Should appear in Today's TODOs and Calendar widgets
		const todaySnap = store.getSnapshot({ folders: [], widgetType: 'today' });
		const calSnap = store.getSnapshot({ folders: [], widgetId: 'w-cal-1', widgetType: 'calendar' });
		expect(todaySnap).toHaveLength(2);
		expect(calSnap).toHaveLength(2);

		const hwRec = todaySnap.find((r) => r.properties.externalUid === '1001@moodle.edu.tw')!;
		expect(hwRec.properties).toMatchObject({
			taskMode: 'deadline',
			status: 'todo',
			due: '2026-12-10',
			dueTime: '23:55',
			externalProvider: 'moodle',
			externalSourceId: 'moodle-main',
		});
		expect(hwRec.tags).toEqual(['moodle', 'CS101']);

		// User marks HW1 as done and edits note body
		await store.patchRecord(hwRec.id, { status: 'done' });
		await store.writeNoteBody(hwRec.id, 'Already submitted on Moodle!');

		// Re-sync with an extended due date for HW1 and unchanged quiz
		const updatedEvents = events.map((ev) =>
			ev.uid === '1001@moodle.edu.tw' ? { ...ev, date: '2026-12-14' } : ev,
		);
		const secondSync = store.syncExternalDeadlineEvents(moodleSource, updatedEvents);
		expect(secondSync).toEqual({
			created: 0,
			updated: 1,
			unchanged: 1,
			totalDeadlines: 2,
		});

		const after = store.getSnapshot({ folders: [], widgetType: 'today' });
		const hwAfter = after.find((r) => r.id === hwRec.id)!;
		expect(hwAfter.properties.due).toBe('2026-12-14');
		expect(hwAfter.properties.status).toBe('done'); // preserved!
		expect(hwAfter.properties.taskMode).toBe('deadline');
		expect(await store.readNoteBody(hwRec.id)).toBe('Already submitted on Moodle!');

		store.dispose();
	});
});
