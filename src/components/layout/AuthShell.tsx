import Link from "next/link";
import { Plane } from "lucide-react";
import DeparturesBoard from "@/components/ui/DeparturesBoard";

const rows = [
  { dest: "Chevening Scholarship", org: "FCDO · United Kingdom", type: "Scholarship", closes: "12 days", status: "boarding" as const },
  { dest: "DAAD Scholarship", org: "Germany · Fully Funded", type: "Scholarship", closes: "42 days", status: "open" as const },
  { dest: "Google UX Internship", org: "Google · Remote", type: "Internship", closes: "4 days", status: "final" as const },
];

export default function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="flex flex-col justify-center px-10 md:px-20 py-14">
        <Link href="/" className="flex items-center gap-2.5 font-display font-bold text-lg text-ink mb-12">
          <span className="w-[30px] h-[30px] rounded-lg bg-ink flex items-center justify-center">
            <Plane size={16} className="text-white" />
          </span>
          NextLevel Hub
        </Link>
        <div className="max-w-[440px] w-full">
          <h1 className="font-display text-[30px] lg:text-[34px] text-ink font-semibold mb-2">{title}</h1>
          <p className="text-ink/60 text-sm lg:text-base mb-8">{subtitle}</p>
          {children}
        </div>
      </div>
      <div className="hidden lg:flex items-center justify-center bg-muted px-14">
        <div className="max-w-[520px] w-full">
          <DeparturesBoard rows={rows} />
        </div>
      </div>
    </div>
  );
}
