import "./globals.css";
import "./shell.css";
import Script from "next/script";
import AgreementDisclaimer from "./components/AgreementDisclaimer";
import ExitIntentPopup from "./components/ExitIntentPopup";

export const metadata = {
  metadataBase: new URL("https://www.finvesta.eco"),
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#080d0f",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head><link rel="stylesheet" href="/assets/rewards/rewards.css" /></head>
      <body>
        {children}
        <AgreementDisclaimer />
        <ExitIntentPopup />
        <Script src="/assets/rewards/rewards.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
