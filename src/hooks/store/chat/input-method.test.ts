// AMUL-127: the chat request says how the farmer entered the question, and the
// feedback names the turn it rates, for the daily chat export's columns.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	sendUserQuery: vi.fn(),
	logFeedbackEvent: vi.fn(),
	transcribeAudio: vi.fn(),
}));

vi.mock("@/lib/api-service", () => ({
	default: {
		sendUserQuery: mocks.sendUserQuery,
		setSessionId: vi.fn(),
		setLocationData: vi.fn(),
		getSuggestions: vi.fn(async () => []),
		blobToBase64: vi.fn(async () => "YXVkaW8="),
		transcribeAudio: mocks.transcribeAudio,
	},
}));
vi.mock("@/lib/telemetry", () => ({
	startTelemetry: vi.fn(async () => {}),
	endTelemetry: vi.fn(),
	logQuestionEvent: vi.fn(),
	logErrorEvent: vi.fn(),
	markServerRequestStart: vi.fn(),
	logFeedbackEvent: mocks.logFeedbackEvent,
}));
vi.mock("@/hooks/store/auth", () => ({ useAuthStore: { getState: () => ({ user: null }) } }));

import { useChatStore } from ".";

const TRACE_ID = "0123456789abcdef0123456789abcdef";

// sendUserQuery(msg, session, source, target, onStreamData, persona, onTraceId, inputMethod)
function answer() {
	mocks.sendUserQuery.mockImplementation(async (_msg, _sid, _src, _tgt, onStreamData, _persona, onTraceId) => {
		onTraceId?.(TRACE_ID);
		onStreamData?.("જવાબ");
		return { response: "જવાબ", status: "success" };
	});
}

const lastInputMethod = () => mocks.sendUserQuery.mock.calls.at(-1)?.[7];

describe("the chat request's input_method", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		answer();
		useChatStore.getState().clearChat();
		useChatStore.setState({ sessionId: "s1", persona: "doctor" });
	});

	it("is typed for the composer's own text", async () => {
		useChatStore.getState().setDraft("ગાયને તાવ છે");
		await useChatStore.getState().sendText("ગાયને તાવ છે", "gu");
		expect(lastInputMethod()).toBe("typed");
	});

	it("is speech_to_text for a transcription, edited or not, until the draft is emptied", async () => {
		mocks.transcribeAudio.mockResolvedValue({ text: "ગાયને તાવ છે" });
		await useChatStore.getState().sendAudio(new Blob(["a"]), "s1", "gu");
		useChatStore.getState().setDraft("ગાયને તાવ છે?");
		await useChatStore.getState().sendText(useChatStore.getState().draft, "gu");
		expect(lastInputMethod()).toBe("speech_to_text");

		// The next question is typed: sending emptied the draft.
		useChatStore.getState().setDraft("ભેંસ");
		await useChatStore.getState().sendText("ભેંસ", "gu");
		expect(lastInputMethod()).toBe("typed");

		// A transcription the farmer cleared and typed over is typed.
		await useChatStore.getState().sendAudio(new Blob(["a"]), "s1", "gu");
		useChatStore.getState().setDraft("");
		useChatStore.getState().setDraft("દૂધ");
		await useChatStore.getState().sendText("દૂધ", "gu");
		expect(lastInputMethod()).toBe("typed");
	});

	it("names a home question, an FAQ and a suggestion", async () => {
		useChatStore.setState({
			quickActions: [{ id: "1", title: "q", description: "", icon: "cow", prompt: "પશુ માહિતી", kind: "ask" }],
		});
		useChatStore.getState().sendQuickAction("1", "gu");
		await vi.waitFor(() => expect(lastInputMethod()).toBe("home_question"));

		await useChatStore.getState().sendText("એફએક્યુ", "gu", "faq");
		expect(lastInputMethod()).toBe("faq");

		useChatStore.getState().sendQuickReply("સૂચન", "gu");
		await vi.waitFor(() => expect(lastInputMethod()).toBe("suggestion"));
	});
});

describe("feedback", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		answer();
		useChatStore.getState().clearChat();
		useChatStore.setState({ sessionId: "s1", persona: "doctor" });
	});

	it("names the turn it rates by the answer's trace id", async () => {
		await useChatStore.getState().sendText("ગાયને તાવ છે", "gu");
		const reply = useChatStore.getState().messages.find((m) => m.role === "assistant");
		expect(reply).toBeDefined();

		await useChatStore.getState().submitMessageFeedback(reply!.id, false, "Wrong answer");

		expect(mocks.logFeedbackEvent).toHaveBeenCalledTimes(1);
		const args = mocks.logFeedbackEvent.mock.calls[0] ?? [];
		expect(args[3]).toBe("dislike");
		expect(args.at(-1)).toBe(TRACE_ID);
	});
});
