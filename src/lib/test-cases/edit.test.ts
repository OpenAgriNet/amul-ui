import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestCaseApiError } from "./api";
import { toRow } from "./dataset";
import { validateDraft } from "./draft";
import { archiveCase, editBody, editFromRow, restoreCase, saveEdit } from "./edit";

// api-service reads the saved token as soon as it is imported.
const storage = vi.hoisted(() => {
	const stub = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
	vi.stubGlobal("localStorage", stub);
	return stub;
});

const reply = (status: number, body: unknown) =>
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
	);

// A chat case as the list gives it: masked, with a turn that has no role, and answers in a row.
const row = toRow({
	id: "case/1",
	updated_at: "2026-12-02T10:00:00+00:00",
	input: {
		source: "chat",
		language: "gu",
		description: "Farmer on ******3210 asks about the fee.",
		tags: ["vet_office"],
		turns: [
			{ role: "user", content: "Fee?" },
			{ content: "no role" } as never,
			{ role: "assistant", content: "Call ******3210." },
			{ role: "assistant", content: "Rs 100." }
		]
	},
	metadata: { history: [{ action: "edited", by: "yash", at: "2026-12-01T09:00:00+00:00" }] }
});

describe("editing a case", () => {
	beforeEach(() => vi.stubGlobal("localStorage", storage));
	afterEach(() => vi.unstubAllGlobals());

	it("reads where each turn sits in the stored case, when it was written and the last change", () => {
		expect(row.turns.map((turn) => turn.index)).toEqual([0, 2, 3]);
		expect(row.updatedAt).toBe("2026-12-02T10:00:00+00:00");
		expect(row.lastChange).toEqual({
			action: "edited",
			by: "yash",
			at: "2026-12-01T09:00:00+00:00"
		});
		expect(toRow({ id: "new" }).lastChange).toBeNull();
	});

	it("sends each kept turn with its place, new turns without, and language only when changed", () => {
		const edit = editFromRow(row);
		const [question, first] = edit.draft.turns;
		const draft = {
			...edit.draft,
			description: "Farmer on ******3210 asks about the visit fee.",
			turns: [
				question!,
				{ ...first!, content: "Call ******3210 first. " },
				{ id: "n1", role: "user" as const, content: "And at night?" },
				{ id: "n2", role: "assistant" as const, content: "Rs 300." }
			]
		};
		const body = editBody({ ...edit, draft }, row, "suraj", row.updatedAt);
		expect(body).toEqual({
			by: "suraj",
			base: "2026-12-02T10:00:00+00:00",
			description: "Farmer on ******3210 asks about the visit fee.",
			case_types: [],
			tags: ["vet_office"],
			other_topic: "",
			turns: [
				{ role: "user", content: "Fee?", from: 0 },
				{ role: "assistant", content: "Call ******3210 first.", from: 2 },
				{ role: "user", content: "And at night?" },
				{ role: "assistant", content: "Rs 300." }
			]
		});
		expect(
			editBody({ ...edit, draft: { ...draft, language: "en" } }, row, "suraj", "b").language
		).toBe("en");
	});

	it("allows answers in a row only where the case already came from a chat", () => {
		const { draft } = editFromRow(row);
		const rule = (issues: { message: string }[]) =>
			issues.some((issue) => issue.message.startsWith("Two answers in a row"));
		expect(rule(validateDraft(draft))).toBe(true);
		expect(rule(validateDraft(draft, { answersInARow: true }))).toBe(false);
	});

	it("puts an edit, archives and restores at the case's own path", async () => {
		reply(200, { id: "case/1", status: "edited" });
		await saveEdit("case/1", editBody(editFromRow(row), row, "suraj", row.updatedAt));
		const [url, init] = vi.mocked(fetch).mock.calls[0] ?? [];
		expect(String(url)).toMatch(/\/api\/test-cases\/case%2F1\/$/);
		expect(init?.method).toBe("PUT");
		reply(200, { id: "case/1", status: "archived" });
		await archiveCase("case/1", "aayush");
		expect(String(vi.mocked(fetch).mock.calls[0]?.[0])).toMatch(
			/\/api\/test-cases\/case%2F1\/archive\/$/
		);
		expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body))).toEqual({ by: "aayush" });
		reply(200, { id: "case/1", status: "restored" });
		await restoreCase("case/1", "aayush");
		expect(String(vi.mocked(fetch).mock.calls[0]?.[0])).toMatch(/\/restore\/$/);
	});

	it("says when the case changed meanwhile, and keeps the server's word on what to fix", async () => {
		reply(409, { status: "error", detail: "Someone changed this test case since you opened it." });
		await expect(archiveCase("x", "suraj")).rejects.toThrow(/changed since you opened it/);
		const loc = ["turns", 1, "content"];
		reply(422, {
			status: "error",
			detail: "Turn 2 has [code]...",
			errors: [{ loc, msg: "Turn 2 has [code]..." }]
		});
		const error = await saveEdit("x", editBody(editFromRow(row), row, "suraj", "b")).catch(
			(e: unknown) => e
		);
		expect(error).toBeInstanceOf(TestCaseApiError);
		expect((error as TestCaseApiError).fieldErrors).toEqual([{ loc, msg: "Turn 2 has [code]..." }]);
	});
});
