import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./compound.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Compound: funnel model · Nick Barth",
  description: "Take-home: a working funnel model, the biggest growth constraint, and one experiment specified to run.",
  // Take-home for a hiring process: keep it out of search results
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

export default function CompoundLayout({ children }: { children: React.ReactNode }) {
  return <div className={`compound-root ${inter.variable}`}>{children}</div>;
}
