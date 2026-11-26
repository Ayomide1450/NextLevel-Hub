import type { Metadata } from "next";
import InviteReportClient from "./InviteReportClient";

export const metadata: Metadata = {
  title: "Interview report | NextLevel Hub",
};

export default async function InviteReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InviteReportClient inviteId={id} />;
}
