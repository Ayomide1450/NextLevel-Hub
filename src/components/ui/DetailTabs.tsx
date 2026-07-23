"use client";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";

const tabs = [
  { key: "overview", label: "Overview" },
  { key: "eligibility", label: "Eligibility" },
  { key: "benefits", label: "Benefits" },
  { key: "apply", label: "How to apply" },
];

export default function DetailTabs() {
  const [active, setActive] = useState("overview");

  return (
    <div>
      <div className="flex border-b-[1.5px] border-line mb-5">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setActive(t.key)}
            className={`pb-2.5 mr-6 text-sm font-semibold -mb-[1.5px] border-b-2 ${
              active === t.key ? "text-ink border-gold" : "text-ink/50 border-transparent"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {active === "overview" && (
        <div className="text-[14.5px] text-ink/65 leading-7 space-y-3.5">
          <p>Chevening is the UK government&apos;s international scholarships programme, funding a one-year master&apos;s degree at any UK university for outstanding emerging leaders from around the world.</p>
          <p>Scholars join a global network of over 50,000 Chevening alumni across 160+ countries, many now in senior positions across government, business, and civil society.</p>
        </div>
      )}

      {active === "eligibility" && (
        <ul className="space-y-2.5">
          {[
            "Citizen of a Chevening-eligible country",
            "Minimum 2 years of relevant work experience",
            "An undergraduate degree equivalent to a UK second-class honours",
            "Return to your home country for a minimum of 2 years after the scholarship",
          ].map((item) => (
            <li key={item} className="flex gap-2.5 text-sm items-start">
              <CheckCircle2 size={16} className="text-teal flex-shrink-0 mt-0.5" />
              {item}
            </li>
          ))}
        </ul>
      )}

      {active === "benefits" && (
        <ul className="space-y-2.5">
          {["Full tuition fees", "Monthly living stipend", "Return economy flights to the UK", "Arrival and travel allowances"].map((item) => (
            <li key={item} className="flex gap-2.5 text-sm items-start">
              <CheckCircle2 size={16} className="text-teal flex-shrink-0 mt-0.5" />
              {item}
            </li>
          ))}
        </ul>
      )}

      {active === "apply" && (
        <ul className="space-y-5">
          {[
            { title: "Choose 3 eligible UK courses", desc: "You must have three unconditional offers by the deadline." },
            { title: "Write 4 short essays", desc: "Leadership, networking, career plan, and why Chevening." },
            { title: "Submit before Nov 3, 2026", desc: "Applications close at 12:00 UK time — no extensions." },
          ].map((s, i) => (
            <li key={s.title} className="flex gap-3.5">
              <span className="w-6 h-6 rounded-full bg-muted border-[1.5px] border-line-2 font-mono text-[11px] font-semibold flex items-center justify-center flex-shrink-0">
                {i + 1}
              </span>
              <div>
                <div className="text-sm font-semibold text-ink">{s.title}</div>
                <div className="text-[13px] text-ink/50 mt-0.5">{s.desc}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
