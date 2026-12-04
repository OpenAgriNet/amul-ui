// Dev-only home page renditions A, B and C (chat home redesign, 12-04), picked with the
// "Home design" selector in the header. Only reachable while the doctor_persona_selector
// UI flag is on, so prod always renders WelcomePanel.
//
// Every question shown here is an existing app string (pinnedQuestions, fixedQuestions,
// FAQ_DATA). Figures come only from what the app already fetches (GET /api/user/me);
// tiles with no data source show a label and send the matching question instead.
import { useRef, useState, type ReactNode } from "react";
import {
	BookOpen,
	ChevronRight,
	Landmark,
	Languages,
	LifeBuoy,
	MessageCircle,
	Milk,
	Send,
	Sprout,
	Stethoscope,
	User,
	Volume2,
	Wheat,
} from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useChatStore } from "@/hooks/store/chat";
import { useUserProfile } from "@/hooks/apis/profile";
import type { FarmerRecord } from "@/hooks/apis/profile/type";
import { cn } from "@/lib/utils";
import {
	CHAT_ASSISTANT,
	FAQ_CATEGORY_LABELS,
	FAQ_DATA,
	LANGUAGES,
	getFAQGroups,
	type FAQCategoryId,
	type LanguageCode,
} from "../config";
import { LanguageSelectionDropdown } from "./language-selection-dialog";
import { WelcomeGreeting } from "./welcome-panel";

type HomeStringKey =
	| "myMilkPayment"
	| "myAnimals"
	| "askSarlaben"
	| "tapToAsk"
	| "schemesLoans"
	| "avgPerDay"
	| "fat"
	| "cows"
	| "buffalo"
	| "questions"
	| "milk"
	| "earnings"
	| "vaccination"
	| "fatSnf"
	| "bookAi";

// New short labels the renditions need. Kept here, not in translations/*.json, while the
// designs are on trial; whichever wins moves its strings into the translation files.
const HOME_STRINGS: Record<HomeStringKey, Record<LanguageCode, string>> = {
	myMilkPayment: { en: "My milk & payment", gu: "મારું દૂધ અને પગાર", hi: "मेरा दूध और भुगतान", mr: "माझे दूध आणि पेमेंट", bn: "আমার দুধ ও পেমেন্ট", pa: "ਮੇਰਾ ਦੁੱਧ ਅਤੇ ਭੁਗਤਾਨ" },
	myAnimals: { en: "My animals", gu: "મારા પશુઓ", hi: "मेरे पशु", mr: "माझी जनावरे", bn: "আমার পশু", pa: "ਮੇਰੇ ਪਸ਼ੂ" },
	askSarlaben: { en: "Ask Sarlaben", gu: "સરલાબેનને પૂછો", hi: "सरलाबेन से पूछें", mr: "सरलाबेनना विचारा", bn: "সরলাবেনকে জিজ্ঞাসা করুন", pa: "ਸਰਲਾਬੇਨ ਨੂੰ ਪੁੱਛੋ" },
	tapToAsk: { en: "Tap to ask", gu: "વિગત માટે ટેપ કરો", hi: "पूछने के लिए टैप करें", mr: "विचारण्यासाठी टॅप करा", bn: "জানতে ট্যাপ করুন", pa: "ਪੁੱਛਣ ਲਈ ਟੈਪ ਕਰੋ" },
	schemesLoans: { en: "Schemes & loans", gu: "યોજનાઓ અને લોન", hi: "योजनाएं और ऋण", mr: "योजना आणि कर्ज", bn: "প্রকল্প ও ঋণ", pa: "ਸਕੀਮਾਂ ਅਤੇ ਕਰਜ਼ਾ" },
	avgPerDay: { en: "Avg per day", gu: "રોજની સરેરાશ", hi: "रोज़ का औसत", mr: "दररोजची सरासरी", bn: "দৈনিক গড়", pa: "ਰੋਜ਼ਾਨਾ ਔਸਤ" },
	fat: { en: "Fat", gu: "ફેટ", hi: "फैट", mr: "फॅट", bn: "ফ্যাট", pa: "ਫੈਟ" },
	cows: { en: "cows", gu: "ગાય", hi: "गाय", mr: "गाई", bn: "গরু", pa: "ਗਾਵਾਂ" },
	buffalo: { en: "buffalo", gu: "ભેંસ", hi: "भैंस", mr: "म्हशी", bn: "মহিষ", pa: "ਮੱਝਾਂ" },
	questions: { en: "questions", gu: "પ્રશ્નો", hi: "प्रश्न", mr: "प्रश्न", bn: "প্রশ্ন", pa: "ਸਵਾਲ" },
	milk: { en: "Milk", gu: "દૂધ", hi: "दूध", mr: "दूध", bn: "দুধ", pa: "ਦੁੱਧ" },
	earnings: { en: "Earnings", gu: "કમાણી", hi: "कमाई", mr: "कमाई", bn: "আয়", pa: "ਕਮਾਈ" },
	vaccination: { en: "Vaccination", gu: "રસીકરણ", hi: "टीकाकरण", mr: "लसीकरण", bn: "টিকাকরণ", pa: "ਟੀਕਾਕਰਨ" },
	fatSnf: { en: "Fat / SNF", gu: "ફેટ / SNF", hi: "फैट / SNF", mr: "फॅट / SNF", bn: "ফ্যাট / SNF", pa: "ਫੈਟ / SNF" },
	bookAi: { en: "Book AI", gu: "AI વિઝિટ", hi: "AI बुक करें", mr: "AI बुक करा", bn: "AI বুক করুন", pa: "AI ਬੁੱਕ ਕਰੋ" },
};

function asStrings(value: string | string[]): string[] {
	return Array.isArray(value) ? value.filter((q) => typeof q === "string" && q.trim().length > 0).map((q) => q.trim()) : [];
}

// Everything a rendition needs, from the same sources as today's home.
function useHomeData() {
	const { language, t } = useLanguage();
	const sendText = useChatStore((s) => s.sendText);
	const { data: profile } = useUserProfile();

	const pinned = asStrings(t("pinnedQuestions"));
	const fixed = asStrings(t("fixedQuestions"));
	const faqItems = FAQ_DATA[language] ?? FAQ_DATA.en;
	const faq = (id: string) => faqItems.find((item) => item.id === id)?.question;
	const groups = getFAQGroups(language);
	const group = (id: FAQCategoryId) => groups.find((g) => g.id === id);

	// Farmer records only when /api/user/me found the farmer; anonymous and unmatched
	// numbers get no "My Milk & Records" block (their questions cannot be answered).
	const farmer: FarmerRecord | undefined = profile?.status === "ok" ? profile.farmer?.farmers?.[0] : undefined;
	const totalAnimals = Number(farmer?.totalAnimals ?? farmer?.total_animals ?? 0);

	return {
		language,
		t,
		s: (key: HomeStringKey) => HOME_STRINGS[key][language] ?? HOME_STRINGS[key].en,
		ask: (question: string | undefined) => {
			if (question) void sendText(question, language, "home_question");
		},
		openFaq: (expandCategory?: FAQCategoryId) =>
			window.dispatchEvent(new CustomEvent("open-faq-panel", { detail: { expandCategory } })),
		q: {
			milk: pinned[0],
			increaseMilk: pinned[1],
			weather: pinned[2],
			fodder: fixed[0],
			earnings: fixed[1],
			animals: fixed[2],
			schemes: fixed[3],
			apmc: fixed[4],
			buyCow: fixed[5],
		},
		faq,
		group,
		faqCount: faqItems.length,
		farmer,
		hasAnimals: totalAnimals > 0,
		totalAnimals,
		myDataLabel: FAQ_CATEGORY_LABELS.myData[language] ?? FAQ_CATEGORY_LABELS.myData.en,
		languageName: LANGUAGES[language]?.nativeName ?? language,
	};
}

type HomeData = ReturnType<typeof useHomeData>;
// eslint-disable-next-line no-unused-vars
type AskFn = (question: string) => void;

const compact = (items: Array<string | undefined>) => items.filter((q): q is string => Boolean(q));

function SendGlyph({ className }: { className?: string }) {
	return <Send className={cn("h-4 w-4 shrink-0 text-[#F65151]", className)} />;
}

function SectionLabel({ icon, children, className }: { icon: ReactNode; children: ReactNode; className?: string }) {
	return (
		<div className={cn("flex items-center gap-1.5 px-1 text-xs font-semibold text-gray-700", className)}>
			{icon}
			<span>{children}</span>
		</div>
	);
}

// ---------------------------------------------------------------------------
// A: Rail + slab
// ---------------------------------------------------------------------------

function QuestionRail({ questions, onAsk }: { questions: string[]; onAsk: AskFn }) {
	const ref = useRef<HTMLDivElement>(null);
	const [active, setActive] = useState(0);
	const onScroll = () => {
		const el = ref.current;
		const card = el?.firstElementChild as HTMLElement | null;
		if (!el || !card) return;
		setActive(Math.min(questions.length - 1, Math.round(el.scrollLeft / (card.offsetWidth + 12))));
	};
	return (
		<div>
			<div ref={ref} onScroll={onScroll} className="-mx-2 flex snap-x snap-mandatory gap-[12px] overflow-x-auto px-2 pb-1 scrollbar-none">
				{questions.map((question) => (
					<button
						key={question}
						type="button"
						onClick={() => onAsk(question)}
						className="flex min-h-[112px] w-[52%] shrink-0 cursor-pointer snap-start flex-col justify-between gap-2 rounded-xl border border-gray-100 bg-white p-3 text-left shadow-sm transition-shadow hover:shadow-md sm:w-[36%]"
					>
						<span className="line-clamp-4 text-sm leading-snug font-medium text-gray-900">{question}</span>
						<span className="flex h-8 w-8 items-center justify-center self-end rounded-full bg-[#FFF2F2]">
							<SendGlyph />
						</span>
					</button>
				))}
			</div>
			<div className="mt-1.5 flex justify-center gap-1" aria-hidden>
				{questions.map((question, index) => (
					<span
						key={question}
						className={cn("h-1.5 rounded-full transition-all", index === active ? "w-4 bg-[#F65151]" : "w-1.5 bg-gray-300")}
					/>
				))}
			</div>
		</div>
	);
}

function MineCardA({ d }: { d: HomeData }) {
	const tiles = [
		{ key: "milk", emoji: "🥛", label: d.s("myMilkPayment"), question: d.q.milk },
		...(d.hasAnimals ? [{ key: "animals", emoji: "🐮", label: d.s("myAnimals"), question: d.q.animals }] : []),
	].filter((tile) => tile.question);
	if (!tiles.length) return null;
	const single = tiles.length === 1;
	return (
		<div className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
			<div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2">
				<span className="flex h-6 w-6 items-center justify-center rounded-full bg-green-100">
					<User className="h-3.5 w-3.5 text-green-700" />
				</span>
				<span className="text-xs font-semibold text-gray-800">{d.myDataLabel}</span>
			</div>
			<div className={cn("grid", single ? "grid-cols-1" : "grid-cols-2 divide-x divide-gray-100")}>
				{tiles.map((tile) => (
					<button
						key={tile.key}
						type="button"
						onClick={() => d.ask(tile.question)}
						className={cn(
							"flex min-h-[44px] cursor-pointer items-center gap-2 px-3 py-2.5 hover:bg-gray-50",
							single ? "flex-row text-left" : "flex-col justify-center text-center"
						)}
					>
						<span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FFF2F2] text-xl">{tile.emoji}</span>
						<span className={cn("flex items-center gap-1.5 text-sm font-medium text-gray-900", single && "flex-1")}>
							<span className={cn(single && "flex-1")}>{tile.label}</span>
							<SendGlyph className="h-3.5 w-3.5" />
						</span>
					</button>
				))}
			</div>
		</div>
	);
}

function SlabRow({ icon, label, trailing, onClick }: { icon: ReactNode; label: string; trailing?: ReactNode; onClick?: () => void }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="flex min-h-[52px] w-full cursor-pointer items-center gap-3 rounded-xl bg-white px-3 py-2 text-left shadow-sm hover:bg-gray-50"
		>
			<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-[#F65151]">{icon}</span>
			<span className="flex-1 text-sm leading-tight font-semibold text-gray-900">{label}</span>
			{trailing}
			<ChevronRight className="h-4 w-4 shrink-0 text-[#F65151]" />
		</button>
	);
}

export function HomeRailSlab() {
	const d = useHomeData();
	const rail = compact([d.q.increaseMilk, d.q.schemes, d.q.weather, d.q.fodder, d.q.apmc, d.q.buyCow]);
	return (
		<div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-2 py-1.5 sm:px-4 sm:py-4">
			<WelcomeGreeting className="text-center" />
			{d.farmer && <MineCardA d={d} />}
			<SectionLabel icon={<MessageCircle className="h-3.5 w-3.5 text-[#F65151]" />}>{d.s("askSarlaben")}</SectionLabel>
			<QuestionRail questions={rail} onAsk={d.ask} />
			<div className="flex flex-col gap-2 rounded-2xl bg-[#FFE2E2]/70 p-3">
				<SectionLabel icon={<LifeBuoy className="h-3.5 w-3.5" />} className="text-[#D93B3B]">
					{d.t("settingsPage.helpAndSupport") as string}
				</SectionLabel>
				<SlabRow
					icon={<BookOpen className="h-5 w-5" />}
					label={d.t("settingsPage.faq") as string}
					trailing={<span className="rounded-full bg-[#FFE2E2] px-2 py-0.5 text-xs font-semibold text-[#D93B3B]">{d.faqCount}</span>}
					onClick={() => d.openFaq()}
				/>
				<LanguageSelectionDropdown align="center">
					<SlabRow
						icon={<Languages className="h-5 w-5" />}
						label={d.t("selectLanguage") as string}
						trailing={<span className="text-xs text-gray-500">{d.languageName}</span>}
					/>
				</LanguageSelectionDropdown>
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------
// B: Data first
// ---------------------------------------------------------------------------

function MilkFigures({ d }: { d: HomeData }) {
	const f = d.farmer;
	const rows = [
		{ key: "cow", milk: f?.avg_milk_per_day_cow, fat: f?.cow_fat, label: d.s("cows") },
		{ key: "buffalo", milk: f?.avg_milk_per_day_buffalo, fat: f?.buff_fat, label: d.s("buffalo") },
	].filter((row) => typeof row.milk === "number" && row.milk > 0);
	if (!rows.length) return null;
	const fats = rows.map((row) => row.fat).filter((fat): fat is number => typeof fat === "number" && fat > 0);
	return (
		<div className="mt-1">
			<div className="flex flex-wrap items-baseline gap-x-2.5">
				{rows.map((row) => (
					<span key={row.key} className="whitespace-nowrap">
						<span className="text-lg font-bold text-gray-900">{row.milk!.toFixed(1)}</span>
						<span className="text-xs text-gray-600"> L {rows.length > 1 ? row.label : ""}</span>
					</span>
				))}
			</div>
			<div className="text-[11px] text-gray-500">
				{d.s("avgPerDay")}
				{fats.length > 0 && ` · ${d.s("fat")} ${fats.map((fat) => fat.toFixed(1)).join(" / ")}`}
			</div>
		</div>
	);
}

function FarmStrip({ d }: { d: HomeData }) {
	const f = d.farmer;
	const cows = Number(f?.total_cow ?? 0);
	const buffalo = Number(f?.total_buffalo ?? 0);
	const herd = [cows > 0 && `${cows} ${d.s("cows")}`, buffalo > 0 && `${buffalo} ${d.s("buffalo")}`].filter(Boolean).join(" · ");
	return (
		<div className="rounded-xl bg-[#FFE2E2]/70 p-1.5">
			<div className="flex items-center justify-between gap-2 px-1.5 pt-0.5 pb-1.5">
				<span className="flex items-center gap-1.5 text-xs font-semibold text-[#D93B3B]">
					<Milk className="h-3.5 w-3.5" />
					{d.myDataLabel}
				</span>
				<span className="text-[11px] text-[#D93B3B]/80">{d.s("tapToAsk")}</span>
			</div>
			<div className={cn("grid rounded-lg bg-white shadow-sm", d.hasAnimals ? "grid-cols-[3fr_2fr] divide-x divide-gray-100" : "grid-cols-1")}>
				<button type="button" onClick={() => d.ask(d.q.milk)} className="min-h-[56px] cursor-pointer px-3 py-2 text-left hover:bg-gray-50">
					<span className="flex items-center gap-1.5 text-xs font-medium text-gray-800">
						<Milk className="h-3.5 w-3.5 text-[#F65151]" />
						<span className="flex-1">{d.s("myMilkPayment")}</span>
						<SendGlyph className="h-3 w-3" />
					</span>
					<MilkFigures d={d} />
				</button>
				{d.hasAnimals && (
					<button type="button" onClick={() => d.ask(d.q.animals)} className="min-h-[56px] cursor-pointer px-3 py-2 text-left hover:bg-gray-50">
						<span className="flex items-center gap-1.5 text-xs font-medium text-gray-800">
							<span className="text-sm leading-none">🐮</span>
							<span className="flex-1">{d.s("myAnimals")}</span>
							<SendGlyph className="h-3 w-3" />
						</span>
						<div className="mt-1 text-lg font-bold text-gray-900">{d.totalAnimals}</div>
						{herd && <div className="text-[11px] text-gray-500">{herd}</div>}
					</button>
				)}
			</div>
		</div>
	);
}

function TopicRail({
	icon,
	label,
	questions,
	count,
	onMore,
	onAsk,
}: {
	icon: ReactNode;
	label: string;
	questions: string[];
	count?: number;
	onMore?: () => void;
	onAsk: AskFn;
}) {
	if (!questions.length) return null;
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex items-center justify-between">
				<SectionLabel icon={icon}>{label}</SectionLabel>
				{onMore && count !== undefined && (
					<button type="button" onClick={onMore} className="flex min-h-[32px] cursor-pointer items-center gap-0.5 px-1 text-xs font-semibold text-[#D93B3B]">
						{count}
						<ChevronRight className="h-3.5 w-3.5" />
					</button>
				)}
			</div>
			<div className="-mx-2 flex gap-2 overflow-x-auto px-2 pb-1 scrollbar-none">
				{questions.map((question) => (
					<button
						key={question}
						type="button"
						onClick={() => onAsk(question)}
						className="flex min-h-[52px] w-[62%] shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-gray-100 bg-white px-3 py-2 text-left shadow-sm hover:shadow-md sm:w-[40%]"
					>
						<span className="line-clamp-3 flex-1 text-sm leading-snug font-medium text-gray-900">{question}</span>
						<SendGlyph />
					</button>
				))}
			</div>
		</div>
	);
}

export function HomeDataFirst() {
	const d = useHomeData();
	const health = d.group("health");
	const feed = d.group("feed");
	const agri = d.group("agri");
	const iconClass = "h-3.5 w-3.5 text-[#F65151]";
	return (
		<div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-2 py-1.5 sm:px-4 sm:py-4">
			<WelcomeGreeting className="text-left" />
			{d.farmer && <FarmStrip d={d} />}
			<TopicRail
				icon={<Stethoscope className={iconClass} />}
				label={health?.label ?? ""}
				// Id 7 (overdue vaccinations) is a records question, not a health topic one.
				questions={(health?.items ?? []).filter((item) => item.id !== "7").slice(0, 4).map((item) => item.question)}
				count={health?.items.length}
				onMore={() => d.openFaq("health")}
				onAsk={d.ask}
			/>
			<TopicRail
				icon={<Wheat className={iconClass} />}
				label={feed?.label ?? ""}
				questions={compact([d.q.increaseMilk, d.q.fodder, ...(feed?.items ?? []).slice(0, 3).map((item) => item.question)])}
				count={feed?.items.length}
				onMore={() => d.openFaq("feed")}
				onAsk={d.ask}
			/>
			<TopicRail
				icon={<Sprout className={iconClass} />}
				label={agri?.label ?? ""}
				questions={compact([d.q.weather, d.q.apmc, ...(agri?.items ?? []).slice(0, 3).map((item) => item.question)])}
				count={agri?.items.length}
				onMore={() => d.openFaq("agri")}
				onAsk={d.ask}
			/>
			<TopicRail
				icon={<Landmark className={iconClass} />}
				label={d.s("schemesLoans")}
				questions={compact([d.q.schemes, d.faq("46"), d.faq("47"), d.q.buyCow])}
				onAsk={d.ask}
			/>
			<div className="flex flex-col gap-1.5">
				<div className="px-1 text-xs font-semibold text-gray-500">{d.t("settingsPage.helpAndSupport") as string}</div>
				<div className="grid grid-cols-2 divide-x divide-gray-100 rounded-xl border border-gray-100 bg-white shadow-sm">
					<button type="button" onClick={() => d.openFaq()} className="flex min-h-[52px] cursor-pointer items-center gap-2 px-2.5 py-2 text-left hover:bg-gray-50">
						<span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-[#F65151]">
							<BookOpen className="h-4 w-4" />
						</span>
						<span className="min-w-0 flex-1">
							<span className="block text-xs leading-tight font-semibold text-gray-900">{d.t("settingsPage.faq") as string}</span>
							<span className="block text-[11px] text-gray-500">
								{d.faqCount} {d.s("questions")}
							</span>
						</span>
						<ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />
					</button>
					<LanguageSelectionDropdown align="end">
						<button type="button" className="flex min-h-[52px] cursor-pointer items-center gap-2 px-2.5 py-2 text-left hover:bg-gray-50">
							<span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-[#F65151]">
								<Languages className="h-4 w-4" />
							</span>
							<span className="min-w-0 flex-1">
								<span className="block text-xs leading-tight font-semibold text-gray-900">{d.t("selectLanguage") as string}</span>
								<span className="block text-[11px] text-gray-500">{d.languageName}</span>
							</span>
							<ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />
						</button>
					</LanguageSelectionDropdown>
				</div>
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------
// C: Chat page, no nudge
// ---------------------------------------------------------------------------

export function HomeChatPage() {
	const d = useHomeData();
	const playTTS = useChatStore((s) => s.playTTS);
	// The whole welcome, contact line included, as plain text: no call or WhatsApp
	// buttons until those links are tested inside the partner app.
	const welcome = (d.t("welcome") as string)
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.join(" ");
	const squares = [
		{ key: "milk", emoji: "🥛", label: d.s("milk"), question: d.q.milk },
		{ key: "earnings", emoji: "💰", label: d.s("earnings"), question: d.q.earnings },
		...(d.hasAnimals
			? [
					{ key: "animals", emoji: "🐄", label: d.s("myAnimals"), question: d.q.animals },
					{ key: "vaccination", emoji: "💉", label: d.s("vaccination"), question: d.faq("7") },
				]
			: []),
		{ key: "fatSnf", emoji: "🧪", label: d.s("fatSnf"), question: d.faq("23") },
		{ key: "bookAi", emoji: "📅", label: d.s("bookAi"), question: d.faq("6") },
	].filter((square) => square.question);
	const bubbles = compact([d.q.increaseMilk, d.q.weather, d.q.fodder, d.q.schemes, d.q.apmc, d.q.buyCow]);
	return (
		<div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-2 py-2 sm:px-4 sm:py-4">
			<div className="flex items-start gap-2">
				<img src={CHAT_ASSISTANT.avatar} alt="" className="mt-1 h-7 w-7 shrink-0 rounded-full object-contain" />
				<div className="flex flex-1 items-start gap-2 rounded-[20px] rounded-tl-md border border-gray-200 bg-card px-4 py-3 shadow-sm">
					<p className="flex-1 text-[15px] leading-relaxed text-gray-900">{welcome}</p>
					<button
						type="button"
						aria-label={d.t("Listen") as string}
						onClick={() => void playTTS(welcome, d.language)}
						className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#FFF2F2] text-[#F65151] hover:bg-[#FFE2E2]"
					>
						<Volume2 className="h-5 w-5" />
					</button>
				</div>
			</div>

			{d.farmer && squares.length > 0 && (
				<div className="ml-9 overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
					<div className="flex items-center gap-2 border-b-2 border-[#F65151] bg-[#FFE2E2] px-3 py-2 text-sm font-bold text-gray-900">
						<span>📒</span>
						{d.myDataLabel}
					</div>
					<div className={cn("grid", squares.length % 3 === 0 ? "grid-cols-3" : "grid-cols-2")}>
						{squares.map((square) => (
							<button
								key={square.key}
								type="button"
								onClick={() => d.ask(square.question)}
								className="flex min-h-[72px] cursor-pointer flex-col items-center justify-center gap-1 border-r border-b border-gray-100 px-1 py-2 hover:bg-gray-50"
							>
								<span className="text-2xl leading-none">{square.emoji}</span>
								<span className="text-center text-[15px] leading-tight font-semibold text-gray-900">{square.label}</span>
							</button>
						))}
					</div>
				</div>
			)}

			<div className="flex flex-col items-end gap-2">
				{bubbles.map((question) => (
					<button
						key={question}
						type="button"
						onClick={() => d.ask(question)}
						className="flex min-h-[44px] max-w-[88%] cursor-pointer items-start gap-3 rounded-[20px] rounded-tr-md border border-[#F65151]/20 bg-[#FFF2F2] px-4 py-2.5 text-left shadow-[1.6px_1.6px_9.6px_0px_#00000014] hover:bg-[#FFE2E2]"
					>
						<span className="flex-1 text-[15px] leading-snug text-gray-900">{question}</span>
						<SendGlyph className="mt-0.5" />
					</button>
				))}
			</div>

			<div className="flex justify-center pt-1">
				<button
					type="button"
					onClick={() => d.openFaq()}
					className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-[#F65151] bg-white px-5 text-sm font-semibold text-[#F65151] hover:bg-[#FFE2E2] hover:text-[#D93B3B]"
				>
					<BookOpen className="h-5 w-5" />
					{d.t("moreUsefulQuestions") as string}
					<ChevronRight className="h-4 w-4" />
				</button>
			</div>
		</div>
	);
}
