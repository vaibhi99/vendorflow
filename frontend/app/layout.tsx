import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VendorFlow | Vendor onboarding",
  description: "Explainable AI-assisted vendor onboarding workflow",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
