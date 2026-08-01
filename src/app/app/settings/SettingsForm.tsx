"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { signOut, useSession } from "next-auth/react";
import "react-phone-number-input/style.css";
import { COUNTRIES, EDUCATION_LEVELS, CAREER_INTERESTS, GENDER_OPTIONS } from "@/lib/options";

// react-phone-number-input ships per-country calling-code/format metadata for
// every country in the world (~53 kB gzipped even at its smallest built-in
// size) — by far the single biggest thing in this page's JS, for one form
// field. Loading it as its own chunk on mount, instead of bundled into the
// page's initial JS, keeps that weight off this page's First Load JS and
// lets the rest of the settings form become interactive without waiting on it.
const PhoneInput = dynamic(() => import("react-phone-number-input"), {
  ssr: false,
  loading: () => <div className="phone-input-field h-[42px] rounded-lg bg-muted animate-pulse" />,
});

export default function SettingsForm({
  name,
  email,
  image,
  gender,
  phone,
  country,
  education,
  careerInterests,
  portfolioUrl,
  linkedinUrl,
  discoverableByRecruiters,
  resumeSignedUrl,
}: {
  name: string;
  email: string;
  image: string | null;
  gender: string;
  phone: string;
  country: string;
  education: string;
  careerInterests: string[];
  portfolioUrl: string;
  linkedinUrl: string;
  discoverableByRecruiters: boolean;
  resumeSignedUrl: string | null;
}) {
  const { update: updateSession } = useSession();
  const [form, setForm] = useState({ gender, phone, country, education, portfolioUrl, linkedinUrl, discoverableByRecruiters });
  const [interests, setInterests] = useState<string[]>(careerInterests);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [loggingOutEverywhere, setLoggingOutEverywhere] = useState(false);
  const [showEmailChange, setShowEmailChange] = useState(false);
  const [emailChangePassword, setEmailChangePassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [changingEmail, setChangingEmail] = useState(false);
  const [emailChangeError, setEmailChangeError] = useState("");
  const [emailChangeSent, setEmailChangeSent] = useState("");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [currentResumeUrl, setCurrentResumeUrl] = useState(resumeSignedUrl);
  const [currentAvatar, setCurrentAvatar] = useState(image);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const toggleInterest = (i: string) =>
    setInterests((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]));

  async function handleSave() {
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      // name is intentionally never sent — it's locked at signup, same as email.
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, careerInterests: interests }),
      });
      if (!res.ok) throw new Error();
      setSaved(true);
    } catch {
      setError("Couldn't save your changes. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleResumeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setResumeFile(file);
    setUploadingResume(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/profile/resume", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setCurrentResumeUrl(data.signedUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload your resume.");
      setResumeFile(null);
    } finally {
      setUploadingResume(false);
    }
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/profile/avatar", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setCurrentAvatar(data.url);
      // Push the new image into the JWT so the topbar updates without a re-login.
      await updateSession({ image: data.url });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload your photo.");
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleChangeEmail() {
    setEmailChangeError("");
    setChangingEmail(true);
    try {
      const res = await fetch("/api/account/change-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: emailChangePassword, newEmail }),
      });
      const data = await res.json();
      if (!res.ok) {
        setEmailChangeError(data.error || "Something went wrong.");
        return;
      }
      setEmailChangeSent(data.message);
    } catch {
      setEmailChangeError("Network error. Please try again.");
    } finally {
      setChangingEmail(false);
    }
  }

  async function handleLogoutEverywhere() {
    setLoggingOutEverywhere(true);
    try {
      await fetch("/api/account/logout-everywhere", { method: "POST" });
    } finally {
      await signOut({ callbackUrl: "/login" }); // this device's own session just got invalidated too
    }
  }

  async function handleDelete() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch("/api/account", { method: "DELETE" });
      if (!res.ok) throw new Error();
      await signOut({ callbackUrl: "/" });
    } catch {
      setError("Couldn't delete your account. Please try again.");
      setDeleting(false);
      setConfirming(false);
    }
  }

  return (
    <>
      <div className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h3 className="text-base font-semibold text-ink mb-4">Profile photo</h3>
        <div className="flex items-center gap-4">
          {currentAvatar ? (
            <div className="relative w-16 h-16 rounded-full overflow-hidden border border-line">
              <Image src={currentAvatar} alt="Profile photo" fill sizes="64px" className="object-cover" />
            </div>
          ) : (
            <div className="w-16 h-16 rounded-full bg-gold flex items-center justify-center font-display font-bold text-lg text-ink">
              {name.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase() || "?"}
            </div>
          )}
          <label className="text-sm font-semibold text-teal cursor-pointer">
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarChange} className="hidden" />
            {uploadingAvatar ? "Uploading..." : "Change photo"}
          </label>
        </div>
      </div>

      <div className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h3 className="text-base font-semibold text-ink mb-4">Account</h3>
        <div className="space-y-3.5">
          <div>
            <label htmlFor="settings-name" className="text-xs font-semibold text-ink/70 mb-1.5 block">Full name</label>
            <input
              id="settings-name"
              defaultValue={name}
              disabled
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-muted text-ink/50"
            />
            <p className="text-xs text-ink/40 mt-1">
              Your name is set at signup and can&apos;t be changed here — contact support if it needs correcting.
            </p>
          </div>
          <div>
            <label htmlFor="settings-email" className="text-xs font-semibold text-ink/70 mb-1.5 block">Email</label>
            <input
              id="settings-email"
              defaultValue={email}
              disabled
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-muted text-ink/50"
            />
            {!showEmailChange ? (
              <button
                type="button"
                onClick={() => setShowEmailChange(true)}
                className="text-xs text-teal font-semibold mt-1.5"
              >
                Change email
              </button>
            ) : (
              <div className="mt-2.5 p-3.5 bg-muted rounded-xl space-y-2.5">
                {emailChangeError && <p role="alert" aria-live="polite" className="text-xs text-coral">{emailChangeError}</p>}
                {emailChangeSent ? (
                  <p className="text-xs text-teal">{emailChangeSent}</p>
                ) : (
                  <>
                    <input
                      aria-label="Current password"
                      type="password"
                      autoComplete="current-password"
                      placeholder="Current password"
                      value={emailChangePassword}
                      onChange={(e) => setEmailChangePassword(e.target.value)}
                      className="w-full border-[1.5px] border-line-2 rounded-lg px-3 py-2 text-sm"
                    />
                    <input
                      aria-label="New email address"
                      type="email"
                      autoComplete="email"
                      placeholder="New email address"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      className="w-full border-[1.5px] border-line-2 rounded-lg px-3 py-2 text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleChangeEmail}
                        disabled={changingEmail}
                        className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
                      >
                        {changingEmail ? "Sending..." : "Send confirmation link"}
                      </button>
                      <button
                        type="button"
                        onClick={() => { setShowEmailChange(false); setEmailChangeError(""); }}
                        className="text-ink/50 text-xs font-semibold px-3.5 py-2"
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="settings-gender" className="text-xs font-semibold text-ink/70 mb-1.5 block">Gender</label>
              <select
                id="settings-gender"
                value={form.gender}
                onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))}
                className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white"
              >
                <option value="">Select</option>
                {GENDER_OPTIONS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="settings-phone" className="text-xs font-semibold text-ink/70 mb-1.5 block">Phone</label>
              <PhoneInput
                id="settings-phone"
                international
                defaultCountry="NG"
                value={form.phone}
                onChange={(value) => setForm((f) => ({ ...f, phone: value || "" }))}
                className="phone-input-field"
              />
            </div>
          </div>
          <div>
            <label htmlFor="settings-country" className="text-xs font-semibold text-ink/70 mb-1.5 block">Country</label>
            <select
              id="settings-country"
              value={form.country}
              onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white"
            >
              <option value="">Select a country</option>
              {COUNTRIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="settings-education" className="text-xs font-semibold text-ink/70 mb-1.5 block">Highest qualification</label>
            <select
              id="settings-education"
              value={form.education}
              onChange={(e) => setForm((f) => ({ ...f, education: e.target.value }))}
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white"
            >
              <option value="">Select a qualification</option>
              {EDUCATION_LEVELS.map((e) => (
                <option key={e} value={e}>{e}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="settings-portfolio" className="text-xs font-semibold text-ink/70 mb-1.5 block">Portfolio website</label>
            <input
              id="settings-portfolio"
              type="url"
              autoComplete="url"
              value={form.portfolioUrl}
              onChange={(e) => setForm((f) => ({ ...f, portfolioUrl: e.target.value }))}
              placeholder="https://yourportfolio.com"
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="settings-linkedin" className="text-xs font-semibold text-ink/70 mb-1.5 block">LinkedIn</label>
            <input
              id="settings-linkedin"
              type="url"
              value={form.linkedinUrl}
              onChange={(e) => setForm((f) => ({ ...f, linkedinUrl: e.target.value }))}
              placeholder="https://linkedin.com/in/you"
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Career interests</label>
            <div className="flex flex-wrap gap-2">
              {CAREER_INTERESTS.map((i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => toggleInterest(i)}
                  className={`text-sm px-3.5 py-1.5 rounded-full border-[1.5px] ${
                    interests.includes(i) ? "bg-ink text-white border-ink" : "border-line-2 text-ink/65"
                  }`}
                >
                  {i}
                </button>
              ))}
            </div>
          </div>
          <div className="pt-1 border-t border-line">
            <label className="flex items-center gap-3 cursor-pointer pt-3.5">
              <input
                type="checkbox"
                checked={form.discoverableByRecruiters}
                onChange={(e) => setForm((f) => ({ ...f, discoverableByRecruiters: e.target.checked }))}
                className="w-[18px] h-[18px] accent-teal flex-shrink-0"
              />
              <span className="text-sm font-medium text-ink">Make my profile discoverable to recruiters</span>
            </label>
            <p className="text-xs text-ink/40 mt-1.5 ml-[30px]">
              Off by default. Recruiters can find you in candidate search even before you apply — only your skills,
              education, and career interests are ever shown, never your contact details.
            </p>
          </div>
        </div>
        {error && <p role="alert" aria-live="polite" className="text-coral text-[13px] mt-3">{error}</p>}
        <button
          onClick={handleSave}
          disabled={saving}
          className="mt-4 bg-ink text-white font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60"
        >
          {saving ? "Saving..." : saved ? "Saved ✓" : "Save changes"}
        </button>
      </div>

      <div className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h3 className="text-base font-semibold text-ink mb-4">Resume</h3>
        {currentResumeUrl && (
          <a href={currentResumeUrl} target="_blank" rel="noreferrer" className="text-sm text-teal font-semibold block mb-3">
            View current resume →
          </a>
        )}
        <label className="block border-2 border-dashed border-line-2 rounded-xl p-6 text-center text-sm text-ink/50 cursor-pointer hover:border-ink/30">
          <input type="file" accept=".pdf,.doc,.docx" onChange={handleResumeChange} className="hidden" />
          {uploadingResume
            ? "Uploading..."
            : resumeFile
            ? `✓ ${resumeFile.name} uploaded`
            : currentResumeUrl
            ? "Click to replace with a new file"
            : "Click to upload your resume (PDF or Word, 5MB max)"}
        </label>
      </div>

      <div className="bg-white border border-line rounded-2xl p-6 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-ink">Session</h3>
          <p className="text-sm text-ink/50 truncate">Signed in as {email}</p>
        </div>
        <div className="flex gap-4 shrink-0">
          <button
            onClick={handleLogoutEverywhere}
            disabled={loggingOutEverywhere}
            className="text-sm font-semibold text-ink/70 hover:text-coral disabled:opacity-60"
          >
            {loggingOutEverywhere ? "Logging out..." : "Log out everywhere"}
          </button>
          <button
            onClick={() => signOut({ callbackUrl: "/" })}
            className="text-sm font-semibold text-ink/70 hover:text-coral"
          >
            Log out
          </button>
        </div>
      </div>

      <div className="bg-white border border-line rounded-2xl p-6">
        <h3 className="text-base font-semibold text-ink mb-2">Your data</h3>
        <p className="text-sm text-ink/50 mb-3">Download a copy of everything stored about your account.</p>
        <a href="/api/account/export" download className="text-teal text-sm font-semibold">Download my data</a>
      </div>

      <div className="bg-white border border-coral/30 rounded-2xl p-6">
        <h3 className="text-base font-semibold text-coral mb-2">Danger zone</h3>
        <p className="text-sm text-ink/50 mb-3">Deleting your account is permanent and cannot be undone.</p>
        <button
          onClick={handleDelete}
          disabled={deleting}
          className="border-[1.5px] border-coral text-coral font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60"
        >
          {deleting ? "Deleting..." : confirming ? "Click again to confirm — this can't be undone" : "Delete account"}
        </button>
        {confirming && !deleting && (
          <button onClick={() => setConfirming(false)} className="ml-3 text-sm text-ink/50 font-semibold">
            Cancel
          </button>
        )}
      </div>
    </>
  );
}
