import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import CareerApplyForm from "./CareerApplyForm";

export default function CareersPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[720px] mx-auto px-8 py-16">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">Careers</div>
        <h1 className="font-display text-[40px] text-ink font-semibold mt-3 mb-6">Help build the departures board.</h1>
        <p className="text-ink/65 text-[15.5px] leading-8 mb-8">
          We&apos;re not currently hiring for fixed roles, but we&apos;re always open to hearing from people who care about making opportunity discovery fairer and less scattered — jobs, internships, or volunteer help.
        </p>
        <CareerApplyForm />
      </section>
      </main>
      <Footer />
    </div>
  );
}
