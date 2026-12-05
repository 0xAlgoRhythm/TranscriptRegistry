"use client";

/**
 * Access Hub (v2): the student manages who can see the details of each of their transcripts.
 * v1 recorded each grant on-chain (gas per grant, verifier addresses public forever). v2 records consent
 * off-chain with revocable, expiring links; validity of the transcript itself is still decided on-chain.
 */
import { useTranslations } from "next-intl";
import React from "react";
import { useAccount } from "wagmi";
import { useStudentTranscripts } from "@/hooks/use-transcript-registry";
import { GlowCard } from "@/components/ui/glow-card";
import { SectionLabel } from "@/components/ui/section-label";
import { EmptyState } from "@/components/ui/empty-state";
import { ShareLinks } from "@/components/transcript/share-links";
import { ShieldCheck } from "lucide-react";

export default function AccessHubPage() {
  const t = useTranslations("Common");
  const { address } = useAccount();
  const { data: transcripts, isLoading } = useStudentTranscripts(address);

  return <div className="mx-auto max-w-4xl space-y-10 animate-fade-in pb-16">
      <div className="space-y-1">
        <SectionLabel index={1} label="WHO CAN SEE MY TRANSCRIPTS" />
        <h1 className="text-3xl font-mono font-bold tracking-tight uppercase text-foreground">{t("accessHubDelegation")}</h1>
        <p className="text-xs text-muted-foreground">Anyone holding your transcript PDF can check that it is authentic. Full details (name, programme, courses) are shown only to people you share a link with.</p>
      </div>

      <GlowCard className="p-5 bg-card/25">
        <div className="flex gap-2 text-xs">
          <ShieldCheck className="h-5 w-5 text-ca-success shrink-0" />
          <p className="text-muted-foreground leading-relaxed">Sharing is recorded privately and needs no blockchain transaction. Revoking a link takes effect immediately.</p>
        </div>
      </GlowCard>

      {isLoading && <p className="text-xs text-muted-foreground">Loading your transcripts…</p>}
      {!isLoading && (!transcripts || transcripts.length === 0) && <EmptyState title="No transcripts yet" description="When your university registers a transcript for you, it will appear here." />}
      {transcripts?.map((tr, i) => <div key={tr.recordId} className="space-y-4">
          <SectionLabel index={i + 2} label={`TRANSCRIPT ${tr.recordId.slice(0, 10)}… (${tr.status})`} />
          <ShareLinks recordId={tr.recordId} />
        </div>)}
    </div>;
}
