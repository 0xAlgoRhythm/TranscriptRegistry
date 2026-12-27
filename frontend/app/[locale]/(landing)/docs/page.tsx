"use client";

import { useTranslations } from "next-intl";
import "./docs.css";
import { useState, useEffect, useRef } from "react";
import { Link } from "@/i18n/routing";
import { DocsNav } from "@/components/docs/docs-nav";
import { DocsSection } from "@/components/docs/docs-section";
import { DocsIntro } from "@/components/docs/sections/intro";
import { DocsQuickstart } from "@/components/docs/sections/quickstart";
import { DocsVerifyAPI } from "@/components/docs/sections/verify-api";
import { DocsInstitutionAPI } from "@/components/docs/sections/institution-api";
import { DocsStudentAPI } from "@/components/docs/sections/student-api";
import { DocsTranscriptAPI } from "@/components/docs/sections/transcript-api";
import { DocsTokenAPI } from "@/components/docs/sections/token-api";
import { DocsWebhooks } from "@/components/docs/sections/webhooks";
import { DocsOnChain } from "@/components/docs/sections/on-chain";
import { DocsErrorCodes } from "@/components/docs/sections/error-codes";
import { DocsSDK } from "@/components/docs/sections/sdk";
import { DocsPlayground } from "@/components/docs/sections/playground";
import { DocsMCPServer } from "@/components/docs/sections/mcp-server";
import { DocsSystemArchitecture } from "@/components/docs/sections/system-architecture";

export const sections = [{
  id: "introduction",
  label: "Introduction",
  icon: "📖"
}, {
  id: "quickstart",
  label: "Quickstart",
  icon: "⚡"
}, {
  id: "system-architecture",
  label: "System Architecture",
  icon: "🏗️"
}, {
  id: "verify-api",
  label: "Verify API",
  icon: "✅"
}, {
  id: "transcript-api",
  label: "Transcript API",
  icon: "📜"
}, {
  id: "institution-api",
  label: "Institution API",
  icon: "🏛️"
}, {
  id: "student-api",
  label: "Student API",
  icon: "🎓"
}, {
  id: "token-api",
  label: "API Keys & Tokens",
  icon: "🔑"
}, {
  id: "on-chain",
  label: "On-Chain Contracts",
  icon: "⛓️"
}, {
  id: "sdk",
  label: "SDK & Integration",
  icon: "🛠️"
}, {
  id: "webhooks",
  label: "Webhooks & Emails",
  icon: "📡"
}, {
  id: "mcp-server",
  label: "AI & MCP Server",
  icon: "🤖"
}, {
  id: "error-codes",
  label: "Error Codes",
  icon: "🚨"
}, {
  id: "playground",
  label: "API Playground",
  icon: "⚡"
}];
export default function DocsPage() {
  const t = useTranslations("Common");
  const [activeSection, setActiveSection] = useState("introduction");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);

  // Scroll spy — track which section is visible
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          setActiveSection(entry.target.id);
        }
      });
    }, {
      rootMargin: "-20% 0px -70% 0px",
      threshold: 0
    });
    sections.forEach(({
      id
    }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);
  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
    setMobileNavOpen(false);
  };
  return <div className="docs-root">
      {/* Top Bar */}
      <header className="docs-topbar">
        <div className="docs-topbar-inner">
          <Link href="/" className="docs-logo">
            <span className="docs-logo-mark">⬡</span>
            <span className="docs-logo-name">{t("credAxis")}</span>
            <span className="docs-logo-badge">{t("docs")}</span>
          </Link>

          <nav className="docs-top-links">
            <a href="https://platformcredaxis.vercel.app" target="_blank" rel="noopener noreferrer">{t("platform")}</a>
            <a href="/verify" target="_blank" rel="noopener noreferrer">{t("verifier")}</a>
            <a href="mailto:support@credaxis.app">{t("supportcredaxisapp")}</a>
          </nav>

          <button id="docs-mobile-menu-btn" className="docs-mobile-toggle" onClick={() => setMobileNavOpen(!mobileNavOpen)} aria-label="Toggle navigation">
            <span />
            <span />
            <span />
          </button>
        </div>
      </header>

      <div className="docs-layout">
        {/* Sidebar */}
        <aside className={`docs-sidebar ${mobileNavOpen ? "open" : ""}`}>
          <DocsNav sections={sections} activeSection={activeSection} onSelect={scrollTo} />
        </aside>

        {/* Main content */}
        <main className="docs-main" ref={mainRef}>
          <DocsSection id="introduction">
            <DocsIntro />
          </DocsSection>
          <DocsSection id="quickstart">
            <DocsQuickstart />
          </DocsSection>
          <DocsSection id="system-architecture">
            <DocsSystemArchitecture />
          </DocsSection>
          <DocsSection id="verify-api">
            <DocsVerifyAPI />
          </DocsSection>
          <DocsSection id="transcript-api">
            <DocsTranscriptAPI />
          </DocsSection>
          <DocsSection id="institution-api">
            <DocsInstitutionAPI />
          </DocsSection>
          <DocsSection id="student-api">
            <DocsStudentAPI />
          </DocsSection>
          <DocsSection id="token-api">
            <DocsTokenAPI />
          </DocsSection>
          <DocsSection id="on-chain">
            <DocsOnChain />
          </DocsSection>
          <DocsSection id="sdk">
            <DocsSDK />
          </DocsSection>
          <DocsSection id="webhooks">
            <DocsWebhooks />
          </DocsSection>
          <DocsSection id="mcp-server">
            <DocsMCPServer />
          </DocsSection>
          <DocsSection id="error-codes">
            <DocsErrorCodes />
          </DocsSection>
          <DocsSection id="playground">
            <DocsPlayground />
          </DocsSection>

          {/* Footer */}
          <footer className="docs-footer">
            <div className="docs-footer-inner">
              <p>{t("2025CredAxisBuilton")}</p>
              <div className="docs-footer-links">
                <Link href="/">{t("home")}</Link>
                <Link href="/verify">{t("verify")}</Link>
                <a href="mailto:support@credaxis.app">{t("support")}</a>
                <a href="mailto:info@credaxis.app">{t("contact")}</a>
              </div>
            </div>
          </footer>
        </main>
      </div>
    </div>;
}