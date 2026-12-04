import { useEffect, useRef, useState } from "react";
import { FlaskConical, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { activeTurns } from "@/lib/test-cases/draft";
import {
	fetchJudges,
	judgeConversation,
	judgeLabel,
	type JudgeOption,
	type TestVerdict
} from "@/lib/test-cases/runs";
import type { TestCaseDraft } from "@/lib/test-cases/types";
import { FieldSelect } from "./field-select";
import { ScoreChip } from "./runs-view";

type Result =
	| { status: "idle" }
	| { status: "running" }
	| { status: "done"; judge: string; verdict: TestVerdict }
	| { status: "error"; error: string };

// A judge on the conversation being written, to see how it reads an input before (or instead
// of) sending it as a test case. Its answers count as the bot's replies. Nothing is saved. It
// shows only where the server has the judges.
export function DraftJudge({ draft }: { draft: TestCaseDraft }) {
	const [judges, setJudges] = useState<JudgeOption[]>([]);
	const [judge, setJudge] = useState("");
	const [result, setResult] = useState<Result>({ status: "idle" });
	// A verdict is about the conversation it was given: an edit drops it, and an answer for an
	// older version of the draft is not shown.
	const asked = useRef(0);
	useEffect(() => {
		asked.current++;
		setResult({ status: "idle" });
	}, [draft]);
	useEffect(() => {
		fetchJudges()
			.then(setJudges)
			.catch(() => setJudges([]));
	}, []);

	if (judges.length === 0) return null;
	const turns = activeTurns(draft).map((turn) => ({
		role: turn.role,
		content: turn.content.trim()
	}));
	const ready =
		turns.some((turn) => turn.role === "user") &&
		turns.some((turn) => turn.role === "assistant") &&
		turns.every((turn) => turn.content);

	const run = () => {
		const id = ++asked.current;
		setResult({ status: "running" });
		judgeConversation(judge, turns, draft.language ?? "en", draft.persona ?? "farmer")
			.then((verdict) => id === asked.current && setResult({ status: "done", judge, verdict }))
			.catch(
				(error: unknown) =>
					id === asked.current &&
					setResult({
						status: "error",
						error: error instanceof Error ? error.message : "The judge did not answer. Try again."
					})
			);
	};

	return (
		<section className="flex flex-col gap-3 rounded-2xl border border-dashed border-gray-300 bg-white px-4 py-3">
			<h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
				<FlaskConical className="size-4 text-[#C53030]" />
				Try a judge on this conversation
			</h2>
			<p className="text-sm text-gray-600">
				The answers above count as the bot's replies, so you can see how a judge scores any answer,
				good or bad. Nothing is saved.
			</p>
			<div className="flex flex-wrap items-center gap-2">
				<FieldSelect
					id="draft-judge"
					ariaLabel="Judge to try"
					value={judge}
					onValueChange={setJudge}
					options={judges.map((option) => ({
						value: option.id,
						label:
							option.version === null
								? judgeLabel(option.id)
								: `${judgeLabel(option.id)} · v${option.version}`
					}))}
					placeholder="Choose a judge"
					className="w-56 rounded-lg text-sm data-[size=default]:h-9"
				/>
				<Button
					type="button"
					size="sm"
					disabled={!judge || !ready || result.status === "running"}
					onClick={run}
					className="rounded-full bg-[#F65151] text-white hover:bg-[#D93B3B]"
				>
					{result.status === "running" && <Loader2 className="size-4 animate-spin" />}
					Run judge
				</Button>
				{!ready && (
					<span className="text-xs text-gray-500">
						Needs a question and an answer, with no empty turn.
					</span>
				)}
			</div>
			{result.status === "done" && (
				<p className="flex gap-2 text-sm text-gray-800">
					<ScoreChip score={result.verdict.score} title={result.verdict.reason} />
					<span className="min-w-0 flex-1">
						<span className="font-semibold text-gray-900">
							{judgeLabel(result.judge)}
							{result.verdict.promptVersion !== null &&
								` (prompt v${result.verdict.promptVersion})`}
							:
						</span>{" "}
						{result.verdict.reason || "No reason given."}
					</span>
				</p>
			)}
			{result.status === "error" && (
				<p role="alert" className="text-sm text-red-700">
					{result.error}
				</p>
			)}
		</section>
	);
}
