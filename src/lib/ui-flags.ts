import { create } from "zustand";
import { environment } from "@/lib/config/environment";

export type UiFlags = {
	testCaseEntry: boolean;
	doctorPersonaSelector: boolean;
	// #593: the backend answers web chat with AG-UI events. Off until the backend says so.
	chatAgui: boolean;
	// The per-message Debug panel (dev and previews with the debug view on).
	debugView: boolean;
	// Where the test-case screen signs testers in (a Keycloak realm and its public client).
	testCaseLogin: { issuer: string; clientId: string } | null;
};

const FLAGS_TIMEOUT_MS = 3000;

// Off until the backend says otherwise.
export const useUiFlags = create<UiFlags>(() => ({
	testCaseEntry: false,
	doctorPersonaSelector: false,
	chatAgui: false,
	debugView: false,
	testCaseLogin: null
}));

export const getUiFlags = (): UiFlags => useUiFlags.getState();

let loading: Promise<UiFlags> | null = null;

// GET /api/ui-flags/: public, no token, so the clipboard icon is known before login.
// A failed request leaves everything off and is forgotten, so the next call (the next
// visit to the chat or to /test-cases) tries again instead of waiting for a reload.
export function loadUiFlags(): Promise<UiFlags> {
	loading ??= (async () => {
		try {
			const response = await fetch(`${environment.apiUrl}/api/ui-flags/`, { signal: AbortSignal.timeout(FLAGS_TIMEOUT_MS) });
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const { test_case_entry, doctor_persona_selector, chat_agui_enabled, debug_view, test_case_login } = (await response.json()) as Record<string, unknown>;
			const login = (test_case_login ?? {}) as Record<string, unknown>;
			useUiFlags.setState({
				testCaseEntry: test_case_entry === true,
				doctorPersonaSelector: doctor_persona_selector === true,
				chatAgui: chat_agui_enabled === true,
				debugView: debug_view === true,
				testCaseLogin:
					typeof login.issuer === "string" && typeof login.client_id === "string"
						? { issuer: login.issuer, clientId: login.client_id }
						: null
			});
		} catch (error) {
			console.warn("UI flags unavailable, leaving the flagged features off", error);
			loading = null;
		}
		return getUiFlags();
	})();
	return loading;
}
