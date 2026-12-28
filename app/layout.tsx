import type { Metadata } from "next";
import { Figtree, IBM_Plex_Sans_Arabic } from "next/font/google";
import { Toaster } from "@/components/ui";
import "./globals.css";

const latin = Figtree({ subsets: ["latin"], variable: "--latin" });
// Student names can still be written in Arabic.
const arabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "600"], variable: "--arabic", preload: false });

export const metadata: Metadata = { title: "Parousia | Attendance system", description: "Fingerprint attendance for students, with absence and grade follow-up" };

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${latin.variable} ${arabic.variable}`}><body><Toaster>{children}</Toaster></body></html>;
}
