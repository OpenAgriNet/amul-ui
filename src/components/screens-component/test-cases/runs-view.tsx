import { Fragment, useEffect, useRef, useState } from "react";
import {
	AlertCircle,
	Bot,
	ChevronDown,
	Loader2,
	RefreshCw,
	Search,
	User,
	Wrench,
	X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LANGUAGES } from "@/components/screens-component/chat-screen/config";
import { cn } from "@/lib/utils";
import { filterChoices, optionLabel } from "@/lib/test-cases/dataset";
import type { TestCaseOptions } from "@/lib/test-cases/options";
import {
	EMPTY_RUN_FILTERS,
	fetchRun,
	fetchRunCase,
	fetchRuns,
	filterRunRows,
	judgeLabel,
	type JudgeVerdict,
	type RunDetail,
	type RunFilters,
	type RunRow,
	type RunSummary,
	type RunTurn
} from "@/lib/test-cases/runs";
import type { TestCaseOption } from "@/lib/test-cases/types";
import { FieldSelect } from "./field-select";

// Radix Select can't hold an empty value, so "no filter" has a value of its own.
const ANY = "any";
const MAX_SEARCH_LENGTH = 200;
const SCORES = ["1", "2", "3", "4"].map((n) => ({ value: n, label: `${n} or lower` }));
const PERSONA_OPTIONS: TestCaseOption[] = [
	{ value: "farmer", label: "Farmer", hint: "" },
	{ value: "doctor", label: "Doctor", hint: "" }
];
const LANGUAGE_OPTIONS: TestCaseOption[] = Object.values(LANGUAGES).map(({ code, name }) => ({
	value: code,
	label: name,
	hint: ""
}));

type Load = { status: "loading" | "ready" | "error"; error?: string };
type CaseTurns = { status: "loading" | "ready" | "error"; turns?: RunTurn[]; error?: string };

const dash = <span className="text-gray-400">—</span>;
const message = (error: unknown, fallback: string) =>
	error instanceof Error ? error.message : fallback;

function formatDate(value: string) {
	const date = new Date(value);
	return Number.isNaN(date.getTime())
		? ""
		: date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// 1-2 red, 3 amber, 4-5 green. The judge's reason is in the title and in the opened row.
function Score({ verdict }: { verdict?: JudgeVerdict }) {
	if (!verdict) return dash;
	return (
		<span
			title={verdict.reason}
			className={cn(
				"inline-flex min-w-7 justify-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
				verdict.score <= 2
					? "bg-red-50 text-red-700"
					: verdict.score < 4
						? "bg-amber-50 text-amber-800"
						: "bg-green-50 text-green-800"
			)}
		>
			{verdict.score}
		</span>
	);
}

// What the judges said about the case, then each turn as the run replayed it.
function CaseDetail({ row, judges, state }: { row: RunRow; judges: string[]; state?: CaseTurns }) {
	const scored = judges.filter((judge) => row.judges[judge]);
	return (
		<div className="flex flex-col gap-4 px-1 py-2">
			{row.description && (
				<p className="text-sm text-gray-800">
					<span className="font-semibold text-gray-900">What it checks:</span> {row.description}
				</p>
			)}
			{scored.length > 0 && (
				<ul className="flex flex-col gap-1.5 text-sm">
					{scored.map((judge) => (
						<li key={judge} className="flex gap-2">
							<Score verdict={row.judges[judge]} />
							<p className="min-w-0 flex-1 text-gray-800">
								<span className="font-semibold text-gray-900">{judgeLabel(judge)}:</span>{" "}
								{row.judges[judge]?.reason || dash}
							</p>
						</li>
					))}
				</ul>
			)}
			{!state || state.status === "loading" ? (
				<p className="flex items-center gap-2 text-sm text-gray-500">
					<Loader2 className="size-4 animate-spin" /> Loading the turns…
				</p>
			) : state.status === "error" ? (
				<p role="alert" className="text-sm text-red-700">
					{state.error}
				</p>
			) : (
				<ol className="flex max-w-4xl flex-col gap-4">
					{(state.turns ?? []).map((turn) => (
						<li key={turn.n} className="flex flex-col gap-1.5 text-sm">
							<p className="flex gap-2 text-gray-900">
								<User className="mt-0.5 size-4 shrink-0 text-[#017A38]" />
								<span className="min-w-0 flex-1 wrap-break-word whitespace-pre-wrap">
									<span className="font-semibold">{turn.n}.</span> {turn.question}
								</span>
							</p>
							<div className="flex gap-2 text-gray-800">
								<Bot className="mt-0.5 size-4 shrink-0 text-[#C53030]" />
								<p className="min-w-0 flex-1 wrap-break-word whitespace-pre-wrap">
									{turn.reply ?? (
										<span className="text-gray-500">No reply found for this turn.</span>
									)}
								</p>
							</div>
							{turn.tools.length > 0 && (
								<div className="ml-6 flex flex-wrap gap-1">
									{turn.tools.map((tool, i) => (
										<span
											key={`${tool.name}-${i}`}
											title={[
												tool.input && `In: ${tool.input}`,
												tool.output && `Out: ${tool.output}`
											]
												.filter(Boolean)
												.join("\n")}
											className={cn(
												"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs",
												!tool.status || tool.status === "success"
													? "bg-gray-100 text-gray-700"
													: "bg-red-50 text-red-700"
											)}
										>
											<Wrench className="size-3" />
											{tool.name}
											{tool.status && tool.status !== "success" ? ` · ${tool.status}` : ""}
										</span>
									))}
								</div>
							)}
							{turn.reference !== null && (
								<p className="ml-6 rounded-lg border border-gray-200 bg-white px-3 py-2 wrap-break-word whitespace-pre-wrap text-gray-700">
									<span className="font-semibold text-gray-900">Reference:</span> {turn.reference}
								</p>
							)}
						</li>
					))}
				</ol>
			)}
		</div>
	);
}

export function RunsView({ options }: { options: TestCaseOptions }) {
	const [runs, setRuns] = useState<RunSummary[]>([]);
	const [runName, setRunName] = useState("");
	const [detail, setDetail] = useState<RunDetail | null>(null);
	const [load, setLoad] = useState<Load>({ status: "loading" });
	const [filters, setFilters] = useState<RunFilters>(EMPTY_RUN_FILTERS);
	const [openId, setOpenId] = useState<string | null>(null);
	// The turns of each case opened so far in this run.
	const [caseTurns, setCaseTurns] = useState<Record<string, CaseTurns>>({});

	// The run on screen. An answer for another run that comes in late is dropped, so a quick
	// switch between runs never shows one run's rows or turns under another.
	const shownRun = useRef("");

	const openRun = (name: string) => {
		shownRun.current = name;
		setRunName(name);
		setOpenId(null);
		setCaseTurns({});
		setLoad({ status: "loading" });
		fetchRun(name)
			.then((result) => {
				if (shownRun.current !== name) return;
				setDetail(result);
				setLoad({ status: "ready" });
			})
			.catch((error: unknown) => {
				if (shownRun.current !== name) return;
				setLoad({ status: "error", error: message(error, "Couldn't load this run. Try again.") });
			});
	};
	// The newest run opens first.
	const loadRuns = () => {
		setLoad({ status: "loading" });
		fetchRuns()
			.then((result) => {
				setRuns(result);
				if (result[0]) openRun(result[0].name);
				else setLoad({ status: "ready" });
			})
			.catch((error: unknown) =>
				setLoad({ status: "error", error: message(error, "Couldn't load the runs. Try again.") })
			);
	};
	useEffect(loadRuns, []);

	const toggle = (row: RunRow) => {
		const open = openId === row.id;
		setOpenId(open ? null : row.id);
		if (open || caseTurns[row.id]?.status === "ready" || caseTurns[row.id]?.status === "loading")
			return;
		setCaseTurns((current) => ({ ...current, [row.id]: { status: "loading" } }));
		const run = runName;
		fetchRunCase(run, row.id)
			.then((turns) => {
				if (shownRun.current !== run) return;
				setCaseTurns((current) => ({ ...current, [row.id]: { status: "ready", turns } }));
			})
			.catch((error: unknown) => {
				if (shownRun.current !== run) return;
				setCaseTurns((current) => ({
					...current,
					[row.id]: {
						status: "error",
						error: message(error, "Couldn't load the turns. Try again.")
					}
				}));
			});
	};

	const rows = detail?.cases ?? [];
	const judges = Object.keys(detail?.means ?? {}).sort();
	const shown = filterRunRows(rows, filters);
	const filtered = Object.values(filters).some(Boolean);
	const setFilter = (key: keyof RunFilters) => (value: string) =>
		setFilters((current) => ({
			...current,
			[key]: value === ANY ? "" : value,
			// A score only means something for a judge.
			...(key === "judge" && (value === ANY || !value) ? { maxScore: "" } : {})
		}));
	const testers: TestCaseOption[] = options.testers.map((t) => ({
		value: t.id,
		label: t.label,
		hint: ""
	}));
	const selects: Array<{
		key: keyof RunFilters;
		title: string;
		choices: Array<{ value: string; label: string }>;
	}> = [
		{
			key: "category",
			title: "Category",
			choices: filterChoices(
				options.categories,
				rows.map((r) => r.category)
			)
		},
		{
			key: "tester",
			title: "Tester",
			choices: filterChoices(
				testers,
				rows.map((r) => r.tester)
			)
		},
		{
			key: "language",
			title: "Language",
			choices: filterChoices(
				LANGUAGE_OPTIONS,
				rows.map((r) => r.language)
			)
		},
		{
			key: "persona",
			title: "Persona",
			choices: filterChoices(
				PERSONA_OPTIONS,
				rows.map((r) => r.persona)
			)
		},
		{
			key: "judge",
			title: "Judge",
			choices: judges.map((judge) => ({ value: judge, label: judgeLabel(judge) }))
		}
	];
	const columns = 4 + judges.length;

	return (
		<div className="flex flex-col gap-4 pb-6">
			<section className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
				<div className="flex flex-wrap items-center gap-3">
					<FieldSelect
						id="run-picker"
						ariaLabel="Run"
						value={runName}
						onValueChange={openRun}
						options={runs.map((run) => ({
							value: run.name,
							label: `${formatDate(run.createdAt)} · ${run.name}`
						}))}
						placeholder={runs.length ? "Choose a run" : "No runs yet"}
						className="min-w-0 flex-1 basis-72 rounded-xl"
					/>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onClick={loadRuns}
						disabled={load.status === "loading"}
						className="text-gray-600 hover:bg-gray-100 hover:text-gray-900"
					>
						<RefreshCw className={cn("size-4", load.status === "loading" && "animate-spin")} />
						Refresh
					</Button>
				</div>
				{detail && load.status === "ready" && judges.length > 0 && (
					<dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
						{judges.map((judge) => (
							<div key={judge} className="rounded-xl bg-gray-50 px-3 py-2">
								<dt className="truncate text-xs text-gray-600">{judgeLabel(judge)}</dt>
								<dd className="text-sm text-gray-900">
									<span className="text-base font-semibold tabular-nums">
										{detail.means[judge]?.mean.toFixed(2)}
									</span>{" "}
									<span className="text-xs text-gray-500">
										on {detail.means[judge]?.scored} cases
									</span>
								</dd>
							</div>
						))}
					</dl>
				)}
			</section>

			{load.status === "error" ? (
				<div
					role="alert"
					className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
				>
					<AlertCircle className="size-4 shrink-0" />
					<span className="min-w-0 flex-1">{load.error}</span>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onClick={runName ? () => openRun(runName) : loadRuns}
						className="text-red-800 hover:bg-red-100 hover:text-red-900"
					>
						Try again
					</Button>
				</div>
			) : (
				<section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
					<div className="flex flex-wrap items-center gap-2 border-b border-gray-200 p-3">
						<div className="relative min-w-0 flex-1 basis-56">
							<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-gray-400" />
							<Input
								type="search"
								aria-label="Search the case description"
								value={filters.q}
								maxLength={MAX_SEARCH_LENGTH}
								onChange={(event) =>
									setFilters((current) => ({ ...current, q: event.target.value }))
								}
								placeholder="Search the case description"
								className="h-9 rounded-lg border-gray-200 bg-white pl-9 text-sm shadow-none placeholder:text-gray-400 focus-visible:border-[#F65151] focus-visible:ring-[#F65151]/20"
							/>
						</div>
						{selects.map((select) => (
							<FieldSelect
								key={select.key}
								id={`run-filter-${select.key}`}
								ariaLabel={`Filter by ${select.title.toLowerCase()}`}
								value={filters[select.key] || ANY}
								onValueChange={setFilter(select.key)}
								options={[{ value: ANY, label: `${select.title}: all` }, ...select.choices]}
								className="w-40 rounded-lg text-sm data-[size=default]:h-9"
							/>
						))}
						{filters.judge && (
							<FieldSelect
								id="run-filter-score"
								ariaLabel="Filter by score"
								value={filters.maxScore || ANY}
								onValueChange={setFilter("maxScore")}
								options={[{ value: ANY, label: "Any score" }, ...SCORES]}
								className="w-36 rounded-lg text-sm data-[size=default]:h-9"
							/>
						)}
						<p className="text-sm text-gray-600">
							{load.status === "ready" &&
								(filtered ? `${shown.length} of ${rows.length} cases` : `${rows.length} cases`)}
						</p>
						{filtered && (
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => setFilters(EMPTY_RUN_FILTERS)}
								className="text-gray-600 hover:bg-gray-100 hover:text-gray-900"
							>
								<X className="size-4" />
								Clear filters
							</Button>
						)}
					</div>
					{/* Wide tables scroll inside the card, so the page itself never scrolls sideways. */}
					<div className="overflow-x-auto">
						<table className="w-full min-w-240 table-fixed border-collapse text-left text-sm">
							<colgroup>
								<col style={{ width: "18rem" }} />
								<col style={{ width: "9rem" }} />
								<col style={{ width: "6rem" }} />
								<col style={{ width: "6rem" }} />
								{judges.map((judge) => (
									<col key={judge} style={{ width: "6.5rem" }} />
								))}
							</colgroup>
							<thead className="bg-gray-50 text-xs text-gray-600">
								<tr className="border-b border-gray-200">
									{["Case", "Category", "Tester", "Language", ...judges.map(judgeLabel)].map(
										(title) => (
											<th
												key={title}
												scope="col"
												className="truncate px-3 py-3 font-semibold"
												title={title}
											>
												{title}
											</th>
										)
									)}
								</tr>
							</thead>
							<tbody>
								{load.status === "ready" &&
									shown.map((row) => {
										const open = openId === row.id;
										return (
											<Fragment key={row.id}>
												<tr
													onClick={() => toggle(row)}
													className={cn(
														"h-14 cursor-pointer border-b border-gray-100 align-middle hover:bg-[#FFE2E2]/30",
														open && "bg-[#FFE2E2]/30"
													)}
												>
													<td className="overflow-hidden px-3 py-2">
														{/* The button gives the row a keyboard and screen-reader handle. */}
														<button
															type="button"
															aria-expanded={open}
															onClick={(event) => {
																event.stopPropagation();
																toggle(row);
															}}
															className="flex w-full min-w-0 cursor-pointer items-start gap-1.5 text-left"
														>
															<ChevronDown
																className={cn(
																	"mt-0.5 size-4 shrink-0 text-gray-400 transition-transform",
																	open && "rotate-180"
																)}
															/>
															<span
																className="line-clamp-2 wrap-break-word text-gray-900"
																title={row.description}
															>
																<span className="font-mono text-xs text-gray-500">{row.short}</span>{" "}
																{row.description || dash}
															</span>
														</button>
													</td>
													<td className="truncate px-3 py-2 text-gray-700">
														{row.category ? optionLabel(options.categories, row.category) : dash}
													</td>
													<td className="truncate px-3 py-2 text-gray-700">
														{row.tester ? optionLabel(testers, row.tester) : dash}
													</td>
													<td className="truncate px-3 py-2 text-gray-700">
														{row.language ? optionLabel(LANGUAGE_OPTIONS, row.language) : dash}
													</td>
													{judges.map((judge) => (
														<td key={judge} className="px-3 py-2">
															<Score verdict={row.judges[judge]} />
														</td>
													))}
												</tr>
												{open && (
													<tr className="border-b border-gray-100 bg-gray-50/60">
														<td colSpan={columns} className="px-4 py-2">
															<CaseDetail row={row} judges={judges} state={caseTurns[row.id]} />
														</td>
													</tr>
												)}
											</Fragment>
										);
									})}
							</tbody>
						</table>
					</div>
					{load.status === "loading" ? (
						<p className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-gray-500">
							<Loader2 className="size-4 animate-spin" /> Loading the run…
						</p>
					) : runs.length === 0 ? (
						<p className="px-4 py-8 text-center text-sm text-gray-600">No weekly runs yet.</p>
					) : shown.length === 0 ? (
						<p className="px-4 py-8 text-center text-sm text-gray-600">
							No cases match these filters.
						</p>
					) : null}
				</section>
			)}
		</div>
	);
}
