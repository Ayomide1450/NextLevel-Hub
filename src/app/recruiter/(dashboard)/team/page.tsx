import type { Metadata } from "next";
import TeamClient from "./TeamClient";

export const metadata: Metadata = {
  title: "Team | NextLevel Hub",
};

// Lets a verified recruiter share their hiring workspace — candidate AI
// interview reports in particular — with colleagues, without each of them
// having to re-verify the company.
export default function RecruiterTeamPage() {
  return <TeamClient />;
}
