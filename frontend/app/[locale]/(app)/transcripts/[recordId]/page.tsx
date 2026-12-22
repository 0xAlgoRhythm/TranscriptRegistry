"use client";

import { useTranslations } from "next-intl";
import React from "react";
import { useSearchParams, useRouter, useParams } from "next/navigation";
import { type Address } from "viem";
import { useTranscript, useRecord, STATUS_NAMES } from "@/hooks/use-transcript-registry";
import { ShareLinks } from "@/components/transcript/share-links";
import { GlowCard } from "@/components/ui/glow-card";
import { SectionLabel } from "@/components/ui/section-label";
import { StatusBadge } from "@/components/ui/status-badge";
import { HashDisplay } from "@/components/ui/hash-display";
import { Button } from "@/components/ui/button";
import { FileText, ArrowLeft, ShieldCheck, Lock, UserCheck, ShieldAlert, Sparkles } from "lucide-react";
export default function TranscriptDetailPage() {
  const t = useTranslations("Common");
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const recordId = params.recordId as `0x${string}`;
  const registryAddress = searchParams.get("registry") as Address;
  const {
    data: transcript,
    isLoading
  } = useTranscript(registryAddress, recordId);
  const {
    data: onChain
  } = useRecord(registryAddress, recordId);
  if (isLoading) {
    return <div className="flex h-[50vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-ca-accent border-t-transparent" />
      </div>;
  }
  if (!transcript) {
    return <div className="mx-auto max-w-2xl text-center space-y-4 py-12 animate-fade-in">
        <ShieldAlert className="h-12 w-12 text-ca-danger mx-auto" />
        <h2 className="text-xl font-mono font-bold uppercase tracking-wider">{t("recordNotFound")}</h2>
        <p className="text-xs text-muted-foreground">{t("thespecifiedtranscriptrecord")}</p>
        <Button onClick={() => router.back()} variant="secondary" className="font-mono text-xs">{t("bACK")}</Button>
      </div>;
  }
  const { metadataCid: metadataCID, fileHash, issuer } = transcript;
  // On-chain status is authoritative; the index value is shown only until the chain answers.
  const statusStr = onChain ? STATUS_NAMES[onChain.status] ?? "None" : transcript.status;
  const issuedAt = onChain ? new Date(Number(onChain.issuedAt) * 1000) : new Date(transcript.issuedAt);
  return <div className="mx-auto max-w-4xl space-y-10 animate-fade-in pb-16">
      {/* Navigation & Header */}
      <div className="space-y-4">
        <button onClick={() => router.back()} className="inline-flex items-center gap-1.5 text-xs font-mono tracking-wider text-muted-foreground hover:text-foreground transition-all">
          <ArrowLeft className="h-4 w-4" />{t("bACKTOTRANSCRIPTS")}</button>

        <div className="space-y-1">
          <SectionLabel index={1} label="CREDENTIAL DETAILS" />
          <h1 className="text-2xl font-mono font-bold tracking-tight uppercase text-foreground">{t("transcriptHashDetail")}</h1>
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-muted-foreground bg-muted/40 px-2 py-0.5 rounded">
              {recordId}
            </span>
            <StatusBadge status={statusStr} />
          </div>
        </div>
      </div>

      {/* Main Stats and Attributes */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Core Attributes */}
        <div className="md:col-span-2 space-y-6">
          <GlowCard className="p-6 md:p-8 space-y-6" glow>
            <div className="flex items-center gap-3 border-b border-border/40 pb-4">
              <div className="p-2.5 bg-ca-accent/10 rounded-lg text-ca-accent">
                <FileText className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("cryptographicRecordProperties")}</h3>
                <p className="text-[10px] text-muted-foreground">{t("verificationdetailsfetcheddirectly")}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 font-mono text-xs">
              <div className="space-y-1.5">
                <span className="text-[10px] uppercase text-muted-foreground tracking-wider block">{t("accreditedRegistrar")}</span>
                <HashDisplay hash={issuer} />
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] uppercase text-muted-foreground tracking-wider block">{t("registrySmartContract")}</span>
                <HashDisplay hash={registryAddress} />
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] uppercase text-muted-foreground tracking-wider block">{t("iPFSStorageJSONPayload")}</span>
                <span className="text-foreground bg-muted/20 px-2 py-1 rounded border border-border/30 inline-block w-full truncate">
                  {metadataCID}
                </span>
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] uppercase text-muted-foreground tracking-wider block">{t("documentSHA256Fingerprint")}</span>
                <HashDisplay hash={fileHash} chars={8} />
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] uppercase text-muted-foreground tracking-wider block">{t("registrationBlockTimestamp")}</span>
                <span className="text-foreground bg-muted/20 px-2 py-1 rounded border border-border/30 inline-block w-full">
                  {issuedAt.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}
                </span>
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] uppercase text-muted-foreground tracking-wider block">{t("verificationAuthorityStatus")}</span>
                <span className="text-foreground bg-muted/20 px-2 py-1 rounded border border-border/30 inline-block w-full uppercase">
                  {statusStr}
                </span>
              </div>
            </div>
          </GlowCard>
        </div>

        {/* Info Column */}
        <div className="md:col-span-1 space-y-6">
          <SectionLabel index={2} label="RECORD INSIGHT" />
          <GlowCard className="p-5 bg-card/25">
            <div className="space-y-4 text-xs">
              <div className="flex gap-2">
                <ShieldCheck className="h-5 w-5 text-ca-success shrink-0" />
                <p className="text-muted-foreground leading-relaxed">{t("thistranscripthasbeen")}</p>
              </div>

              <div className="flex gap-2">
                <Lock className="h-5 w-5 text-ca-accent shrink-0" />
                <p className="text-muted-foreground leading-relaxed">{t("onlythestudentidentity")}</p>
              </div>
            </div>
          </GlowCard>
        </div>
      </div>

      {/* Sharing (off-chain consent, revocable) */}
      <div className="space-y-4">
        <SectionLabel index={3} label="SHARE WITH VERIFIERS" />
        <ShareLinks recordId={recordId} />
      </div>
    </div>;
}