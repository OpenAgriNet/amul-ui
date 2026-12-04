import { create } from "zustand";

// Home page renditions testers can switch between on dev. "current" is today's home.
export type HomeDesign = "current" | "a" | "b" | "c";

export const HOME_DESIGN_OPTIONS: Array<{ value: HomeDesign; label: string }> = [
	{ value: "current", label: "Home: Current" },
	{ value: "a", label: "Home A: Rail + slab" },
	{ value: "b", label: "Home B: Data first" },
	{ value: "c", label: "Home C: Chat page" },
];

const STORAGE_KEY = "amul.homeDesign";

export function normalizeHomeDesign(value: unknown): HomeDesign {
	return HOME_DESIGN_OPTIONS.some((option) => option.value === value) ? (value as HomeDesign) : "current";
}

// Same gate as the persona selector: with the doctor_persona_selector flag off (prod),
// the home is always today's, whatever this browser stored.
export function resolveHomeDesign(stored: HomeDesign, selectorEnabled: boolean): HomeDesign {
	return selectorEnabled ? stored : "current";
}

function readStored(): HomeDesign {
	try {
		return normalizeHomeDesign(window.localStorage.getItem(STORAGE_KEY));
	} catch {
		return "current";
	}
}

type HomeDesignStore = {
	design: HomeDesign;
	setDesign: (design: HomeDesign) => void; // eslint-disable-line no-unused-vars
};

export const useHomeDesignStore = create<HomeDesignStore>((set) => ({
	design: readStored(),
	setDesign: (design) => {
		try {
			window.localStorage.setItem(STORAGE_KEY, design);
		} catch {
			// Private windows can refuse storage; the choice then lasts for this page only.
		}
		set({ design });
	},
}));
