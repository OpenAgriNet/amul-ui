import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// runs.ts reaches api-service, which reads the saved token as soon as it is imported,
// and again on each request.
const storage = vi.hoisted(() => {
	const stub = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
	vi.stubGlobal("localStorage", stub);
	return stub;
});
import {
	EMPTY_RUN_FILTERS,
	fetchRun,
	fetchRunCase,
	fetchRuns,
	filterRunRows,
	judgeLabel,
	toRunRow
} from "./runs";

const reply = (body: unknown) =>
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body })
	);
const calledUrl = () => String(vi.mocked(fetch).mock.calls[0]?.[0]);

const row = (short: string, category: string, scores: Record<string, number>) =>
	toRunRow({
		id: `${short}-0000`,
		short,
		category,
		tester: "suraj",
		language: "gu",
		persona: "farmer",
		description: `Case ${short}`,
		judges: Object.fromEntries(
			Object.entries(scores).map(([judge, score]) => [judge, { score, reason: "r" }])
		)
	});

describe("run results", () => {
	beforeEach(() => vi.stubGlobal("localStorage", storage));
	afterEach(() => vi.unstubAllGlobals());

	it("reads the runs, a run and a case from /api/evals/ with encoded names", async () => {
		reply({ runs: [{ name: "weekly-2026-11-28-884fa0c", created_at: "2026-11-28T10:00:00Z" }] });
		await expect(fetchRuns()).resolves.toEqual([
			{ name: "weekly-2026-11-28-884fa0c", createdAt: "2026-11-28T10:00:00Z" }
		]);
		expect(calledUrl()).toMatch(/\/api\/evals\/runs\/$/);

		reply({
			run: "a b",
			summary: { cases: 1, judges: { brevity: { mean: 4.5, scored: 2 } } },
			cases: [
				{
					id: "c1",
					short: "c1",
					judges: { brevity: { score: 5, reason: "ok", prompt_version: 1 }, odd: {} }
				}
			]
		});
		const run = await fetchRun("a b");
		expect(calledUrl()).toMatch(/\/api\/evals\/runs\/a%20b\/$/);
		expect(run.means).toEqual({ brevity: { mean: 4.5, scored: 2 } });
		// Missing text is "", and a verdict without a score is dropped.
		expect(run.cases[0]).toMatchObject({
			id: "c1",
			category: "",
			judges: { brevity: { score: 5, reason: "ok" } }
		});
		expect(run.cases[0]?.judges.odd).toBeUndefined();

		reply({
			turns: [
				{
					n: 1,
					question: "Q1",
					reference: "R1",
					reply: null,
					trace_id: null,
					tools: [{ name: "search_documents", status: "success" }]
				}
			]
		});
		const turns = await fetchRunCase("a b", "c/1");
		expect(calledUrl()).toMatch(/\/api\/evals\/runs\/a%20b\/cases\/c%2F1\/$/);
		expect(turns).toEqual([
			{
				n: 1,
				question: "Q1",
				reference: "R1",
				reply: null,
				tools: [{ name: "search_documents", status: "success", input: "", output: "" }]
			}
		]);
	});

	it("says run results are missing on a 404, not that test cases are off", async () => {
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockResolvedValue({ ok: false, status: 404, json: async () => ({ detail: "Not Found" }) })
		);
		await expect(fetchRuns()).rejects.toThrow("Run results are not on this server yet.");
	});

	it("filters a run and, with a judge picked, puts its lowest scores first", () => {
		const rows = [
			row("aaa", "milk_collection", { fluency: 4 }),
			row("bbb", "union_schemes", { fluency: 2 }),
			row("ccc", "union_schemes", { brevity: 5 })
		];
		expect(filterRunRows(rows, EMPTY_RUN_FILTERS).map((r) => r.short)).toEqual([
			"aaa",
			"bbb",
			"ccc"
		]);
		expect(
			filterRunRows(rows, { ...EMPTY_RUN_FILTERS, category: "union_schemes" }).map((r) => r.short)
		).toEqual(["bbb", "ccc"]);
		// Cases the judge didn't score are left out.
		expect(
			filterRunRows(rows, { ...EMPTY_RUN_FILTERS, judge: "fluency" }).map((r) => r.short)
		).toEqual(["bbb", "aaa"]);
		expect(
			filterRunRows(rows, { ...EMPTY_RUN_FILTERS, judge: "fluency", maxScore: "3" }).map(
				(r) => r.short
			)
		).toEqual(["bbb"]);
		expect(
			filterRunRows(rows, { ...EMPTY_RUN_FILTERS, q: "CASE CCC" }).map((r) => r.short)
		).toEqual(["ccc"]);
		expect(judgeLabel("user_sentiment")).toBe("User sentiment");
	});
});
