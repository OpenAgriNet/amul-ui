import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FeedbackModal } from "./feedback-modal";

// The real chat store pulls in the API and telemetry clients; only the modal's layout is under test.
vi.mock("@/hooks/store/chat", () => ({ useChatStore: () => undefined }));
vi.mock("@/components/LanguageProvider", () => ({
	useLanguage: () => ({ language: "gu", t: (key: string) => key })
}));
vi.mock("@/lib/audio-utils", () => ({ setupAudioRecording: vi.fn(), stopRecording: vi.fn() }));

// The server renderer has no portals, so record where the modal asks to be mounted and render it inline.
const portal = vi.hoisted(() => ({ target: undefined as unknown }));
vi.mock("react-dom", async (importOriginal) => ({
	...(await importOriginal<typeof import("react-dom")>()),
	createPortal: (children: ReactNode, container: unknown) => {
		portal.target = container;
		return children;
	}
}));

const body = { nodeName: "BODY" };

function render(open: boolean): string {
	return renderToStaticMarkup(
		createElement(FeedbackModal, { open, onClose: () => {}, onSubmit: () => {} })
	);
}

describe("feedback modal", () => {
	afterEach(() => {
		portal.target = undefined;
		vi.unstubAllGlobals();
	});

	// AMUL-125: rendered inside the chat's scroll area, the sheet was boxed in on iPhones and
	// Submit sat under the input bar.
	it("mounts on <body>, outside the chat layout", () => {
		vi.stubGlobal("document", { body });

		const html = render(true);

		expect(portal.target).toBe(body);
		expect(html).toContain("feedback.submit");
	});

	it("caps its height on phones so the buttons stay on screen", () => {
		vi.stubGlobal("document", { body });

		expect(render(true)).toContain("max-h-[85svh]");
	});

	it("renders nothing while closed", () => {
		expect(render(false)).toBe("");
		expect(portal.target).toBeUndefined();
	});
});
