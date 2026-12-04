import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ISSUER = "https://keycloak.test/auth/realms/amul";
const jwt = (claims: object) =>
	["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");
const tokens = (name: string, username = name.toLowerCase(), expiresIn = 300) => ({
	access_token: jwt({ given_name: name, preferred_username: username }),
	refresh_token: `refresh-${name}`,
	expires_in: expiresIn
});
const reply = (status: number, body: unknown) =>
	vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body });
const sentForm = (call = 0) =>
	Object.fromEntries(new URLSearchParams(String(vi.mocked(fetch).mock.calls[call]?.[1]?.body)));
const sha256 = async (text: string) =>
	Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString(
		"base64url"
	);

// Each test starts signed out, with the flags naming the realm.
async function loadModule() {
	vi.resetModules();
	const { useUiFlags } = await import("@/lib/ui-flags");
	useUiFlags.setState({ testCaseLogin: { issuer: ISSUER, clientId: "amul-test-cases" } });
	return import("./sign-in");
}

describe("tester sign-in", () => {
	const popup = { location: { href: "" }, closed: false, close: vi.fn() };
	let saved: Map<string, string>;

	beforeEach(() => {
		saved = new Map();
		popup.location.href = "";
		popup.closed = false;
		vi.stubGlobal("sessionStorage", {
			getItem: (key: string) => saved.get(key) ?? null,
			setItem: (key: string, value: string) => saved.set(key, value),
			removeItem: (key: string) => saved.delete(key)
		});
		vi.stubGlobal("window", {
			open: vi.fn(() => popup),
			location: { origin: "http://localhost:3000" }
		});
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("signs in through a window with PKCE and files the tester under the username", async () => {
		const { signIn, testerToken, useTester } = await loadModule();
		vi.stubGlobal("fetch", reply(200, tokens("Suraj", "schahar")));
		const signedIn = signIn();
		await vi.waitFor(() => expect(popup.location.href).toContain(ISSUER));
		const asked = new URL(popup.location.href);
		expect(asked.pathname).toBe("/auth/realms/amul/protocol/openid-connect/auth");
		expect(Object.fromEntries(asked.searchParams)).toMatchObject({
			client_id: "amul-test-cases",
			redirect_uri: "http://localhost:3000/test-cases-signed-in.html",
			response_type: "code",
			code_challenge_method: "S256"
		});
		// The window's answer counts only with this sign-in's state.
		const channel = new BroadcastChannel("test-case-sign-in");
		channel.postMessage("?state=other&code=wrong");
		channel.postMessage(`?state=${asked.searchParams.get("state")}&code=right`);
		await signedIn;
		channel.close();
		const form = sentForm();
		expect(form).toMatchObject({
			grant_type: "authorization_code",
			code: "right",
			client_id: "amul-test-cases"
		});
		expect(await sha256(form.code_verifier ?? "")).toBe(asked.searchParams.get("code_challenge"));
		// Filed under the username, shown by the first name.
		expect(useTester.getState().tester).toEqual({ id: "schahar", name: "Suraj" });
		expect(await testerToken()).toBe(tokens("Suraj", "schahar").access_token);
		expect(popup.close).toHaveBeenCalled();
	});

	it("renews a token about to run out, and signs out when it can't", async () => {
		saved.set(
			"test-case-sign-in",
			JSON.stringify({ access: "old", refresh: "refresh-1", expiresAt: Date.now() + 10_000 })
		);
		const { testerToken, useTester } = await loadModule();
		vi.stubGlobal("fetch", reply(200, tokens("Yash")));
		expect(await testerToken()).toBe(tokens("Yash").access_token);
		expect(sentForm()).toMatchObject({ grant_type: "refresh_token", refresh_token: "refresh-1" });
		expect(useTester.getState().tester?.id).toBe("yash");
		saved.set(
			"test-case-sign-in",
			JSON.stringify({ access: "old", refresh: "refresh-2", expiresAt: Date.now() })
		);
		const again = await loadModule();
		vi.stubGlobal("fetch", reply(400, { error: "invalid_grant" }));
		expect(await again.testerToken()).toBeNull();
		expect(again.useTester.getState().tester).toBeNull();
		expect(saved.has("test-case-sign-in")).toBe(false);
	});

	it("stays signed out when a renewal comes back after Sign out", async () => {
		saved.set(
			"test-case-sign-in",
			JSON.stringify({ access: "old", refresh: "refresh-1", expiresAt: Date.now() })
		);
		const { signOut, testerToken, useTester } = await loadModule();
		// eslint-disable-next-line no-unused-vars
		let answer: (value: unknown) => void = () => {};
		vi.stubGlobal(
			"fetch",
			vi.fn((url: string) =>
				url.endsWith("/token")
					? new Promise((resolve) => (answer = resolve))
					: Promise.resolve({ ok: true, status: 204, json: async () => ({}) })
			)
		);
		const renewal = testerToken();
		await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
		signOut();
		answer({ ok: true, status: 200, json: async () => tokens("Suraj") });
		expect(await renewal).toBeNull();
		expect(useTester.getState().tester).toBeNull();
		expect(saved.has("test-case-sign-in")).toBe(false);
	});

	it("says when the window was closed, and when pop-ups are blocked", async () => {
		const { signIn } = await loadModule();
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
		const signedIn = signIn();
		await vi.waitFor(() => expect(popup.location.href).toContain(ISSUER));
		popup.closed = true;
		vi.advanceTimersByTime(500);
		await expect(signedIn).rejects.toThrow(/closed before signing in/);
		vi.mocked(window.open).mockReturnValue(null);
		await expect(signIn()).rejects.toThrow(/Allow pop-ups/);
	});
});
