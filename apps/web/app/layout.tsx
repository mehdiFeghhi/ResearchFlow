import "./globals.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { isRtlLocale } from "@/i18n/config";
import { ThemeProvider } from "@/components/theme/theme-provider";
import {
  normalizeThemePreference,
  resolveServerTheme,
  THEME_COOKIE_NAME,
  THEME_INIT_SCRIPT,
  themeColorFor
} from "@/lib/theme";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const t = await getTranslations({ locale, namespace: "meta" });
  return { title: t("title"), description: t("description") };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  const dir = isRtlLocale(locale) ? "rtl" : "ltr";
  const cookieStore = await cookies();
  const preference = normalizeThemePreference(cookieStore.get(THEME_COOKIE_NAME)?.value);
  const resolvedTheme = resolveServerTheme(preference);
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html
      data-theme={resolvedTheme}
      data-theme-preference={preference}
      dir={dir}
      lang={locale}
      suppressHydrationWarning
      style={{ colorScheme: resolvedTheme }}
    >
      <head>
        <meta content={themeColorFor(resolvedTheme)} name="theme-color" />
        {/* Resolve System mode before first paint; nonce satisfies the CSP. */}
        <script
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
          nonce={nonce}
          suppressHydrationWarning
        />
      </head>
      {/* Browser extensions inject attributes into <body> before React
          hydrates (e.g. inmaintabuse="1"), which is noise, not a bug. */}
      <body suppressHydrationWarning>
        <ThemeProvider
          initialPreference={preference}
          initialResolvedTheme={resolvedTheme}
        >
          <NextIntlClientProvider locale={locale} messages={messages}>
            {children}
          </NextIntlClientProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
