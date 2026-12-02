import { TestCaseApiError, testCaseRequest } from "./api";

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

export function toRunRow(value: unknown): RunRow {
	const row = record(value);
	return {
		id: text(row.id),
		short: text(row.short),
		category: text(row.category),
		tester: text(row.tester),
		language: text(row.language),
		persona: text(row.persona),
		description: text(row.description),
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

// A 404 here is about runs, not about test cases being off, so it gets its own message.
async function evalRequest<T>(path: string, notFound: string): Promise<T> {
	try {
		return await testCaseRequest<T>(path);
	} catch (error) {
		if (error instanceof TestCaseApiError && error.status === 404)
			throw new TestCaseApiError(404, notFound);
		throw error;
	}
}

export async function fetchRuns(): Promise<RunSummary[]> {
	const { runs } = await evalRequest<{ runs?: unknown }>(
		"/api/evals/runs/",
		"Run results are not on this server yet."
	);
	return items(runs).map((raw) => {
		const run = record(raw);
		return { name: text(run.name), createdAt: text(run.created_at) };
	});
}

export async function fetchRun(run: string): Promise<RunDetail> {
	const body = record(await evalRequest<unknown>(runPath(run), "This run is not on the server."));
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
	const body = record(await evalRequest<unknown>(path, "This case is not in the run."));
	return items(body.turns).map(toTurn);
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
