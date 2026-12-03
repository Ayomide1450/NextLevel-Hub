import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

/**
 * The recruiter sales page.
 *
 * Two rules for anything added here, both learned the hard way:
 *
 * 1. **Every claim must be true of shipped code.** This page previously said
 *    listings were "free for the first 3" — a limit that existed nowhere in
 *    the codebase, advertising a paid tier that did not exist either. Nothing
 *    on the page may describe a boundary, a price or a cap that isn't enforced.
 *
 * 2. **Lead with screening, not the job board.** The board is the commodity
 *    half; the AI interview, the assessment battery and the defensible scoring
 *    trail are what nobody else in this market has. For months this page
 *    described only the board, which made the product look like a competitor
 *    to a free classifieds site.
 */

const STEPS = [
  {
    step: "01",
    title: "Post the role, or bring your own candidates",
    desc: "List an opening on our board and collect applicants, or invite people you sourced yourself off LinkedIn. Candidates you invite directly don't need a NextLevel Hub account — they get an emailed link and one button.",
  },
  {
    step: "02",
    title: "AI first-round interview",
    desc: "An AI interviewer asks each candidate questions generated from your own job description, one at a time. You get the video, a full transcript, and written notes per answer — for every applicant, at the same depth, without booking a single calendar slot.",
  },
  {
    step: "03",
    title: "Role-specific timed assessment",
    desc: "A four-section battery: English and verbal reasoning, quantitative reasoning, a work-style profile, and a role-specific section written for your exact role. Around 64 items in about an hour, each section on its own clock.",
  },
  {
    step: "04",
    title: "Decide, with a record you can defend",
    desc: "Shortlist, reject or hire from one pipeline. Every stage change records who made it and why, so \"how did this candidate end up here?\" stays answerable months later.",
  },
];

const DIFFERENTIATORS = [
  {
    title: "You approve every test before it is sent",
    desc: "The AI writes a draft; nothing reaches a candidate until a human on your team has read and approved the question set. Generation and sending are deliberately two separate steps.",
  },
  {
    title: "Every candidate for a role sits the same paper",
    desc: "The question set is fixed per role and copied onto each candidate at send time, so it can't change underneath someone mid-process. Comparing people on different questions isn't a comparison.",
  },
  {
    title: "Scores are layered, never one number",
    desc: "Automatic marks, an AI suggestion, and your reviewer's override are stored separately with the reviewer's name on it. The final score is only ever written by a person — including when the answer is \"the model said 6 and our reviewer made it 9\".",
  },
  {
    title: "Integrity context, not accusations",
    desc: "We report tab switches, pasted text, answer timing and on-camera presence as observational context. There is no \"cheated\" flag, thresholds are forgiving, and an unmonitored interview is shown as unmonitored rather than clean.",
  },
  {
    title: "Nothing on the candidate's critical path calls an AI provider",
    desc: "Three of the four assessment sections come from fixed banks and the role section is generated before anything is sent. A provider outage cannot interrupt someone sitting your test.",
  },
  {
    title: "Your whole hiring team, one workspace",
    desc: "Invite colleagues to read candidate reports. They inherit your company verification, and a forwarded invite link grants nothing — the accepting account's email has to match.",
  },
];

export default function ForRecruitersPage() {
  return (
    <div>
      <Navbar />
      <main>
        <section className="max-w-[900px] mx-auto px-6 sm:px-8 pt-14 pb-10">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">For Recruiters</div>
          <h1 className="font-display text-[34px] sm:text-[42px] leading-[1.1] text-ink font-semibold mt-3 mb-5 max-w-[640px]">
            Interview every applicant properly. Not just the ten you had time for.
          </h1>
          <p className="text-ink/65 text-[15.5px] leading-7 max-w-[620px] mb-8">
            NextLevel Hub runs your first round for you: an AI interview built from your job description,
            then a timed, role-specific assessment. You read transcripts, scores and recordings instead of
            sitting through screening calls — and you reach a shortlist with a record that holds up if a
            rejection is ever questioned.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/recruiter/signup"
              className="inline-block bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl"
            >
              Create a recruiter account
            </Link>
            <Link
              href="/contact"
              className="inline-block border border-line-2 text-ink font-semibold text-sm px-6 py-3 rounded-xl"
            >
              Talk to us about your hiring
            </Link>
          </div>
          <p className="text-xs text-ink/45 mt-4 max-w-[560px]">
            Free while we grow. Company verification is reviewed by our team before you can contact
            candidates — because this platform emails strangers on your behalf.
          </p>
        </section>

        <section className="max-w-[900px] mx-auto px-6 sm:px-8 py-10 border-t border-line">
          <h2 className="font-display text-[26px] text-ink font-semibold mb-8">How it works</h2>
          <div className="grid sm:grid-cols-2 gap-5">
            {STEPS.map((s) => (
              <div key={s.step} className="bg-white border border-line rounded-2xl p-6">
                <div className="font-mono text-[11px] text-gold-deep mb-2">{s.step}</div>
                <h3 className="font-display text-[17px] text-ink font-semibold mb-2">{s.title}</h3>
                <p className="text-[13.5px] text-ink/65 leading-6">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="max-w-[900px] mx-auto px-6 sm:px-8 py-10 border-t border-line">
          <h2 className="font-display text-[26px] text-ink font-semibold mb-2">
            Why this is defensible, and not just fast
          </h2>
          <p className="text-ink/65 text-[15px] leading-7 max-w-[620px] mb-8">
            Automated screening is easy to build badly. These are the decisions we made so a candidate you
            reject — or a regulator, or your own legal team — can be shown exactly how you got there.
          </p>
          <div className="grid sm:grid-cols-2 gap-5">
            {DIFFERENTIATORS.map((d) => (
              <div key={d.title} className="bg-white border border-line rounded-2xl p-6">
                <h3 className="font-display text-[16px] text-ink font-semibold mb-2">{d.title}</h3>
                <p className="text-[13.5px] text-ink/65 leading-6">{d.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="max-w-[900px] mx-auto px-6 sm:px-8 py-10 border-t border-line">
          <h2 className="font-display text-[26px] text-ink font-semibold mb-6">Also included</h2>
          <div className="grid sm:grid-cols-3 gap-5">
            {[
              {
                title: "Candidate search",
                desc: "Find candidates who've opted in to recruiter search — by skills, education and career interests — before they've applied to anything.",
              },
              {
                title: "Applicant pipeline",
                desc: "Track everyone through each stage, message candidates directly on the application, and see which of your emails actually reached them.",
              },
              {
                title: "Analytics",
                desc: "Applicant volume, stage conversion and assessment outcomes across your roles.",
              },
            ].map((f) => (
              <div key={f.title} className="bg-white border border-line rounded-2xl p-6">
                <h3 className="font-display text-[16px] text-ink font-semibold mb-2">{f.title}</h3>
                <p className="text-[13.5px] text-ink/65 leading-6">{f.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="max-w-[900px] mx-auto px-6 sm:px-8 py-12 border-t border-line">
          <h2 className="font-display text-[26px] text-ink font-semibold mb-3">What candidates are told</h2>
          <p className="text-ink/65 text-[15px] leading-7 max-w-[620px] mb-4">
            Before a candidate enters an interview they are told, on screen, that it is recorded as video
            and shared with your company together with a transcript, and what integrity context is noted.
            Recordings are deleted automatically after 180 days. Nothing is collected from them that they
            weren&apos;t shown first.
          </p>
          <p className="text-ink/65 text-[15px] leading-7 max-w-[620px]">
            That matters to you as much as to them: candidates who felt handled fairly are the ones who
            accept your offers, and consent you can point to is consent you can rely on. The full detail is
            in our{" "}
            <Link href="/privacy" className="text-teal font-semibold">
              privacy policy
            </Link>
            .
          </p>
          <Link
            href="/recruiter/signup"
            className="inline-block mt-8 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl"
          >
            Create a recruiter account
          </Link>
        </section>
      </main>
      <Footer />
    </div>
  );
}
