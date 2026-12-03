import { useState } from "react";
import { Loader2, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signIn } from "@/lib/test-cases/sign-in";

// Shown until the tester signs in. Sign-in opens in a small window, so the chat and the
// drafts on this page stay as they are.
export function SignInCard() {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const start = () => {
		setBusy(true);
		setError("");
		signIn()
			.catch((failure: unknown) =>
				setError(failure instanceof Error ? failure.message : "Sign-in did not finish. Try again.")
			)
			.finally(() => setBusy(false));
	};

	return (
		<div className="flex flex-col items-center gap-3 rounded-2xl border border-gray-200 bg-white px-6 py-10 text-center shadow-sm">
			<LogIn className="size-10 text-[#F65151]" />
			<p className="text-base font-semibold text-gray-900">Sign in to add and review test cases</p>
			<p className="max-w-md text-sm text-gray-600">
				Use your Amul dev tools account. It opens in a small window, so your chat and drafts here
				stay as they are.
			</p>
			{error && (
				<p role="alert" className="max-w-md text-sm text-red-700">
					{error}
				</p>
			)}
			<Button
				type="button"
				onClick={start}
				disabled={busy}
				className="min-h-11 rounded-full bg-[#F65151] px-6 text-white hover:bg-[#D93B3B]"
			>
				{busy ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
				Sign in
			</Button>
		</div>
	);
}
