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
	fetchJudges,
	fetchRun,
	fetchRunCase,
	fetchRuns,
	filterRunRows,
	judgeConversation,
	judgeLabel,
	testJudgeOnCases,
	testSummary,
	toRunRow,
	type TestResult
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

	it("says run results are missing on a 404, or unreadable on a 503, not that test cases are off", async () => {
		const answer = (status: number) =>
			vi.stubGlobal(
				"fetch",
				vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({ detail: "x" }) })
			);
		answer(404);
		await expect(fetchRuns()).rejects.toThrow("Run results are not on this server yet.");
		answer(503);
		await expect(fetchRunCase("run 1", "c")).rejects.toThrow(
			"Run results can't be read right now."
		);
		// A case edited since the run with no copy from then: the row and the case say so.
		answer(409);
		await expect(fetchRunCase("run 1", "c")).rejects.toThrow(
			"Langfuse has no copy of it from then"
		);
		expect(toRunRow({ id: "c", status: "NO_RUN_COPY", judges: {} }).description).toMatch(
			/^Edited since this run/
		);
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

	it("test-runs a judge on each case, stops at the hourly cap, and tallies the verdicts", async () => {
		reply({ judges: [{ id: "brevity", version: 3 }, { id: "" }] });
		await expect(fetchJudges()).resolves.toEqual([{ id: "brevity", version: 3 }]);
		expect(calledUrl()).toMatch(/\/api\/evals\/judges\/$/);

		const answers: Record<string, { status: number; body: unknown }> = {
			a: { status: 200, body: { score: "2", reason: "missed it", prompt_version: 3 } },
			b: {
				status: 200,
				body: { score: "not_applicable", reason: "out of scope", prompt_version: 3 }
			},
			c: { status: 429, body: { detail: "Too many judge calls this hour." } }
		};
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string) => {
				const id = /cases\/([^/]+)\/judge\/$/.exec(url)?.[1] ?? "";
				const { status, body } = answers[id] ?? {
					status: 200,
					body: { score: "5", reason: "", prompt_version: 3 }
				};
				return { ok: status < 400, status, json: async () => body };
			})
		);
		const results: Record<string, TestResult> = {};
		// One at a time, so the cap stops the cases after c.
		await testJudgeOnCases(
			"run 1",
			["a", "b", "c", "d"],
			"brevity",
			(id, r) => (results[id] = r),
			() => false,
			1
		);
		const [url, init] = vi.mocked(fetch).mock.calls[0] ?? [];
		expect(String(url)).toMatch(/\/api\/evals\/runs\/run%201\/cases\/a\/judge\/$/);
		expect(init?.method).toBe("POST");
		expect(JSON.parse(String(init?.body))).toEqual({ judge: "brevity" });
		expect(results).toEqual({
			a: { score: "2", reason: "missed it", promptVersion: 3 },
			b: { score: "not_applicable", reason: "out of scope", promptVersion: 3 },
			c: { error: "Too many judge calls this hour. Try again later." }
		});
		// d has no saved score, so the means leave it out and compare the same cases.
		const tally = testSummary(
			[row("a", "", { brevity: 4 }), row("b", "", {}), row("c", "", {}), row("d", "", {})].map(
				(r, i) => ({ ...r, id: "abcd"[i] as string })
			),
			"brevity",
			{ ...results, d: { score: "5", reason: "", promptVersion: 3 } }
		);
		expect(tally).toEqual({
			done: 4,
			mean: 2,
			savedMean: 4,
			changed: 1,
			unsaved: 1,
			notScored: 1,
			failed: 1
		});

		// Stop: nothing more is asked once it says so.
		vi.mocked(fetch).mockClear();
		await testJudgeOnCases(
			"run 1",
			["d", "e"],
			"brevity",
			() => {},
			() => true
		);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("judges a conversation it is given and says why it can't read one", async () => {
		reply({ judge: "brevity", score: "2", reason: "Gives no amount.", prompt_version: 3 });
		const turns = [
			{ role: "user" as const, content: "Fee?" },
			{ role: "assistant" as const, content: "Ask your society." }
		];
		await expect(judgeConversation("brevity", turns, "gu", "farmer")).resolves.toEqual({
			score: "2",
			reason: "Gives no amount.",
			promptVersion: 3
		});
		expect(calledUrl()).toMatch(/\/api\/evals\/judge\/$/);
		const init = vi.mocked(fetch).mock.calls[0]?.[1];
		expect(init?.method).toBe("POST");
		expect(JSON.parse(String(init?.body))).toEqual({
			judge: "brevity",
			turns,
			language: "gu",
			persona: "farmer"
		});
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ detail: "x" }) })
		);
		await expect(judgeConversation("brevity", turns, "gu", "farmer")).rejects.toThrow(
			/needs a question and an answer/
		);
	});
});
