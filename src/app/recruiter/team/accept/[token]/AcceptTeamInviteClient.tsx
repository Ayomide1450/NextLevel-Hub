"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Loader2, ShieldAlert, CheckCircle2, Users } from "lucide-react";

type State = "working" | "joined" | "needsAuth" | "needsRecruiterAccount" | "wrongAccount" | "failed";

export default function AcceptTeamInviteClient({ token }: { token: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>("working");
  const [message, setMessage] = useState("");
  const [companyName, setCompanyName] = useState("");

  useEffect(() => {
    // Attempted immediately rather than behind a button: if the recipient
    // is already signed in as the right account — the common case when a
    // colleague is already using the platform — joining should just happen.
    fetch("/api/recruiter/team/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const body = await res.json();
        if (res.ok) {
          setCompanyName(body.companyName ?? "");
          setState("joined");
          // Straight into the thing they were invited for.
          setTimeout(() => router.push("/recruiter/interview-invites"), 1500);
          return;
        }
        setMessage(body.error || "Couldn't join that team.");
        if (body.needsAuth) setState("needsAuth");
        else if (body.needsRecruiterAccount) setState("needsRecruiterAccount");
        else if (body.wrongAccount) setState("wrongAccount");
        else setState("failed");
      })
      .catch(() => {
        setMessage("Something went wrong. Please try again.");
        setState("failed");
      });
  }, [token, router]);

  const acceptPath = `/recruiter/team/accept/${token}`;

  return (
    <main className="min-h-screen bg-paper flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg">
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <Image src="/logo.png" alt="NextLevel Hub" width={30} height={30} className="rounded-lg" />
          <span className="font-display font-bold text-lg text-ink">NextLevel Hub</span>
        </div>

        <div className="bg-white border border-line rounded-2xl p-7 text-center">
          {state === "working" && (
            <>
              <Loader2 size={22} className="text-ink/35 mx-auto mb-3 animate-spin" />
              <p className="text-sm text-ink/60">Joining your team...</p>
            </>
          )}

          {state === "joined" && (
            <>
              <CheckCircle2 size={22} className="text-sage mx-auto mb-3" />
              <h1 className="font-display text-xl text-ink font-semibold mb-2">
                You&apos;ve joined {companyName || "the team"}
              </h1>
              <p className="text-sm text-ink/65">Taking you to the candidate interview results...</p>
            </>
          )}

          {state === "needsAuth" && (
            <>
              <Users size={22} className="text-gold-deep mx-auto mb-3" />
              <h1 className="font-display text-xl text-ink font-semibold mb-2">Sign in to join your team</h1>
              <p className="text-sm text-ink/65 leading-relaxed mb-5">
                Sign in with the email this invitation was sent to, and you&apos;ll be added automatically.
              </p>
              <Link
                href={`/recruiter/login?callbackUrl=${encodeURIComponent(acceptPath)}`}
                className="inline-block bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl"
              >
                Sign in
              </Link>
              <p className="text-xs text-ink/45 mt-4">
                No account yet?{" "}
                <Link href="/recruiter/signup" className="font-semibold text-ink/70 hover:underline">
                  Create a recruiter account
                </Link>{" "}
                with that email, then open this link again.
              </p>
            </>
          )}

          {(state === "needsRecruiterAccount" || state === "wrongAccount" || state === "failed") && (
            <>
              <ShieldAlert size={22} className="text-coral mx-auto mb-3" />
              <h1 className="font-display text-xl text-ink font-semibold mb-2">
                {state === "wrongAccount" ? "Wrong account" : "Couldn't join"}
              </h1>
              <p className="text-sm text-ink/65 leading-relaxed">{message}</p>
              {state === "needsRecruiterAccount" && (
                <Link
                  href="/recruiter/signup"
                  className="inline-block bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl mt-5"
                >
                  Create a recruiter account
                </Link>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
