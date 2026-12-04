import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import enData from "../../../../translations/en.json";
import { createMockChatServer } from "@/lib/agui/testing/fake-backend";

// The "no answer" message (amul-dev 95003df) must not fire for AG-UI replies,
// whose text and controls arrive as events rather than text chunks.

vi.mock("@/lib/agui/transport", () => ({ shouldUseAguiTransport: () => true, aguiApiUrl: () => "" }));
vi.mock("@/lib/telemetry", () => ({
	markServerRequestStart: vi.fn(),
	startTelemetry: vi.fn(async () => {}),
	logQuestionEvent: vi.fn(),
	endTelemetry: vi.fn(),
	logErrorEvent: vi.fn(),
	logFeedbackEvent: vi.fn()
}));
vi.mock("@/lib/api-service", () => ({
	default: {
		getBearerToken: () => "test-token",
		setSessionId: vi.fn(),
		getSuggestions: vi.fn(async () => [{ question: "What next?" }]),
		handleUnauthorized: vi.fn(),
		sendUserQuery: vi.fn(),
		setLocationData: vi.fn(),
		transcribeAudio: vi.fn(),
		blobToBase64: vi.fn()
	}
}));

type Store = typeof import(".").useChatStore;
let store: Store;
const NO_ANSWER = enData.errorMessage;

function sse(events: object[]): Response {
	const body = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
	return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream", "X-Chat-Format": "agui-v1" } });
}

beforeAll(async () => {
	// The store reaches for browser globals at import time; the suite runs in node.
	Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
	const cells = new Map<string, string>();
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		value: {
			getItem: (key: string) => cells.get(key) ?? null,
			setItem: (key: string, value: string) => void cells.set(key, String(value)),
			removeItem: (key: string) => void cells.delete(key),
			clear: () => cells.clear(),
			key: (index: number) => [...cells.keys()][index] ?? null,
			get length() {
				return cells.size;
			}
		}
	});
	({ useChatStore: store } = await import("."));
});

beforeEach(() => {
	vi.unstubAllGlobals();
	store.setState({ messages: [], sessionId: "s1", persona: "farmer", isAssistantTyping: false, toast: null, suggestions: [] });
});

const bodies = () => store.getState().messages.filter((m) => m.role === "assistant").map((m) => ("body" in m ? m.body : ""));

describe("AG-UI replies and the no-answer message", () => {
	it("an AG-UI answer with text and a control is not reported as no answer", async () => {
		const server = createMockChatServer({ chunkDelayMs: 0 });
		vi.stubGlobal("fetch", (url: string, init: RequestInit) => server.fetch(url, init));
		await store.getState().sendText("show my milk", "en");
		expect(bodies().join(" ")).toContain("Which account");
		expect(bodies()).not.toContain(NO_ANSWER);
		expect(store.getState().amulUi.components).toHaveLength(1);
		expect(store.getState().isAssistantTyping).toBe(false);
	});

	it("an AG-UI run that ends with nothing shows the no-answer message", async () => {
		vi.stubGlobal("fetch", async () => sse([{ type: "RUN_STARTED", threadId: "s1", runId: "r" }, { type: "RUN_FINISHED", threadId: "s1", runId: "r" }]));
		await store.getState().sendText("hello", "en");
		expect(bodies()).toEqual([NO_ANSWER]);
	});

	it("an AG-UI run error shows its own toast, not the no-answer message too", async () => {
		const failure = { error: { code: "MILK_UNAVAILABLE", message: "x", retryable: true } };
		vi.stubGlobal("fetch", async () =>
			sse([
				{ type: "RUN_STARTED", threadId: "s1", runId: "r" },
				{ type: "CUSTOM", name: "amul.ui_error", value: failure },
				{ type: "RUN_ERROR", code: "MILK_UNAVAILABLE", message: "x" }
			])
		);
		await store.getState().sendText("show my milk", "en");
		expect(bodies()).not.toContain(NO_ANSWER);
		expect(store.getState().toast?.message).toBe(enData.agui.errors.MILK_UNAVAILABLE);
	});

	it("a refused AG-UI request shows the code's message, not the no-answer message", async () => {
		const body = { error: { code: "SESSION_BUSY", message: "busy", retryable: true } };
		vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status: 409, headers: { "Content-Type": "application/json" } }));
		await store.getState().sendText("show my milk", "en");
		expect(bodies()).not.toContain(NO_ANSWER);
		expect(store.getState().toast?.message).toBe(enData.agui.errors.SESSION_BUSY);
	});
});

describe("AG-UI input_method (AMUL-127)", () => {
	it("the request says how the question was entered", async () => {
		const sent: any[] = [];
		vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
			sent.push(JSON.parse(String(init.body)));
			return sse([{ type: "RUN_STARTED", threadId: "s1", runId: "r" }, { type: "RUN_FINISHED", threadId: "s1", runId: "r" }]);
		});
		await store.getState().sendText("what is FMD?", "en", "faq");
		store.getState().setDraft("hello");
		await store.getState().sendText("hello", "en");
		expect(sent.map((b) => b.forwardedProps.input_method)).toEqual(["faq", "typed"]);
	});
});
