import { useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TestCaseApiError } from "@/lib/test-cases/api";
import type { DatasetRow } from "@/lib/test-cases/dataset";
import { activeTurns, hasErrors, validateDraft } from "@/lib/test-cases/draft";
import { editBody, editFromRow, saveEdit } from "@/lib/test-cases/edit";
import type { TestCaseDraft, TestCaseIssue } from "@/lib/test-cases/types";
import { DetailsForm } from "./details-form";
import { TurnEditor } from "./turn-editor";

type CaseEditorProps = {
	row: DatasetRow;
	// The tester picked above the table; sent as by.
	submittedBy: string;
	onSaved: () => void;
	onCancel: () => void;
};

// One case of the dataset, edited in place with the Write tab's editors.
export function CaseEditor({ row, submittedBy, onSaved, onCancel }: CaseEditorProps) {
	const [edit, setEdit] = useState(() => editFromRow(row));
	// The case as it was when editing began: saving over a newer copy is refused.
	const [base] = useState(row.updatedAt);
	// Errors stay quiet until the first save, as in the Write tab.
	const [attempted, setAttempted] = useState(false);
	const [saving, setSaving] = useState(false);
	const [serverIssues, setServerIssues] = useState<TestCaseIssue[]>([]);

	// eslint-disable-next-line no-unused-vars
	const onChange = (update: (draft: TestCaseDraft) => TestCaseDraft) => {
		setEdit((current) => ({ ...current, draft: update(current.draft) }));
		setServerIssues([]);
	};
	const issues = useMemo<TestCaseIssue[]>(
		() => [
			...validateDraft(edit.draft, { answersInARow: row.source === "chat" }),
			...(submittedBy
				? []
				: [
						{
							level: "error" as const,
							message: "Choose your name in the Tester box above the table."
						}
					])
		],
		[edit.draft, row.source, submittedBy]
	);
	const shownIssues = [
		...(attempted ? issues : issues.filter((issue) => issue.level === "warning")),
		...serverIssues
	];
	const errorTurnIds = new Set(
		[...(attempted ? issues : []), ...serverIssues].flatMap((issue) =>
			issue.turnId ? [issue.turnId] : []
		)
	);

	const save = async () => {
		setAttempted(true);
		if (hasErrors(issues)) return;
		setSaving(true);
		setServerIssues([]);
		try {
			await saveEdit(row.id, editBody(edit, row, submittedBy, base));
			onSaved();
		} catch (error) {
			const kept = activeTurns(edit.draft);
			setServerIssues(
				error instanceof TestCaseApiError && error.fieldErrors.length > 0
					? error.fieldErrors.map(({ loc, msg }) => {
							// ["turns", 2, "content"]: the third turn that was sent.
							const index = loc[0] === "turns" && typeof loc[1] === "number" ? loc[1] : -1;
							return { level: "error" as const, message: msg, turnId: kept[index]?.id };
						})
					: [
							{
								level: "error",
								message: error instanceof Error ? error.message : "Couldn't save. Try again."
							}
						]
			);
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className="flex max-w-3xl flex-col gap-4 py-2">
			<p className="text-sm text-gray-600">
				Numbers and codes shown as ******1234 or [code] are hidden here, not lost: left in place,
				they keep their value when you save.
			</p>
			<TurnEditor draft={edit.draft} onChange={onChange} errorTurnIds={errorTurnIds} />
			<DetailsForm draft={edit.draft} onChange={onChange} showErrors={attempted} />
			{shownIssues.length > 0 && (
				<div role="status" className="flex flex-col gap-2">
					{shownIssues.map((issue) => {
						const Icon = issue.level === "error" ? AlertCircle : AlertTriangle;
						return (
							<div
								key={`${issue.turnId ?? ""}${issue.message}`}
								className={
									issue.level === "error"
										? "flex gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
										: "flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
								}
							>
								<Icon className="mt-0.5 size-4 shrink-0" />
								{issue.message}
							</div>
						);
					})}
				</div>
			)}
			<div className="flex flex-wrap gap-2">
				<Button
					type="button"
					onClick={() => void save()}
					disabled={saving}
					className="rounded-full bg-[#F65151] text-white hover:bg-[#D93B3B]"
				>
					{saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
					{saving ? "Saving…" : "Save changes"}
				</Button>
				<Button
					type="button"
					variant="outline"
					onClick={onCancel}
					disabled={saving}
					className="rounded-full"
				>
					Cancel
				</Button>
			</div>
		</div>
	);
}
