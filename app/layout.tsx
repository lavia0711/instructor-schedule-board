import type { Metadata } from "next";
import "./globals.css";

const siteName = "강사 일정 보드";
const siteDescription =
  "강의부터 보조강사 배정까지 한눈에 관리하는 사내 일정 운영 보드";

function getMetadataBase() {
  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.VERCEL_PROJECT_PRODUCTION_URL ??
    process.env.VERCEL_URL ??
    process.env.CF_PAGES_URL;

  if (!siteUrl) {
    return new URL("https://instructor-schedule-board.lavia0711.workers.dev");
  }
  return new URL(/^https?:\/\//.test(siteUrl) ? siteUrl : `https://${siteUrl}`);
}

export const metadata: Metadata = {
  metadataBase: getMetadataBase(),
  title: siteName,
  description: siteDescription,
  openGraph: {
    type: "website",
    locale: "ko_KR",
    title: siteName,
    description: siteDescription,
    siteName,
    images: [
      {
        url: "/og.png",
        width: 1200,
        height: 630,
        alt: "강의부터 보조강사 배정까지 한눈에 관리하는 강사 일정 보드",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteName,
    description: siteDescription,
    images: ["/og.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>
        <style id="mobile-filter-boot-style">{`
          @media (max-width: 820px) {
            .sidebar {
              position: fixed;
              left: 0;
              visibility: hidden;
              transform: translateX(-105%);
            }

            .app-shell.mobile-layout-ready .sidebar {
              visibility: visible;
            }
          }
        `}</style>
        {children}
      </body>
    </html>
  );
}
