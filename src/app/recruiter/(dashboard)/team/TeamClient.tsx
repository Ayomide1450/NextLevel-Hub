"use client";
import { useCallback, useEffect, useState } from "react";
import { Users, Mail, Loader2, ShieldAlert, CheckCircle2, Clock, Trash2 } from "lucide-react";

type Member = {
  id: string;
  name: string | null;
  email: string;
  accessLevel: string;
  createdAt: string;
};

type PendingInvite = {
  id: string;
  email: string;
  accessLevel: string;
  createdAt: string;
  expiresAt: string;
};

type Payload = {
  companyName: string;
  canManageTeam: boolean;
  canInviteCandidates: boolean;
  members: Member[];
  invites: PendingInvite[];
};

const ACCESS_LABELS: Record<string, string> = {
  FULL: "Full access — invite candidates and view results",
  MEMBER: "Full access (legacy)",
  VIEWER: "Can view results only",
};

function accessValue(level: string): "FULL" | "VIEWER" {
  return level === "VIEWER" ? "VIEWER" : "FULL";
}

export default function TeamClient() {
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState("");
  const [email, setEmail] = useState("");
  const [accessLevel, setAccessLevel] = useState("FULL");
  const [submitting, setSubmitting] = useState(false);
  const [updatingMemberId, setUpdatingMemberId] = useState("");
  const [removingMemberId, setRemovingMemberId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    fetch("/api/recruiter/team")
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Couldn't load your team.");
        return body as Payload;
      })
      .then(setData)
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Something went wrong."));
  }, []);

  useEffect(load, [load]);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError("");
    setNotice("");

    try {
      const res = await fetch("/api/recruiter/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, accessLevel }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't send that invitation.");
      setNotice(`Invitation sent to ${email}.`);
      setEmail("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  }

  async function updateAccess(memberId: string, nextAccessLevel: string) {
    if (updatingMemberId || removingMemberId) return;
    setUpdatingMemberId(memberId);
    setError("");
    setNotice("");

    try {
      const res = await fetch(`/api/recruiter/team/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessLevel: nextAccessLevel }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't change their access.");
      setNotice(nextAccessLevel === "FULL" ? "Full access enabled." : "Access changed to view-only.");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setUpdatingMemberId("");
    }
  }

  async function removeMember(memberId: string, label: string) {
    if (updatingMemberId || removingMemberId) return;
    if (!window.confirm(`Remove ${label} from this workspace? They will lose access immediately.`)) return;

    setRemovingMemberId(memberId);
    setError("");
    setNotice("");

    try {
      const res = await fetch(`/api/recruiter/team/${memberId}`, { method: "DELETE" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't remove them.");
      setNotice(`${label} removed from the team.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setRemovingMemberId("");
    }
  }

  if (loadError) {
    return (
      <div className="max-w-3xl">
        <h1 className="font-display text-2xl text-ink font-semibold mb-4">Team</h1>
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-xl px-4 py-3 text-sm">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          {loadError}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <h1 className="font-display text-2xl text-ink font-semibold mb-1">Team</h1>
      <p className="text-ink/65 text-sm mb-6 max-w-xl">
        Give colleagues access to {data?.companyName ?? "your"} candidate interview results — scores, transcripts,
        recordings and integrity notes. Full access also lets them invite candidates. They won&apos;t need to verify
        the company again.
      </p>

      {notice && (
        <div className="flex items-start gap-2 text-sage bg-sage/10 border border-sage/30 rounded-xl px-4 py-3 text-sm mb-5">
          <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
          {notice}
        </div>
      )}

      {data?.canManageTeam && (
        <form onSubmit={invite} className="bg-white border border-line rounded-2xl p-6 mb-6">
          <h2 className="font-display text-lg text-ink font-semibold mb-4">Invite a colleague</h2>

          <div className="grid sm:grid-cols-[1fr_auto] gap-3 items-end">
            <div>
              <label htmlFor="team-email" className="block text-xs font-semibold text-ink/70 mb-1">
                Work email<span className="text-coral ml-0.5">*</span>
              </label>
              <input
                id="team-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="colleague@company.com"
                className="w-full border border-line-2 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
              />
            </div>
            <div>
              <label htmlFor="team-access" className="block text-xs font-semibold text-ink/70 mb-1">
                Access
              </label>
              <select
                id="team-access"
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value)}
                className="w-full border border-line-2 rounded-lg px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:border-gold"
              >
                <option value="FULL">Full access — invite candidates and view results</option>
                <option value="VIEWER">Can view results only</option>
              </select>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3.5 py-2.5 text-sm mt-4">
              <ShieldAlert size={15} className="shrink-0 mt-0.5" />
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !email}
            className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl mt-4 disabled:opacity-50"
          >
            {submitting ? <Loader2 size={15} className="animate-spin" /> : <Mail size={15} />}
            {submitting ? "Sending..." : "Send invitation"}
          </button>
        </form>
      )}

      {!data && !loadError && <p className="text-sm text-ink/40">Loading...</p>}

      {data && (
        <div className="bg-white border border-line rounded-2xl divide-y divide-line">
          <div className="px-5 py-4 flex items-center gap-2">
            <Users size={15} className="text-ink/35" />
            <span className="text-sm font-semibold text-ink">
              {data.members.length + 1} {data.members.length === 0 ? "person" : "people"}
            </span>
          </div>

          <div className="px-5 py-4 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink truncate">You</p>
              <p className="text-xs text-ink/50">{data.canManageTeam ? "Workspace owner" : "Team member"}</p>
            </div>
          </div>

          {data.members.map((m) => (
            <div key={m.id} className="px-5 py-4 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-ink truncate">{m.name || m.email}</p>
                <p className="text-xs text-ink/50 truncate">{m.name ? m.email : "Invited colleague"}</p>
              </div>
              {data.canManageTeam ? (
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label={`Access for ${m.name || m.email}`}
                    value={accessValue(m.accessLevel)}
                    onChange={(e) => updateAccess(m.id, e.target.value)}
                    disabled={updatingMemberId === m.id || removingMemberId === m.id}
                    className="border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:border-gold disabled:opacity-50"
                  >
                    <option value="FULL">Full access</option>
                    <option value="VIEWER">View only</option>
                  </select>
                  <button
                    type="button"
                    aria-label={`Remove ${m.name || m.email}`}
                    title="Remove from team"
                    onClick={() => removeMember(m.id, m.name || m.email)}
                    disabled={updatingMemberId === m.id || removingMemberId === m.id}
                    className="text-ink/45 hover:text-coral disabled:opacity-50"
                  >
                    {removingMemberId === m.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  </button>
                </div>
              ) : (
                <span className="text-xs text-ink/50 shrink-0">{ACCESS_LABELS[m.accessLevel] ?? m.accessLevel}</span>
              )}
            </div>
          ))}

          {data.invites.map((i) => (
            <div key={i.id} className="px-5 py-4 flex items-center gap-3 bg-muted/30">
              <Clock size={14} className="text-ink/30 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-ink/70 truncate">{i.email}</p>
                <p className="text-xs text-ink/45">
                  Invitation pending · {ACCESS_LABELS[accessValue(i.accessLevel)] ?? i.accessLevel}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
