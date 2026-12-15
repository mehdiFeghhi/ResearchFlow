import "./globals.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { isRtlLocale } from "@/i18n/config";

export const metadata: Metadata = {
  title: "ResearchFlow — Collaborative Research Workstation",
  description:
    "A collaborative research workstation for discovering, studying, organizing and delivering research."
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  const dir = isRtlLocale(locale) ? "rtl" : "ltr";

  return (
    <html lang={locale} dir={dir}>
      {/* Browser extensions inject attributes into <body> before React
          hydrates (e.g. inmaintabuse="1"), which is noise, not a bug. */}
      <body suppressHydrationWarning>
        <NextIntlClientProvider locale={locale} messages={messages}>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
