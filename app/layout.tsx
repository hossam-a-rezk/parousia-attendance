import type { Metadata } from "next";
import { Alexandria, IBM_Plex_Sans_Arabic } from "next/font/google";
import { Toaster } from "@/components/ui";
import "./globals.css";

const head = Alexandria({ subsets: ["arabic", "latin"], weight: "600", variable: "--head" });
const body = IBM_Plex_Sans_Arabic({ subsets: ["arabic", "latin"], weight: ["400", "500", "600"], variable: "--body" });

export const metadata: Metadata = { title: "بصمة | نظام الحضور", description: "تسجيل حضور الطلاب بالبصمة ومتابعة الغياب والدرجات" };

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="ar" dir="rtl" className={`${head.variable} ${body.variable}`}><body><Toaster>{children}</Toaster></body></html>;
}
