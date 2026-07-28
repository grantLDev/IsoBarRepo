import { AnnouncementBar, Hero, Nav, StatStrip } from "@/landing/Hero";
import { FeatureGrid, HowItWorks, Thesis } from "@/landing/Explain";
import {
  BacktestShowcase,
  Faq,
  FinalCta,
  Footer,
  Pricing,
  Venues,
} from "@/landing/Proof";

export default function Landing() {
  return (
    <div className="bg-ink min-h-screen">
      {/* The graph-paper substrate sits behind everything, once. */}
      <div className="plot-grid fixed inset-0 z-0" />
      <div className="relative z-10">
        <AnnouncementBar />
        <Nav />
        <main>
          <Hero />
          <StatStrip />
          <Thesis />
          <HowItWorks />
          <FeatureGrid />
          <BacktestShowcase />
          <Venues />
          <Pricing />
          <Faq />
          <FinalCta />
        </main>
        <Footer />
      </div>
    </div>
  );
}
