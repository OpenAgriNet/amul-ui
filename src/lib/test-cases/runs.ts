import { TestCaseApiError, testCaseRequest } from "./api";
import type { TestCaseRole } from "./types";

// Results of the weekly golden-set runs (amul-oan-api /api/evals/, read-only). A run
// replays every case on dev and the judges score each case's last reply. A run's rows
// come in one answer, so the screen filters them here; a case's turns load when opened.

export type JudgeVerdict = { score: number; reason: string };

export type RunSummary = { name: string; createdAt: string };

// A case in a run. Missing text is "".
export type RunRow = {
	id: string;
	short: string;
	category: string;
	tester: string;
	language: string;
	persona: string;
	description: string;
	judges: Record<string, JudgeVerdict>;
};

export type RunDetail = {
	cases: RunRow[];
	// Each judge's mean over the cases it scored, by judge id.
	means: Record<string, { mean: number; scored: number }>;
};

export type RunTool = { name: string; status: string; input: string; output: string };

// One farmer turn of a case as the run replayed it. reply is null when no trace of the
// run asked this question.
export type RunTurn = {
	n: number;
	question: string;
	reference: string | null;
	reply: string | null;
	tools: RunTool[];
};

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const record = (value: unknown): Record<string, unknown> =>
	value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
const items = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function toJudges(value: unknown): Record<string, JudgeVerdict> {
	const judges: Record<string, JudgeVerdict> = {};
	for (const [judge, raw] of Object.entries(record(value))) {
		const verdict = record(raw);
		if (typeof verdict.score !== "number") continue;
		judges[judge] = { score: verdict.score, reason: text(verdict.reason) };
	}
	return judges;
}

// A case edited since the run that Langfuse has no copy of from then: the server sends no text of
// today's for it, and says so with this status.
const NO_RUN_COPY = "Edited since this run, and Langfuse has no copy of it from then.";

export function toRunRow(value: unknown): RunRow {
	const row = record(value);
	return {
		id: text(row.id),
		short: text(row.short),
		category: text(row.category),
		tester: text(row.tester),
		language: text(row.language),
		persona: text(row.persona),
		description: row.status === "NO_RUN_COPY" ? NO_RUN_COPY : text(row.description),
		judges: toJudges(row.judges)
	};
}

function toTurn(value: unknown): RunTurn {
	const turn = record(value);
	return {
		n: typeof turn.n === "number" ? turn.n : 0,
		question: text(turn.question),
		reference: typeof turn.reference === "string" ? turn.reference : null,
		reply: typeof turn.reply === "string" ? turn.reply : null,
		tools: items(turn.tools).map((raw) => {
			const tool = record(raw);
			return {
				name: text(tool.name),
				status: text(tool.status),
				input: text(tool.input),
				output: text(tool.output)
			};
		})
	};
}

// Run names and case ids go in the path, so they are encoded; the trailing slash avoids a redirect.
const runPath = (run: string) => `/api/evals/runs/${encodeURIComponent(run)}/`;

// The test-case messages speak of storing a test case, so these routes give their own for the
// statuses they mean something else by (a 404 here is about runs, not test cases being off; a
// 503 is a read that failed, for instance when Langfuse can't give a run's cases as they were).
const READ_FAILED = "Run results can't be read right now. Try again in a moment.";

async function evalRequest<T>(
	path: string,
	messages: Record<number, string>,
	body?: unknown
): Promise<T> {
	try {
		return await testCaseRequest<T>(path, body);
	} catch (error) {
		const message =
			error instanceof TestCaseApiError
				? (messages[error.status] ?? (error.status === 503 ? READ_FAILED : undefined))
				: undefined;
		if (error instanceof TestCaseApiError && message)
			throw new TestCaseApiError(error.status, message);
		throw error;
	}
}

export async function fetchRuns(): Promise<RunSummary[]> {
	const { runs } = await evalRequest<{ runs?: unknown }>("/api/evals/runs/", {
		404: "Run results are not on this server yet."
	});
	return items(runs).map((raw) => {
		const run = record(raw);
		return { name: text(run.name), createdAt: text(run.created_at) };
	});
}

export async function fetchRun(run: string): Promise<RunDetail> {
	const body = record(
		await evalRequest<unknown>(runPath(run), { 404: "This run is not on the server." })
	);
	const means: RunDetail["means"] = {};
	for (const [judge, raw] of Object.entries(record(record(body.summary).judges))) {
		const mean = record(raw);
		if (typeof mean.mean === "number") {
			means[judge] = { mean: mean.mean, scored: typeof mean.scored === "number" ? mean.scored : 0 };
		}
	}
	return { cases: items(body.cases).map(toRunRow), means };
}

export async function fetchRunCase(run: string, caseId: string): Promise<RunTurn[]> {
	const path = `${runPath(run)}cases/${encodeURIComponent(caseId)}/`;
	const body = record(
		await evalRequest<unknown>(path, { 404: "This case is not in the run.", 409: NO_RUN_COPY })
	);
	return items(body.turns).map(toTurn);
}

export type JudgeOption = { id: string; version: number | null };

// A judge's verdict in a test run. score is "1" to "5", "not_applicable" or
// "insufficient_evidence", or null when the judge didn't answer in its format.
export type TestVerdict = { score: string | null; reason: string; promptVersion: number | null };

export async function fetchJudges(): Promise<JudgeOption[]> {
	const { judges } = await evalRequest<{ judges?: unknown }>("/api/evals/judges/", {
		404: "Judges are not on this server yet."
	});
	return items(judges)
		.map((raw) => {
			const judge = record(raw);
			return {
				id: text(judge.id),
				version: typeof judge.version === "number" ? judge.version : null
			};
		})
		.filter((judge) => judge.id);
}

const JUDGE_MESSAGES: Record<number, string> = {
	404: "This judge or case is not on the server.",
	409: NO_RUN_COPY,
	429: "Too many judge calls this hour. Try again later.",
	503: "The judge did not answer. Try again."
};

function toVerdict(value: unknown): TestVerdict {
	const body = record(value);
	return {
		score: typeof body.score === "string" ? body.score : null,
		reason: text(body.reason),
		promptVersion: typeof body.prompt_version === "number" ? body.prompt_version : null
	};
}

// One judge on one case of a run, with the judge's latest prompt. The server saves nothing.
export async function testJudge(run: string, caseId: string, judge: string): Promise<TestVerdict> {
	const path = `${runPath(run)}cases/${encodeURIComponent(caseId)}/judge/`;
	return toVerdict(await evalRequest<unknown>(path, JUDGE_MESSAGES, { judge }));
}

// One judge on a conversation it is given, like a draft being written: its answers are judged
// as the bot's replies. The server saves nothing.
export async function judgeConversation(
	judge: string,
	turns: Array<{ role: TestCaseRole; content: string }>,
	language: string,
	persona: string
): Promise<TestVerdict> {
	const messages = {
		...JUDGE_MESSAGES,
		400: "The judge can't read this conversation: it needs a question and an answer, and at most 40,000 characters."
	};
	return toVerdict(
		await evalRequest<unknown>("/api/evals/judge/", messages, { judge, turns, language, persona })
	);
}

export type TestResult = TestVerdict | { error: string };

// A test run: the judge on each case, a few at a time. It stops early when shouldStop says so
// or when the server's hourly cap is reached (the cases left get no result).
export async function testJudgeOnCases(
	run: string,
	caseIds: string[],
	judge: string,
	// eslint-disable-next-line no-unused-vars
	onResult: (caseId: string, result: TestResult) => void,
	shouldStop: () => boolean,
	parallel = 4
): Promise<void> {
	let next = 0;
	let capped = false;
	const worker = async () => {
		while (next < caseIds.length && !capped && !shouldStop()) {
			const caseId = caseIds[next++] as string;
			try {
				onResult(caseId, await testJudge(run, caseId, judge));
			} catch (error) {
				if (error instanceof TestCaseApiError && error.status === 429) capped = true;
				onResult(caseId, {
					error: error instanceof Error ? error.message : "The judge did not answer."
				});
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(parallel, caseIds.length) }, worker));
}

// A judge id as a column title: user_sentiment -> "User sentiment".
export function judgeLabel(judge: string): string {
	const words = judge.replace(/_/g, " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

// "" means no filter on that column.
export type RunFilters = {
	// Searches the case's description and its short id.
	q: string;
	category: string;
	tester: string;
	language: string;
	persona: string;
	// With a judge picked, rows are sorted by its score, lowest first, and maxScore keeps
	// only the cases it scored at or below that. Cases it didn't score are left out.
	judge: string;
	maxScore: string;
};

export const EMPTY_RUN_FILTERS: RunFilters = {
	q: "",
	category: "",
	tester: "",
	language: "",
	persona: "",
	judge: "",
	maxScore: ""
};

export function filterRunRows(rows: RunRow[], filters: RunFilters): RunRow[] {
	const q = filters.q.trim().toLowerCase();
	const max = filters.maxScore ? Number(filters.maxScore) : Infinity;
	const shown = rows.filter((row) => {
		const verdict = filters.judge ? row.judges[filters.judge] : undefined;
		return (
			(!filters.category || row.category === filters.category) &&
			(!filters.tester || row.tester === filters.tester) &&
			(!filters.language || row.language === filters.language) &&
			(!filters.persona || row.persona === filters.persona) &&
			(!filters.judge || (verdict !== undefined && verdict.score <= max)) &&
			(!q || row.description.toLowerCase().includes(q) || row.short.toLowerCase().includes(q))
		);
	});
	if (!filters.judge) return shown;
	const score = (row: RunRow) => row.judges[filters.judge]?.score ?? Infinity;
	return [...shown].sort((a, b) => score(a) - score(b));
}

// A test run's tally over the rows it has a result for. savedMean is the judge's saved mean on
// the same cases, so the two compare; a case is "changed" when both are numbers and differ.
export function testSummary(rows: RunRow[], judge: string, results: Record<string, TestResult>) {
	const tested: number[] = [];
	const saved: number[] = [];
	let done = 0;
	let changed = 0;
	let unsaved = 0;
	let notScored = 0;
	let failed = 0;
	for (const row of rows) {
		const result = results[row.id];
		if (!result) continue;
		done++;
		if ("error" in result || result.score === null) {
			failed++;
			continue;
		}
		const score = Number(result.score);
		if (Number.isNaN(score)) {
			notScored++;
			continue;
		}
		// Both means take only the cases with a saved score too, so they compare like for like.
		const before = row.judges[judge]?.score;
		if (before === undefined) {
			unsaved++;
			continue;
		}
		tested.push(score);
		saved.push(before);
		if (before !== score) changed++;
	}
	const mean = (values: number[]) =>
		values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
	return { done, mean: mean(tested), savedMean: mean(saved), changed, unsaved, notScored, failed };
}
