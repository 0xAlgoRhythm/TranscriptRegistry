"use client";

import { useTranslations } from "next-intl";
import { VerdictBanner, DocumentCheck } from "@/components/transcript/verdict";
import React, { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter, useParams } from "next/navigation";
import { GlowCard } from "@/components/ui/glow-card";
import { Button } from "@/components/ui/button";
import { HashDisplay } from "@/components/ui/hash-display";
import { ShieldCheck, FileText, Mail, Download, Key, Lock, ArrowLeft, Building2, HelpCircle, AlertCircle, CheckCircle, Send, Loader2, Clock, Search } from "lucide-react";
import { generateTranscriptPDF } from "@/lib/pdf-generator";
import { formatTimestamp } from "@/lib/utils";
interface Course {
  code: string;
  name: string;
  credits: number;
  grade: string;
}
function VerifyDetailPageContent() {
  const t = useTranslations("Common");
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const recordId = params.recordId as string;
  const token = searchParams.get("token") || "";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  // The verification payload is the backend's v2 verdict document. Its shape is
  // owned by the backend and consumed field-by-field below, so it stays untyped here.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [result, setResult] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [metaDetails, setMetaDetails] = useState<any>(null);

  // Access Request Form
  const [reqName, setReqName] = useState("");
  const [reqOrg, setReqOrg] = useState("");
  const [reqEmail, setReqEmail] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [requestSuccess, setRequestSuccess] = useState(false);

  // Share Email Form
  const [shareEmail, setShareEmail] = useState("");
  const [sharing, setSharing] = useState(false);
  const [shareSuccess, setShareSuccess] = useState(false);
  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
  const verifyRecord = async () => {
    if (!recordId) return;
    setLoading(true);
    setError("");
    setErrorCode("");
    setResult(null);
    setMetaDetails(null);
    setRequestSuccess(false);
    setShareSuccess(false);
    try {
      let url = `${API_URL}/api/public/verify?recordId=${encodeURIComponent(recordId)}`;
      if (token) {
        url += `&token=${encodeURIComponent(token)}`;
      }
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Verification failed. Record not found.");
        setErrorCode(data.code || "UNKNOWN_ERROR");
      } else {
        setResult(data);

        // Transcript content is returned with the verification when the viewer is authorised
        if (!data.requestAccessRequired && data.metadata) {
          const m = data.metadata;
          setMetaDetails({ ...m, ...(m.programme || {}), studentName: m.student?.name ?? m.studentName, studentId: m.student?.studentId ?? m.studentId });
        }
      }
    } catch (err) {
      setError("Failed to connect to the verification node.");
      setErrorCode("NETWORK_ERROR");
    } finally {
      setLoading(false);
    }
  };
  const fetchMetadata = async (cid: string) => {
    try {
      const res = await fetch(`${API_URL}/api/ipfs/metadata/${cid}`);
      if (res.ok) {
        const data = await res.json();
        setMetaDetails(data.metadataJson);
      }
    } catch (e) {
      console.error("Failed to load metadata", e);
    }
  };
  useEffect(() => {
    // Fetch-on-mount: verifyRecord sets loading/result state as the lookup progresses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    verifyRecord();
    // verifyRecord is recreated each render and depends only on recordId and token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordId, token]);
  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!result || !reqName || !reqOrg || !reqEmail) return;
    setRequesting(true);
    try {
      const res = await fetch(`${API_URL}/api/public/request-access`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          recordId: result.transcript.recordId,
          requesterName: reqName,
          requesterOrg: reqOrg,
          requesterEmail: reqEmail
        })
      });
      if (res.ok) {
        setRequestSuccess(true);
        setReqName("");
        setReqOrg("");
        setReqEmail("");
      } else {
        const data = await res.json();
        alert(data.error || "Failed to request access.");
      }
    } catch (err) {
      alert("Error sending request.");
    } finally {
      setRequesting(false);
    }
  };
  const handleEmailShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!result || !metaDetails || !shareEmail) return;
    setSharing(true);
    setShareSuccess(false);
    try {
      const res = await fetch(`${API_URL}/api/public/email-transcript`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          to: shareEmail,
          recordId: result.transcript.recordId,
          registryAddress: result.transcript.registryAddr,
          studentName: result.student?.fullName || metaDetails.studentName,
          studentId: result.student?.studentId || metaDetails.studentId,
          gpa: metaDetails.gpa,
          major: metaDetails.major,
          gradYear: metaDetails.gradYear,
          fileHash: result.transcript.fileHash,
          universityName: result.university?.name || metaDetails.university,
          courses: metaDetails.courses || []
        })
      });
      if (res.ok) {
        setShareSuccess(true);
        setShareEmail("");
      } else {
        alert("Failed to share transcript copy via email.");
      }
    } catch (err) {
      alert("Error sharing receipt.");
    } finally {
      setSharing(false);
    }
  };
  const handleDownloadPDF = async () => {
    if (!result || !metaDetails) return;
    try {
      const verifierUrl = `${window.location.origin}/verify/${result.transcript.recordId}?registry=${result.transcript.registryAddr}`;
      const blob = await generateTranscriptPDF({
        studentName: result.student?.fullName || metaDetails.studentName,
        studentId: result.student?.studentId || metaDetails.studentId,
        degree: metaDetails.major,
        graduationDate: metaDetails.gradYear,
        courses: metaDetails.courses || [],
        gpa: parseFloat(metaDetails.gpa || "0"),
        universityName: result.university?.name || metaDetails.university,
        logoUrl: result.university?.logoUrl || metaDetails.logoUrl,
        stampUrl: result.university?.stampUrl,
        recordId: result.transcript.recordId,
        verifierUrl
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${result.student?.studentId || metaDetails.studentId}_verified_transcript.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      alert("Failed to generate PDF.");
    }
  };
  return <div className="flex min-h-screen flex-col items-center bg-background text-foreground p-6 relative overflow-hidden">
      {/* Backdrop decoration */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_25%,rgba(108,91,240,0.07),transparent_40%)] pointer-events-none" />
      
      <div className="w-full max-w-3xl space-y-6 relative z-10 my-10 animate-fade-in">
        {/* Navigation / Header */}
        <div className="flex justify-between items-center">
          <button onClick={() => router.push("/verify")} className="inline-flex items-center gap-1.5 text-xs font-mono tracking-wider text-muted-foreground hover:text-foreground transition-all">
            <ArrowLeft className="h-4 w-4" />{t("bACKTOSEARCH")}</button>
          
          <div className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground uppercase">
            <span>{t("pUBLICACCESSAUDITPORTAL")}</span>
          </div>
        </div>

        {/* Loading Spinner */}
        {loading && <div className="text-center py-24 font-mono text-xs text-muted-foreground animate-pulse flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 text-ca-accent animate-spin" />
            <span>{t("rETRIEVINGLEDGERSTATUSAND")}</span>
          </div>}

        {/* Error State */}
        {!loading && error && <GlowCard className={`p-8 text-center space-y-4 border ${errorCode === "EXPIRED_TOKEN" ? "border-ca-warning/25 bg-ca-warning/5" : errorCode === "NOT_FOUND" ? "border-muted/25 bg-muted/5" : "border-ca-danger/25 bg-ca-danger/5"}`}>
            {errorCode === "EXPIRED_TOKEN" ? <Clock className="h-10 w-10 text-ca-warning mx-auto animate-pulse" /> : errorCode === "NOT_FOUND" ? <Search className="h-10 w-10 text-muted-foreground mx-auto" /> : <AlertCircle className="h-10 w-10 text-ca-danger mx-auto animate-pulse" />}
            <h2 className={`text-lg font-mono font-bold uppercase tracking-wider ${errorCode === "EXPIRED_TOKEN" ? "text-ca-warning" : errorCode === "NOT_FOUND" ? "text-foreground" : "text-ca-danger"}`}>
              {errorCode === "EXPIRED_TOKEN" ? "ACCESS TOKEN EXPIRED" : errorCode === "NOT_FOUND" ? "RECORD NOT FOUND" : errorCode === "NETWORK_ERROR" ? "NETWORK CONNECTION FAILED" : "VERIFICATION FAILED"}
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed max-w-sm mx-auto">
              {error}
            </p>
            {errorCode === "EXPIRED_TOKEN" && <p className="text-[10px] text-muted-foreground mt-2">{t("pleaseaskthestudent")}</p>}
            {errorCode === "NETWORK_ERROR" && <Button onClick={() => verifyRecord()} variant="outline" size="sm" className="mt-4 font-mono text-xs">{t("retryConnection")}</Button>}
          </GlowCard>}

        {/* Results */}
        {!loading && result && <div className="space-y-6">
            
            <VerdictBanner verified={result.verified} verdict={result.verdict} />
            {result.transcript?.registryAddr && <DocumentCheck registry={result.transcript.registryAddr} expectedRecordId={result.transcript.recordId} />}

            {/* Case A: Privacy Protected */}
            {result.requestAccessRequired ? <GlowCard className="p-6 md:p-8 space-y-6 border border-ca-warning/20 bg-card/40" glow>
                <div className="flex items-center gap-3 border-b border-border/40 pb-4">
                  <div className="p-2.5 bg-ca-warning/10 rounded-lg text-ca-warning">
                    <Lock className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("studentProfilePrivacyProtected")}</h3>
                    <p className="text-[10px] text-muted-foreground">{t("therequestedrecordis")}</p>
                  </div>
                </div>

                {/* Minimal Public Details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 font-mono text-xs bg-muted/15 p-4 rounded-lg border border-border/20">
                  <div>
                    <span className="text-[10px] uppercase text-muted-foreground block">{t("universityRegistry")}</span>
                    <span className="text-foreground font-semibold">{result.university?.name || "Accredited University"}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-muted-foreground block">{t("recordStatus")}</span>
                    <span className={`${result.verified ? "text-ca-success" : "text-ca-danger"} font-semibold uppercase`}>{result.transcript?.status || "Unknown"}</span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-[10px] uppercase text-muted-foreground block">{t("recordHashSha256")}</span>
                    <span className="text-foreground truncate block font-mono">{result.transcript?.recordId}</span>
                  </div>
                </div>

                {/* Access Request Form */}
                {requestSuccess ? <div className="p-5 rounded-lg border border-ca-success/30 bg-ca-success/5 font-mono text-xs text-center space-y-3">
                    <CheckCircle className="h-7 w-7 text-ca-success mx-auto" />
                    <p className="font-bold text-ca-success uppercase text-[11px]">{t("requestEmailedtoStudent")}</p>
                    <p className="text-muted-foreground text-[10px] leading-relaxed max-w-md mx-auto">{t("forstudentprivacyprotection")}</p>
                  </div> : <form onSubmit={handleRequestAccess} className="space-y-4 border-t border-border/20 pt-5">
                    <h4 className="text-xs font-mono font-bold uppercase text-foreground">{t("requestAccessPermission")}</h4>
                    <p className="text-[10px] text-muted-foreground leading-normal">{t("fillinyourdetails")}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input type="text" value={reqName} onChange={e => setReqName(e.target.value)} placeholder={t("yourName")} className="w-full rounded border border-border/60 bg-background/30 py-2 px-3 text-xs focus:outline-none focus:border-ca-accent font-mono" required />
                      <input type="text" value={reqOrg} onChange={e => setReqOrg(e.target.value)} placeholder={t("institutionOrg")} className="w-full rounded border border-border/60 bg-background/30 py-2 px-3 text-xs focus:outline-none focus:border-ca-accent font-mono" required />
                      <input type="email" value={reqEmail} onChange={e => setReqEmail(e.target.value)} placeholder={t("youremailorgcom")} className="w-full rounded border border-border/60 bg-background/30 py-2 px-3 text-xs focus:outline-none focus:border-ca-accent font-mono" required />
                    </div>
                    <Button type="submit" disabled={requesting} className="w-full font-mono text-xs uppercase h-9">
                      {requesting ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Send className="h-3.5 w-3.5 mr-1.5" />}{t("submitRequesttoStudent")}</Button>
                  </form>}
              </GlowCard> :
        // Case B: Authorized
        <div className="space-y-6">
                <GlowCard className="p-6 md:p-8 space-y-6" glow>
                  <div className="flex flex-col sm:flex-row items-center justify-between border-b border-border/40 pb-5 gap-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 bg-ca-success/15 rounded-lg text-ca-success border border-ca-success/20 animate-pulse">
                        <ShieldCheck className="h-7 w-7" />
                      </div>
                      <div>
                        <h3 className="text-md font-mono font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">{t("onChainAuthenticityValidated")}</h3>
                        <p className="text-[10px] text-muted-foreground uppercase font-mono">{t("authorizedvia")}{result.authorizedBy || "Public Signature Verification"}
                        </p>
                      </div>
                    </div>
                    
                    <div className="flex gap-2.5">
                      <Button onClick={handleDownloadPDF} size="sm" variant="outline" className="font-mono text-[10px] tracking-wider uppercase border-border/60 h-8">
                        <Download className="h-3.5 w-3.5 mr-1" />{t("pDF")}</Button>
                    </div>
                  </div>

                  {/* Student Details */}
                  <div className="space-y-4">
                    <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-ca-accent">{t("verifiedAcademicProfile")}</h4>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-xs text-muted-foreground">
                      <div className="space-y-1">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("studentName")}</span>
                        <span className="text-foreground font-bold text-sm">
                          {result.student?.fullName || (metaDetails ? metaDetails.studentName : "Loading...")}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("studentNumberID")}</span>
                        <span className="text-foreground font-semibold">
                          {result.student?.studentId || (metaDetails ? metaDetails.studentId : "Loading...")}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("degreeMajor")}</span>
                        <span className="text-foreground">
                          {metaDetails ? metaDetails.major : "Loading..."}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("cumulativeGPA")}</span>
                        <span className="text-ca-success font-bold text-sm">
                          {metaDetails ? `${parseFloat(metaDetails.gpa).toFixed(2)} / 4.00` : "Loading..."}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("graduationYear")}</span>
                        <span className="text-foreground">
                          {metaDetails ? metaDetails.gradYear : "Loading..."}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("issuingUniversity")}</span>
                        <span className="text-foreground uppercase">
                          {result.university?.name || (metaDetails ? metaDetails.university : "Accredited University")}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Cryptographic Block */}
                  <div className="space-y-4 border-t border-border/20 pt-6">
                    <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-ca-accent">{t("cryptographicEvidenceBlock")}</h4>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-xs text-muted-foreground">
                      <div className="space-y-1.5 overflow-hidden">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("registrySmartContract")}</span>
                        <HashDisplay hash={result.transcript?.registryAddr} chars={8} className="w-full" />
                      </div>
                      <div className="space-y-1.5 overflow-hidden">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("sHA256PDFChecksum")}</span>
                        <HashDisplay hash={result.transcript?.fileHash} chars={8} className="w-full" />
                      </div>
                      <div className="space-y-1.5 overflow-hidden">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("iPFSMetadataCIDv1")}</span>
                        <HashDisplay hash={result.transcript?.metadataCid} explorerUrl={`https://gateway.pinata.cloud/ipfs/${result.transcript?.metadataCid}`} chars={8} className="w-full" />
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] uppercase text-muted-foreground/60 block">{t("onChainIssuanceDate")}</span>
                        <span className="text-foreground bg-muted/20 px-2 py-1 rounded border border-border/30 block">
                          {typeof result.transcript?.issuedAt === 'string' ? new Date(result.transcript.issuedAt).toLocaleDateString("en-US", {
                      year: "numeric",
                      month: "short",
                      day: "numeric"
                    }) : formatTimestamp(result.transcript?.issuedAt || BigInt(0))}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Courses */}
                  {metaDetails?.courses && <div className="space-y-4 border-t border-border/20 pt-6 font-mono">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-ca-accent">{t("academicTranscriptCourses")}</h4>
                      <div className="overflow-x-auto rounded-lg border border-border/40">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-border/60 text-[9px] uppercase text-muted-foreground tracking-wider bg-muted/25">
                              <th className="p-3 font-bold">{t("courseCode")}</th>
                              <th className="p-3 font-bold">{t("courseName")}</th>
                              <th className="p-3 font-bold">{t("credits")}</th>
                              <th className="p-3 font-bold">{t("grade")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {metaDetails.courses.map((c: Course, index: number) => <tr key={index} className="border-b border-border/20 last:border-0 hover:bg-muted/10">
                                <td className="p-3 font-bold text-foreground">{c.code}</td>
                                <td className="p-3 text-muted-foreground">{c.name}</td>
                                <td className="p-3 text-muted-foreground">{c.credits}</td>
                                <td className="p-3 font-bold text-ca-success">{c.grade}</td>
                              </tr>)}
                          </tbody>
                        </table>
                      </div>
                    </div>}

                  {/* Share */}
                  <div className="border-t border-border/20 pt-6 space-y-3 font-mono">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                      <Mail className="h-4.5 w-4.5 text-ca-accent" />{t("shareVerifiedTranscriptReceipt")}</h4>
                    <p className="text-[10px] text-muted-foreground">{t("emailaformalHTML")}</p>

                    {shareSuccess ? <div className="p-3 rounded border border-ca-success/30 bg-ca-success/5 text-ca-success text-xs font-mono">{t("verificationauditreceiptsuccessfully")}</div> : <form onSubmit={handleEmailShare} className="flex gap-2">
                        <input type="email" value={shareEmail} onChange={e => setShareEmail(e.target.value)} placeholder={t("recipientemailagencyorg")} className="flex-1 rounded-lg border border-border/60 bg-background/50 py-1.5 px-3 text-xs focus:outline-none focus:border-ca-accent" required />
                        <Button type="submit" size="sm" disabled={sharing} className="h-8 text-[11px] font-mono uppercase tracking-wider px-4">
                          {sharing ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Send className="h-3 w-3 mr-1" />}{t("share")}</Button>
                      </form>}
                  </div>
                </GlowCard>
              </div>}
          </div>}
      </div>
    </div>;
}
export default function PublicVerifyDetailPage() {
  const t = useTranslations("Common");
  return <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-ca-accent border-t-transparent" />
      </div>}>
      <VerifyDetailPageContent />
    </Suspense>;
}