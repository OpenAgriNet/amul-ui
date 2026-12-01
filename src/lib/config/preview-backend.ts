/**
 * Dev-only switch between the dev API and a preview backend.
 *
 * A preview backend runs one amul-oan-api pull request at https://<name>-backend.dev.amulai.in and
 * is listed by the previews panel. A tester picks one in the dev UI; the choice lives in this
 * browser's localStorage only, so it never changes what anyone else sees. It shows only on our own
 * pages (the dev UI at dev.amulai.in or chat.dev.amulai.in, a frontend preview at
 * pr-<number>-frontend.dev.amulai.in, or a local run), never on Amul's domains such as
 * dev-amulmitra.amul.com nor inside another site's frame, and only in a build that
 * uses the dev API: one that names https://api.dev.amulai.in (as the dev UI is built), or the dev UI
 * at https://dev.amulai.in calling its own /api (no API base URL). Prod, and local dev through the
 * Vite proxy (no base URL, on localhost), ignore the switch entirely, whatever is stored. Anywhere
 * it does not show, the app stays on dev.
 *
 * The API base URL is read once when the app loads, so a change takes effect on the next reload.
 * A link can pick the backend too: ?backend=<preview name>, or ?backend=dev.
 */

export const DEV_API_ORIGIN = "https://api.dev.amulai.in";
export const DEV_UI_ORIGIN = "https://dev.amulai.in";
export const PREVIEW_LIST_URL = "https://previews.dev.amulai.in/api/backends";
export const PREVIEW_STORAGE_KEY = "dev_preview_backend";
/** ?backend=<preview name> (or dev) in a link picks this browser's backend, as the switch does. */
export const BACKEND_PARAM = "backend";

const PREVIEW_HOST_SUFFIX = "-backend.dev.amulai.in";
// The rule the server uses for preview names: lowercase letters, digits, single dashes, 40 chars.
const PREVIEW_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PREVIEW_NAME_MAX_LENGTH = 40;
const LIST_TIMEOUT_MS = 4000;
const TITLE_MAX_LENGTH = 120;

export type PreviewBackend = {
	name: string;
	/** Always rebuilt from the name, never taken from the response. */
	url: string;
	pr: number | null;
	title: string;
};

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem" | "removeItem">;

/** This page's origin, or "" when there is none (outside a browser). */
export function pageOrigin(): string {
	try {
		return typeof window !== "undefined" ? window.location.origin : "";
	} catch {
		return "";
	}
}

/** True when this page runs inside another page's frame; when that cannot be told, assume it does. */
export function isFramed(
	win: { readonly self: unknown; readonly top: unknown } | undefined = typeof window !== "undefined"
		? window
		: undefined
): boolean {
	if (!win) return false;
	try {
		return win.self !== win.top;
	} catch {
		return true;
	}
}

// Our own pages, where the switch may show. The same build also serves Amul's domains (such as
// dev-amulmitra.amul.com), which never get it.
const SWITCH_PAGE_HOSTS = new Set([
	"dev.amulai.in",
	"chat.dev.amulai.in",
	"localhost",
	"127.0.0.1"
]);
// A frontend preview: one amul-ui pull request, built like the dev UI, at its own address.
const FRONTEND_PREVIEW_HOST = /^pr-[1-9]\d{0,6}-frontend\.dev\.amulai\.in$/;

/** True for a page of ours: the dev UI, its chat address, a frontend preview, or a local run. */
export function isOwnPage(origin: string): boolean {
	try {
		const host = new URL(origin).hostname;
		return SWITCH_PAGE_HOSTS.has(host) || FRONTEND_PREVIEW_HOST.test(host);
	} catch {
		return false;
	}
}

/**
 * True only for a build that uses the dev API, on a page of ours that is not inside a frame: its
 * base URL is exactly the dev API, or it has none (it calls its own /api) and this page is the dev UI.
 */
export function isPreviewSwitchEnabled(
	apiBaseUrl: string | undefined,
	origin: string = pageOrigin(),
	framed: boolean = isFramed()
): boolean {
	if (framed || !isOwnPage(origin)) return false;
	if (!apiBaseUrl) return origin === DEV_UI_ORIGIN;
	try {
		const url = new URL(apiBaseUrl);
		return url.origin === DEV_API_ORIGIN && url.pathname === "/" && !url.search && !url.hash;
	} catch {
		return false;
	}
}

export function isValidPreviewName(value: unknown): value is string {
	return (
		typeof value === "string" && value.length <= PREVIEW_NAME_MAX_LENGTH && PREVIEW_NAME.test(value)
	);
}

export function previewBackendUrl(name: string): string {
	return `https://${name}${PREVIEW_HOST_SUFFIX}`;
}

/** localStorage when the browser allows it; null when it is missing or blocked. */
export function browserStorage(): Storage | null {
	try {
		return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
	} catch {
		return null;
	}
}

/** The preview this browser picked, or null for dev. Anything malformed counts as dev. */
export function readSelectedPreview(storage: ReadableStorage | null | undefined): string | null {
	try {
		const value = storage?.getItem(PREVIEW_STORAGE_KEY) ?? null;
		return isValidPreviewName(value) ? value : null;
	} catch {
		return null;
	}
}

/** Saves the choice (null = back to dev). Returns false when it could not be saved. */
export function writeSelectedPreview(
	storage: WritableStorage | null | undefined,
	name: string | null
): boolean {
	if (!storage || (name !== null && !isValidPreviewName(name))) return false;
	try {
		if (name === null) storage.removeItem(PREVIEW_STORAGE_KEY);
		else storage.setItem(PREVIEW_STORAGE_KEY, name);
		return true;
	} catch {
		return false;
	}
}

/** This page's query string, and a way to take ?backend= out of the address bar. */
export type PageAddress = { search: string; dropBackend(): void };

/** This page's address, or null outside a browser or when it cannot be read. */
function pageAddress(): PageAddress | null {
	try {
		if (typeof window === "undefined" || !window.location || !window.history) return null;
		return {
			search: window.location.search,
			dropBackend() {
				const url = new URL(window.location.href);
				url.searchParams.delete(BACKEND_PARAM);
				window.history.replaceState(window.history.state, "", url.toString());
			}
		};
	} catch {
		return null;
	}
}

/**
 * Applies ?backend=<preview name> (or ?backend=dev) from a link as this browser's choice, then
 * takes it out of the address, so a reload or a copy of the address later does not pick it again.
 * A name that is not a preview name is ignored. Whether the preview is up is checked by the switch,
 * which goes back to dev when it is not.
 */
export function takeBackendFromAddress(
	storage: (ReadableStorage & WritableStorage) | null | undefined,
	address: PageAddress | null = pageAddress()
): void {
	if (!storage || !address) return;
	let value: string | null;
	try {
		value = new URLSearchParams(address.search).get(BACKEND_PARAM);
	} catch {
		return;
	}
	if (value === null) return;
	if (value === "dev") writeSelectedPreview(storage, null);
	else if (isValidPreviewName(value)) writeSelectedPreview(storage, value);
	try {
		address.dropBackend();
	} catch {
		// the address keeps it: harmless, the choice is stored either way
	}
}

/** The API base URL this browser should use: the picked preview in a dev build, else unchanged. */
export function resolveApiBaseUrl(
	apiBaseUrl: string,
	storage: (ReadableStorage & Partial<WritableStorage>) | null | undefined,
	origin: string = pageOrigin(),
	framed: boolean = isFramed(),
	address: PageAddress | null = pageAddress()
): string {
	if (!isPreviewSwitchEnabled(apiBaseUrl, origin, framed)) return apiBaseUrl;
	if (
		storage &&
		typeof storage.setItem === "function" &&
		typeof storage.removeItem === "function"
	) {
		takeBackendFromAddress(storage as ReadableStorage & WritableStorage, address);
	}
	const name = readSelectedPreview(storage);
	return name ? previewBackendUrl(name) : apiBaseUrl;
}

/** Keeps the well-formed entries of the panel's list, newest pull request first. */
export function parsePreviewList(payload: unknown): PreviewBackend[] {
	const items =
		payload && typeof payload === "object"
			? (payload as { backends?: unknown }).backends
			: undefined;
	if (!Array.isArray(items)) throw new Error("Unexpected previews list");

	const byName = new Map<string, PreviewBackend>();
	for (const item of items) {
		if (!item || typeof item !== "object") continue;
		const { name, pr, title } = item as Record<string, unknown>;
		if (!isValidPreviewName(name) || byName.has(name)) continue;
		byName.set(name, {
			name,
			url: previewBackendUrl(name),
			pr: typeof pr === "number" && Number.isInteger(pr) && pr > 0 ? pr : null,
			title: typeof title === "string" ? title.trim().slice(0, TITLE_MAX_LENGTH) : ""
		});
	}
	return [...byName.values()].sort(
		(a, b) => (b.pr ?? 0) - (a.pr ?? 0) || a.name.localeCompare(b.name)
	);
}

/** Running previews from the panel. Public endpoint: no token or cookie is sent. */
export async function fetchPreviewBackends(
	fetchImpl: typeof fetch = fetch,
	timeoutMs: number = LIST_TIMEOUT_MS
): Promise<PreviewBackend[]> {
	const response = await fetchImpl(PREVIEW_LIST_URL, {
		credentials: "omit",
		cache: "no-store",
		signal: AbortSignal.timeout(timeoutMs)
	});
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return parsePreviewList(await response.json());
}
