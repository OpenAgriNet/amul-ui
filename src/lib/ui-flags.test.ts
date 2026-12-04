import { afterEach, describe, expect, it, vi } from "vitest";

// The loader caches its request, so each test starts from a fresh module.
async function loadModule() {
	vi.resetModules();
	return import("./ui-flags");
}

describe("ui flags", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("takes the flags the backend sends", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({
				test_case_entry: true,
				doctor_persona_selector: false,
				chat_agui_enabled: true,
				debug_view: true,
				test_case_login: { issuer: "https://keycloak.test/auth/realms/amul", client_id: "amul-test-cases" }
			})
		}));
		const { loadUiFlags, getUiFlags } = await loadModule();
		await loadUiFlags();
		expect(getUiFlags()).toEqual({
			testCaseEntry: true,
			doctorPersonaSelector: false,
			chatAgui: true,
			debugView: true,
			testCaseLogin: { issuer: "https://keycloak.test/auth/realms/amul", clientId: "amul-test-cases" }
		});
	});

	it("keeps AG-UI chat and the debug view off for a backend that does not send them", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ test_case_entry: false, doctor_persona_selector: false }) }));
		const { loadUiFlags, getUiFlags } = await loadModule();
		await loadUiFlags();
		expect(getUiFlags().chatAgui).toBe(false);
		expect(getUiFlags().debugView).toBe(false);
		expect(getUiFlags().testCaseLogin).toBeNull();
	});

	it("stays off when the endpoint is missing", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));
		const { loadUiFlags, getUiFlags } = await loadModule();
		await loadUiFlags();
		expect(getUiFlags()).toEqual({ testCaseEntry: false, doctorPersonaSelector: false, chatAgui: false, debugView: false, testCaseLogin: null });
	});
});
