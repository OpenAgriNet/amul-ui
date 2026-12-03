import { TestCaseApiError, testCaseRequest } from "./api";
import type { DatasetRow } from "./dataset";
import { activeTurns, createTurn } from "./draft";
import { OTHER_TAG_VALUE } from "./taxonomy";
import type { TestCaseDraft } from "./types";

// Editing, archiving and restoring a case of the dataset (amul-oan-api PUT /api/test-cases/{id}/,
// POST .../archive/ and .../restore/). Any tester can, and the server notes who and when. The
// text comes from the masked list: the server puts the hidden numbers and codes back, so a
// ******1234 or [code] left in place stays the number or code it was.

export type CaseEdit = {
	draft: TestCaseDraft;
	// For each turn that came from the case, its place in the stored case.
	from: Record<string, number>;
};

// A case as a draft the Write tab's editors can change. It is edited as a written case, so
// turns can be changed, added and removed.
export function editFromRow(row: DatasetRow): CaseEdit {
	const from: Record<string, number> = {};
	const turns = row.turns.map((turn) => {
		const created = createTurn(turn.role, turn.content);
		from[created.id] = turn.index;
		return created;
	});
	return {
		draft: {
			source: "manual",
			turns,
			description: row.description,
			caseTypes: row.caseTypes,
			tags: row.tags,
			otherTopic: row.otherTopic,
			language: row.language || undefined,
			persona: row.persona === "doctor" || row.persona === "farmer" ? row.persona : undefined
		},
		from
	};
}

export type EditBody = {
	by: string;
	base: string;
	description: string;
	case_types: string[];
	tags: string[];
	other_topic: string;
	language?: string;
	persona?: string;
	turns: Array<{ role: string; content: string; from?: number }>;
};

// What PUT sends. base is the case's updatedAt when the edit began. Language and persona go
// only when changed, so a case that had none keeps none.
export function editBody(edit: CaseEdit, row: DatasetRow, by: string, base: string): EditBody {
	const { draft, from } = edit;
	return {
		by,
		base,
		description: draft.description.trim(),
		case_types: draft.caseTypes,
		tags: draft.tags,
		other_topic: draft.tags.includes(OTHER_TAG_VALUE) ? draft.otherTopic.trim() : "",
		...(draft.language && draft.language !== row.language ? { language: draft.language } : {}),
		...(draft.persona && draft.persona !== row.persona ? { persona: draft.persona } : {}),
		turns: activeTurns(draft).map((turn) => ({
			role: turn.role,
			content: turn.content.trim(),
			...(from[turn.id] !== undefined ? { from: from[turn.id] } : {})
		}))
	};
}

const casePath = (id: string) => `/api/test-cases/${encodeURIComponent(id)}/`;

const MESSAGES: Record<number, string> = {
	404: "This test case is not on the server, or editing is not switched on there yet.",
	409: "This test case changed since you opened it. Copy your changes, then press Refresh: the latest copy opens here to edit again."
};

// The test-case messages speak of storing a new case, so these calls give their own for the
// statuses they mean something else by. A 422 keeps the server's message: it says what to fix.
async function caseRequest(path: string, body: unknown, method?: "PUT"): Promise<void> {
	try {
		await testCaseRequest<unknown>(path, body, method);
	} catch (error) {
		const message = error instanceof TestCaseApiError ? MESSAGES[error.status] : undefined;
		if (error instanceof TestCaseApiError && message) {
			throw new TestCaseApiError(error.status, message, error.fieldErrors);
		}
		throw error;
	}
}

export function saveEdit(id: string, body: EditBody): Promise<void> {
	return caseRequest(casePath(id), body, "PUT");
}

// Takes the case off the list. Nothing is deleted: restoreCase puts it back.
export function archiveCase(id: string, by: string): Promise<void> {
	return caseRequest(`${casePath(id)}archive/`, { by });
}

export function restoreCase(id: string, by: string): Promise<void> {
	return caseRequest(`${casePath(id)}restore/`, { by });
}
