import type {
	PropertyPatch,
	PropertyValue,
	RecordItem,
	RecordPatchEntry,
	Transaction,
} from '../contracts/types';

let txSeq = 0;

function cloneValue(val: PropertyValue | undefined): PropertyValue | undefined {
	if (Array.isArray(val)) return [...val];
	return val;
}

export function createPatchEntry(record: RecordItem, patch: PropertyPatch): RecordPatchEntry {
	const forward: PropertyPatch = {};
	const inverse: PropertyPatch = {};
	for (const [key, nextVal] of Object.entries(patch)) {
		const prevVal = record.properties[key];
		forward[key] = cloneValue(nextVal);
		inverse[key] = cloneValue(prevVal);
	}
	return {
		recordId: record.id,
		forward,
		inverse,
	};
}

export function createPatchTransaction(
	record: RecordItem,
	patch: PropertyPatch,
	label: string,
): Transaction {
	return {
		id: `tx-${Date.now()}-${++txSeq}`,
		label,
		timestamp: Date.now(),
		entries: [createPatchEntry(record, patch)],
	};
}

export function createBatchPatchTransaction(
	items: Array<{ record: RecordItem; patch: PropertyPatch }>,
	label: string,
): Transaction {
	return {
		id: `tx-${Date.now()}-${++txSeq}`,
		label,
		timestamp: Date.now(),
		entries: items.map(({ record, patch }) => createPatchEntry(record, patch)),
	};
}

export function applyOverlayToRecord(
	record: RecordItem,
	overlay: PropertyPatch | undefined,
): RecordItem {
	if (!overlay || Object.keys(overlay).length === 0) return record;
	const nextProps: Record<string, PropertyValue> = { ...record.properties };
	for (const [key, val] of Object.entries(overlay)) {
		if (val === undefined) {
			delete nextProps[key];
		} else {
			nextProps[key] = Array.isArray(val) ? [...val] : val;
		}
	}
	return {
		...record,
		properties: nextProps,
	};
}

export function mergePatch(
	base: PropertyPatch | undefined,
	next: PropertyPatch,
): PropertyPatch {
	return {
		...(base ?? {}),
		...next,
	};
}

export class UndoManager {
	private undoStack: Transaction[] = [];
	private redoStack: Transaction[] = [];
	private readonly maxSize: number;

	constructor(maxSize = 50) {
		this.maxSize = maxSize;
	}

	push(tx: Transaction): void {
		if (tx.entries.length === 0) return;
		this.undoStack.push(tx);
		if (this.undoStack.length > this.maxSize) {
			this.undoStack.shift();
		}
		this.redoStack = [];
	}

	popUndo(): Transaction | undefined {
		const tx = this.undoStack.pop();
		if (tx) {
			this.redoStack.push(tx);
		}
		return tx;
	}

	popRedo(): Transaction | undefined {
		const tx = this.redoStack.pop();
		if (tx) {
			this.undoStack.push(tx);
		}
		return tx;
	}

	remapRecordId(oldId: string, newId: string): void {
		const remapList = (list: Transaction[]) => {
			for (const tx of list) {
				for (const entry of tx.entries) {
					if (entry.recordId === oldId) {
						entry.recordId = newId;
					}
				}
			}
		};
		remapList(this.undoStack);
		remapList(this.redoStack);
	}

	clear(): void {
		this.undoStack = [];
		this.redoStack = [];
	}

	get canUndo(): boolean {
		return this.undoStack.length > 0;
	}

	get canRedo(): boolean {
		return this.redoStack.length > 0;
	}

	get peekUndoLabel(): string | undefined {
		return this.undoStack[this.undoStack.length - 1]?.label;
	}

	get peekRedoLabel(): string | undefined {
		return this.redoStack[this.redoStack.length - 1]?.label;
	}
}
