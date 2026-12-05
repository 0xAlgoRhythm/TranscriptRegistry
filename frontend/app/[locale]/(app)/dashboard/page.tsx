"use client";

import { useTranslations } from "next-intl";
import React, { useState, useEffect, useTransition, useSyncExternalStore } from "react";
import { useAccount } from "wagmi";
import { useRoleStore } from "@/lib/stores/role-store";
import { useRBAC } from "@/components/providers/rbac-provider";
import { usePlatformStats, usePlatformAdmin } from "@/hooks/use-university-factory";
import { StatCard } from "@/components/ui/stat-card";
import { GlowCard } from "@/components/ui/glow-card";
import { SectionLabel } from "@/components/ui/section-label";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FileDropZone } from "@/components/ui/file-drop-zone";
import { truncateAddress, cn } from "@/lib/utils";
import { Building2, FileText, CheckCircle2, UserCheck, Lock, ShieldCheck, Send, PlusCircle, RefreshCw, Check, X, AlertTriangle, Upload, Eye, Loader2, Save } from "lucide-react";
import { Link } from "@/i18n/routing";
import { OtpApprovalModal } from "@/components/app/registrar-otp-modal";
import { CohortCodeModal } from "@/components/app/cohort-code-modal";

interface StudentRequest {
  id: number;
  walletAddress: string | null;
  fullName: string;
  studentId: string;
  universityId: number;
  status: "pending" | "approved" | "rejected";
  email: string;
  createdAt: string;
}
interface TranscriptRequestItem {
  id: number;
  studentWallet: string;
  studentName: string;
  studentId: string;
  email: string;
  createdAt: string;
}
interface PendingInstitution {
  id: number;
  name: string;
  email: string;
  walletAddress: string;
  createdAt: string;
}
interface ApiTokenItem {
  id: number;
  token: string;
  institutionName: string;
  isActive: boolean;
  expiresAt: string | null;
}
interface IssuedTranscript {
  recordId: string;
  studentHash: string;
  metadataCid: string;
  registryAddr: string;
  issuedAt: string;
  createdAt: string;
  status: string | null;
}
interface BulkStudentRow {
  fullName: string;
  studentId: string;
  email: string;
}
interface PlatformDbStats {
  totalTranscripts: number;
  totalVerifications: number;
}
interface ActivityLogItem {
  type: string;
  description: string;
  timestamp: string;
  txHash: string | null;
}
const subscribeToNothing = () => () => {};
function RegistrarDashboardView({
  registrarAddress
}: {
  registrarAddress: string;
}) {
  const t = useTranslations("Common");
  const [students, setStudents] = useState<StudentRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Bulk upload states
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvText, setCsvText] = useState("");
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkError, setBulkError] = useState("");
  const [bulkLoading, setBulkLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<"requests" | "bulk" | "trequests" | "winstitutions" | "issued" | "apikeys">("requests");

  // Transcript request states
  const [tRequests, setTRequests] = useState<TranscriptRequestItem[]>([]);
  const [tRequestsLoading, setTRequestsLoading] = useState(true);

  // Pending whitelist institutions states
  const [pendingInsts, setPendingInsts] = useState<PendingInstitution[]>([]);
  const [instsLoading, setInstsLoading] = useState(Boolean(registrarAddress));

  // API Tokens states
  const [apiTokens, setApiTokens] = useState<ApiTokenItem[]>([]);
  const [tokensLoading, setTokensLoading] = useState(Boolean(registrarAddress));
  const [issueTokenName, setIssueTokenName] = useState("");
  const [issueTokenDays, setIssueTokenDays] = useState("365");
  const [tokenIssueLoading, setTokenIssueLoading] = useState(false);

  // Issued transcripts states
  const [issuedTranscripts, setIssuedTranscripts] = useState<IssuedTranscript[]>([]);
  const [issuedLoading, setIssuedLoading] = useState(Boolean(registrarAddress));

  // Wallet Binding states
  const [selectedStudentForWallet, setSelectedStudentForWallet] = useState<StudentRequest | null>(null);
  const [newWalletAddress, setNewWalletAddress] = useState("");
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [bindLoading, setBindLoading] = useState(false);

  // Edit Student states
  const [selectedStudentForEdit, setSelectedStudentForEdit] = useState<StudentRequest | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editWallet, setEditWallet] = useState("");
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  
  // OTP & Cohort Modal states
  const [isOtpModalOpen, setIsOtpModalOpen] = useState(false);
  const [isCohortModalOpen, setIsCohortModalOpen] = useState(false);

  const [isPending, startTransition] = useTransition();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
  const fetchStudents = async () => {
    setLoading(true);
    await loadStudents();
  };
  const loadStudents = async () => {
    try {
      const res = await fetch(`${API_URL}/api/registrar/students/${registrarAddress.toLowerCase()}`);
      if (res.ok) {
        const data = await res.json();
        setStudents(data);
      } else {
        setError("Failed to load student profiles.");
      }
    } catch (e) {
      setError("Failed to connect to database server.");
    } finally {
      setLoading(false);
    }
  };
  const fetchTranscriptRequests = async () => {
    setTRequestsLoading(true);
    await loadTranscriptRequests();
  };
  const loadTranscriptRequests = async () => {
    try {
      const res = await fetch(`${API_URL}/api/registrar/requests/${registrarAddress.toLowerCase()}`);
      if (res.ok) {
        const data = await res.json();
        setTRequests(data);
      }
    } catch (e) {
      console.error("Failed to fetch transcript requests:", e);
    } finally {
      setTRequestsLoading(false);
    }
  };
  const fetchPendingInsts = async () => {
    setInstsLoading(true);
    await loadPendingInsts();
  };
  const loadPendingInsts = async () => {
    try {
      const res = await fetch(`${API_URL}/api/institutions/pending`);
      if (res.ok) {
        const data = await res.json();
        setPendingInsts(data);
      }
    } catch (e) {
      console.error("Failed to fetch pending institutions:", e);
    } finally {
      setInstsLoading(false);
    }
  };
  const fetchIssuedTranscripts = async () => {
    setIssuedLoading(true);
    await loadIssuedTranscripts();
  };
  const loadIssuedTranscripts = async () => {
    try {
      const res = await fetch(`${API_URL}/api/transcripts/by-registrar/${registrarAddress.toLowerCase()}`);
      if (res.ok) {
        const data = await res.json();
        setIssuedTranscripts(data);
      }
    } catch (e) {
      console.error("Failed to fetch issued transcripts:", e);
    } finally {
      setIssuedLoading(false);
    }
  };
  const fetchApiTokens = async () => {
    setTokensLoading(true);
    await loadApiTokens();
  };
  const loadApiTokens = async () => {
    try {
      const res = await fetch(`${API_URL}/api/tokens?issuerAddress=${registrarAddress.toLowerCase()}`, {
        headers: {
          "Authorization": "Bearer credaxis-registrar"
        }
      });
      if (res.ok) {
        const data = await res.json();
        setApiTokens(data);
      }
    } catch (e) {
      console.error("Failed to fetch API tokens:", e);
    } finally {
      setTokensLoading(false);
    }
  };
  const handleIssueToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueTokenName) return;
    try {
      setTokenIssueLoading(true);
      const res = await fetch(`${API_URL}/api/tokens/issue`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer credaxis-registrar"
        },
        body: JSON.stringify({
          institutionName: issueTokenName,
          expiresDays: parseInt(issueTokenDays),
          issuerAddress: registrarAddress,
          role: "registrar"
        })
      });
      if (res.ok) {
        setIssueTokenName("");
        fetchApiTokens();
      } else {
        alert("Failed to issue API token");
      }
    } catch (err) {
      alert("Network error issuing token");
    } finally {
      setTokenIssueLoading(false);
    }
  };
  const handleRevokeToken = async (id: number) => {
    if (!confirm("Are you sure you want to revoke this API Key?")) return;
    try {
      const res = await fetch(`${API_URL}/api/tokens/${id}?operator=${registrarAddress.toLowerCase()}`, {
        method: "DELETE",
        headers: {
          "Authorization": "Bearer credaxis-registrar"
        }
      });
      if (res.ok) {
        fetchApiTokens();
      } else {
        alert("Failed to revoke token");
      }
    } catch (err) {
      alert("Error revoking token");
    }
  };
  const handleApproveInst = async (id: number) => {
    try {
      const res = await fetch(`${API_URL}/api/institutions/${id}/approve`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          actionBy: registrarAddress
        })
      });
      if (res.ok) {
        fetchPendingInsts();
      } else {
        alert("Failed to approve institution");
      }
    } catch (err) {
      alert("Error during approval");
    }
  };
  const handleRejectInst = async (id: number) => {
    try {
      const res = await fetch(`${API_URL}/api/institutions/${id}/reject`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          actionBy: registrarAddress
        })
      });
      if (res.ok) {
        fetchPendingInsts();
      } else {
        alert("Failed to reject institution");
      }
    } catch (err) {
      alert("Error during rejection");
    }
  };
  const [loadedRegistrarAddress, setLoadedRegistrarAddress] = useState(registrarAddress);
  if (registrarAddress !== loadedRegistrarAddress) {
    setLoadedRegistrarAddress(registrarAddress);
    if (registrarAddress) {
      setLoading(true);
      setTRequestsLoading(true);
      setInstsLoading(true);
      setIssuedLoading(true);
      setTokensLoading(true);
    }
  }
  useEffect(() => {
    if (registrarAddress) {
      const loadRegistrarData = async () => {
        await Promise.all([loadStudents(), loadTranscriptRequests(), loadPendingInsts(), loadIssuedTranscripts(), loadApiTokens()]);
      };
      loadRegistrarData();
    }
  }, [registrarAddress]);

  // Global Search state
  const [searchQuery, setSearchQuery] = useState("");
  const filteredStudents = students.filter(s => {
    const q = searchQuery.toLowerCase();
    return s.fullName && s.fullName.toLowerCase().includes(q) || s.studentId && s.studentId.toLowerCase().includes(q) || s.email && s.email.toLowerCase().includes(q) || s.walletAddress && s.walletAddress.toLowerCase().includes(q);
  });
  const handleUpdateStatus = async (walletAddr: string | null, newStatus: "approved" | "rejected") => {
    if (!walletAddr) return;
    try {
      const res = await fetch(`${API_URL}/api/students/${walletAddr.toLowerCase()}/status`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          status: newStatus,
          registrarAddress
        })
      });
      if (res.ok) {
        fetchStudents();
      } else {
        alert("Failed to update student status.");
      }
    } catch (e) {
      alert("Network error updating status.");
    }
  };
  const handleBindWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentForWallet || !newWalletAddress) return;
    try {
      setBindLoading(true);
      const res = await fetch(`${API_URL}/api/students/${selectedStudentForWallet.id}/bind-wallet`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          walletAddress: newWalletAddress,
          registrarAddress
        })
      });
      if (res.ok) {
        setIsWalletModalOpen(false);
        setNewWalletAddress("");
        setSelectedStudentForWallet(null);
        fetchStudents();
      } else {
        const errData = await res.json();
        alert(errData.error || "Failed to bind wallet.");
      }
    } catch (e) {
      alert("Network error binding wallet.");
    } finally {
      setBindLoading(false);
    }
  };
  const handleEditStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentForEdit) return;
    try {
      setEditLoading(true);
      const res = await fetch(`${API_URL}/api/students/${selectedStudentForEdit.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          fullName: editName,
          email: editEmail,
          walletAddress: editWallet || null
        })
      });
      if (res.ok) {
        setIsEditModalOpen(false);
        setSelectedStudentForEdit(null);
        fetchStudents();
      } else {
        const errData = await res.json();
        alert(errData.error || "Failed to update student details.");
      }
    } catch (e) {
      alert("Network error updating student details.");
    } finally {
      setEditLoading(false);
    }
  };
  const handleBulkUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulkLoading(true);
    setBulkError("");
    setBulkStatus("");
    let payload: BulkStudentRow[] = [];
    if (csvFile) {
      try {
        const text = await csvFile.text();
        payload = await parseCSVChunked(text);
      } catch (err) {
        setBulkError("Failed to read CSV file.");
        setBulkLoading(false);
        return;
      }
    } else if (csvText.trim()) {
      payload = await parseCSVChunked(csvText);
    } else {
      setBulkError("Please upload a CSV file or paste student records.");
      setBulkLoading(false);
      return;
    }
    if (payload.length === 0) {
      setBulkError("No valid student records found. Formats must be: Name,ID,Email");
      setBulkLoading(false);
      return;
    }
    try {
      const res = await fetch(`${API_URL}/api/students/bulk`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          registrarAddress,
          studentsList: payload
        })
      });
      if (res.ok) {
        const result = await res.json();
        setBulkStatus(`Successfully whitelisted ${result.processed} students!`);
        setCsvFile(null);
        setCsvText("");
        fetchStudents();
      } else {
        const errData = await res.json();
        setBulkError(errData.error || "Failed to submit bulk onboarding request.");
      }
    } catch (e) {
      setBulkError("Network error uploading whitelist.");
    } finally {
      setBulkLoading(false);
    }
  };
  const parseCSVChunked = async (text: string) => {
    return new Promise<BulkStudentRow[]>((resolve) => {
      const lines = text.split(/\r?\n/);
      const parsed: BulkStudentRow[] = [];
      let startIndex = 0;
      if (lines[0] && (lines[0].toLowerCase().includes("name") || lines[0].toLowerCase().includes("id") || lines[0].toLowerCase().includes("email"))) {
        startIndex = 1;
      }
      
      let i = startIndex;
      const processChunk = () => {
        const end = Math.min(i + 1000, lines.length);
        for (; i < end; i++) {
          const line = lines[i].trim();
          if (!line) continue;
          const parts = line.split(",");
          if (parts.length >= 3) {
            parsed.push({
              fullName: parts[0].trim(),
              studentId: parts[1].trim(),
              email: parts[2].trim()
            });
          }
        }
        
        if (i < lines.length) {
          setTimeout(processChunk, 0);
        } else {
          resolve(parsed);
        }
      };
      
      processChunk();
    });
  };
  const pendingRequests = students.filter(s => s.status === "pending");
  const approvedRequests = students.filter(s => s.status === "approved");
  const rejectedRequests = students.filter(s => s.status === "rejected");
  return <div className="space-y-6">
      {/* Metrics Row */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <div className="p-4 bg-card border border-border/60 rounded-xl space-y-2">
          <span className="text-[10px] font-mono text-muted-foreground block uppercase">{t("pendingEnrollments")}</span>
          <span className="text-2xl font-mono font-bold text-yellow-500">{pendingRequests.length}</span>
        </div>
        <div className="p-4 bg-card border border-border/60 rounded-xl space-y-2">
          <span className="text-[10px] font-mono text-muted-foreground block uppercase">{t("whitelistedApprovedStudents")}</span>
          <span className="text-2xl font-mono font-bold text-green-500">{approvedRequests.length}</span>
        </div>
        <div className="p-4 bg-card border border-border/60 rounded-xl space-y-2">
          <span className="text-[10px] font-mono text-muted-foreground block uppercase">{t("rejectedRequests")}</span>
          <span className="text-2xl font-mono font-bold text-red-500">{rejectedRequests.length}</span>
        </div>
      </div>

      {/* Tabs Menu */}
      <div className="flex border-b border-border/40 gap-4">
        <button onClick={() => startTransition(() => setActiveTab("requests"))} className={`pb-2.5 font-mono text-xs uppercase tracking-wider font-bold transition-all border-b-2 ${activeTab === "requests" ? "border-ca-accent text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{t("studentRequests")}{students.length})
        </button>
        <button onClick={() => startTransition(() => setActiveTab("trequests"))} className={`pb-2.5 font-mono text-xs uppercase tracking-wider font-bold transition-all border-b-2 ${activeTab === "trequests" ? "border-ca-accent text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{t("transcriptRequests")}{tRequests.length})
        </button>
        <button onClick={() => startTransition(() => setActiveTab("issued"))} className={`pb-2.5 font-mono text-xs uppercase tracking-wider font-bold transition-all border-b-2 ${activeTab === "issued" ? "border-ca-accent text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{t("issuedTranscripts")}{issuedTranscripts.length})
        </button>
        <button onClick={() => startTransition(() => setActiveTab("winstitutions"))} className={`pb-2.5 font-mono text-xs uppercase tracking-wider font-bold transition-all border-b-2 ${activeTab === "winstitutions" ? "border-ca-accent text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{t("institutionWhitelist")}{pendingInsts.length})
        </button>
        <button onClick={() => startTransition(() => setActiveTab("bulk"))} className={`pb-2.5 font-mono text-xs uppercase tracking-wider font-bold transition-all border-b-2 ${activeTab === "bulk" ? "border-ca-accent text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{t("cSVBulkWhitelist")}</button>
        <button onClick={() => startTransition(() => setActiveTab("apikeys"))} className={`pb-2.5 font-mono text-xs uppercase tracking-wider font-bold transition-all border-b-2 ${activeTab === "apikeys" ? "border-ca-accent text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{t("aPIKeys")}{apiTokens.filter(t => t.isActive).length})
        </button>
      </div>

      {/* Tab Contents */}
      {activeTab === "requests" && <GlowCard className="p-6 relative overflow-hidden" glow>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border/40 pb-3 mb-4 gap-3">
            <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("verificationEnrollmentRequests")}</h3>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => setIsOtpModalOpen(true)} className="bg-yellow-500/20 text-yellow-500 hover:bg-yellow-500/30 border border-yellow-500/50 font-mono text-[9px] h-7 px-2">OTP Bulk Approve</Button>
              <Button size="sm" onClick={() => setIsCohortModalOpen(true)} className="bg-ca-accent/20 text-ca-accent-light hover:bg-ca-accent/30 border border-ca-accent/50 font-mono text-[9px] h-7 px-2">Generate Cohort Invite</Button>
              <input type="text" placeholder={t("searchIDNameWallet")} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full sm:w-64 rounded border border-border/60 bg-background py-1.5 px-3 text-xs font-mono focus:border-ca-accent focus:outline-none" />
              <Button size="sm" variant="outline" onClick={fetchStudents} className="font-mono text-[10px] tracking-wider uppercase border-border/60">
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {loading ? <div className="text-center py-8 font-mono text-xs text-muted-foreground animate-pulse">{t("lOADINGSTUDENTPROFILES")}</div> : error ? <div className="text-center py-8 font-mono text-xs text-ca-danger">
              {error}
            </div> : filteredStudents.length === 0 ? <div className="text-center py-8 font-mono text-xs text-muted-foreground">{t("nOREGISTEREDORWHITELISTED")}</div> : <div className="overflow-x-auto w-full">
              <table className="w-full text-left border-collapse font-mono text-xs">
                <thead>
                  <tr className="border-b border-border/60 text-[10px] uppercase text-muted-foreground tracking-wider">
                    <th className="p-3 font-bold">{t("studentName")}</th>
                    <th className="p-3 font-bold">{t("studentID")}</th>
                    <th className="p-3 font-bold">{t("email")}</th>
                    <th className="p-3 font-bold">{t("walletAddress")}</th>
                    <th className="p-3 font-bold">{t("status")}</th>
                    <th className="p-3 font-bold text-right">{t("actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.map(s => <tr key={s.id} className="border-b border-border/20 hover:bg-muted/10 transition-colors">
                      <td className="p-3 text-foreground font-semibold">{s.fullName}</td>
                      <td className="p-3">{s.studentId}</td>
                      <td className="p-3 text-muted-foreground">{s.email}</td>
                      <td className="p-3 text-muted-foreground">
                        {s.walletAddress ? truncateAddress(s.walletAddress, 4) : "No Wallet Linked (Whitelisted)"}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${s.status === "approved" ? "bg-green-500/10 text-green-400 border border-green-500/30" : s.status === "pending" ? "bg-yellow-500/10 text-yellow-400 border border-yellow-500/30 animate-pulse" : "bg-red-500/10 text-red-400 border border-red-500/30"}`}>
                          {s.status}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex gap-2 justify-end items-center">
                          <Button size="sm" variant="outline" onClick={() => {
                    startTransition(() => {
                      setSelectedStudentForEdit(s);
                      setEditName(s.fullName);
                      setEditEmail(s.email);
                      setEditWallet(s.walletAddress || "");
                      setIsEditModalOpen(true);
                    });
                  }} className="font-mono text-[9px] px-2 py-1 h-6 border-muted-foreground/30 text-muted-foreground hover:bg-muted/30">{t("eDIT")}</Button>

                          {!s.walletAddress && <Button size="sm" variant="outline" onClick={() => {
                    startTransition(() => {
                      setSelectedStudentForWallet(s);
                      setIsWalletModalOpen(true);
                    });
                  }} className="font-mono text-[9px] px-2 py-1 h-6 border-ca-accent text-ca-accent hover:bg-ca-accent hover:text-white">{t("bINDWALLET")}</Button>}
                          {s.status === "pending" && s.walletAddress && <div className="flex gap-2 justify-end">
                              <Button size="sm" onClick={() => handleUpdateStatus(s.walletAddress, "approved")} className="bg-green-600 hover:bg-green-700 text-white font-mono text-[9px] px-2 py-1 h-6">{t("aPPROVE")}</Button>
                              <Button size="sm" onClick={() => handleUpdateStatus(s.walletAddress, "rejected")} className="bg-red-600 hover:bg-red-700 text-white font-mono text-[9px] px-2 py-1 h-6">{t("rEJECT")}</Button>
                            </div>}
                          {s.status === "approved" && s.walletAddress && <Button size="sm" onClick={() => handleUpdateStatus(s.walletAddress, "rejected")} className="bg-red-950/20 hover:bg-red-950/45 text-red-400 border border-red-900/50 font-mono text-[9px] px-2 py-1 h-6">{t("rEVOKE")}</Button>}
                          {s.status === "rejected" && s.walletAddress && <Button size="sm" onClick={() => handleUpdateStatus(s.walletAddress, "approved")} className="bg-green-950/20 hover:bg-green-950/45 text-green-400 border border-green-900/50 font-mono text-[9px] px-2 py-1 h-6">{t("aPPROVE")}</Button>}
                        </div>
                      </td>
                    </tr>)}
                </tbody>
              </table>
            </div>}
        </GlowCard>}

      {activeTab === "bulk" && <GlowCard className="p-6 relative overflow-hidden" glow>
          <div className="space-y-1 mb-6 border-b border-border/40 pb-3">
            <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("cSVBulkWhitelistOnboarding")}</h3>
            <p className="text-xs text-muted-foreground">{t("batchimportstudentstopreapprove")}<span className="font-mono text-[10px] text-foreground bg-muted/40 px-1 py-0.5 rounded">{t("fullNameStudentIDEmail")}</span>
            </p>
          </div>

          <form onSubmit={handleBulkUpload} className="space-y-6">
            <FileDropZone onFileSelect={setCsvFile} selectedFile={csvFile} accept=".csv" maxSizeMB={5} />

            <div className="relative flex py-2 items-center">
              <div className="flex-grow border-t border-border/40"></div>
              <span className="flex-shrink mx-4 text-muted-foreground font-mono text-[10px] uppercase">{t("oRPASTERECORDS")}</span>
              <div className="flex-grow border-t border-border/40"></div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="csvText" className="text-xs font-mono font-bold uppercase tracking-wider">{t("commaSeparatedText")}</Label>
              <textarea id="csvText" rows={5} placeholder={t("johnDoe10931293johndoeuniversityeduAliceSmith29304822alicesmithuniversityedu")} value={csvText} onChange={e => setCsvText(e.target.value)} disabled={!!csvFile} className="w-full rounded-lg border border-border/60 bg-background py-2.5 px-4 text-xs font-mono focus:border-ca-accent focus:outline-none disabled:opacity-50" />
            </div>

            {bulkError && <div className="p-3 bg-ca-danger/8 border border-ca-danger/20 rounded text-[11px] font-mono text-ca-danger flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{bulkError}</span>
              </div>}

            {bulkStatus && <div className="p-3 bg-green-500/10 border border-green-500/30 rounded text-[11px] font-mono text-green-400 flex items-center gap-2">
                <span className="size-2 rounded-full bg-green-400" />
                <span>{bulkStatus}</span>
              </div>}

            <Button type="submit" disabled={bulkLoading} className="w-full bg-ca-accent text-white hover:bg-ca-accent-hover font-mono text-xs py-4 flex items-center justify-center gap-1.5">
              {bulkLoading ? <>
                  <RefreshCw className="h-4 w-4 animate-spin" />{t("wHITELISTINGSTUDENTS")}</> : <>
                  <Upload className="h-4 w-4" />{t("uPLOADWHITELIST")}</>}
            </Button>
          </form>
        </GlowCard>}

      {activeTab === "trequests" && <GlowCard className="p-6 relative overflow-hidden" glow>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border/40 pb-3 mb-4 gap-3">
            <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("pendingTranscriptRequests")}</h3>
            <Button size="sm" variant="outline" type="button" onClick={fetchTranscriptRequests} className="font-mono text-[10px] tracking-wider uppercase border-border/60">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>

          {tRequestsLoading ? <div className="text-center py-8 font-mono text-xs text-muted-foreground animate-pulse">{t("lOADINGTRANSCRIPTREQUESTS")}</div> : tRequests.length === 0 ? <div className="text-center py-8 font-mono text-xs text-muted-foreground">{t("nOPENDINGTRANSCRIPTREQUESTS")}</div> : <div className="overflow-x-auto w-full">
              <table className="w-full text-left border-collapse font-mono text-xs">
                <thead>
                  <tr className="border-b border-border/60 text-[10px] uppercase text-muted-foreground tracking-wider">
                    <th className="p-3 font-bold">{t("studentName")}</th>
                    <th className="p-3 font-bold">{t("studentID")}</th>
                    <th className="p-3 font-bold">{t("email")}</th>
                    <th className="p-3 font-bold">{t("walletAddress")}</th>
                    <th className="p-3 font-bold">{t("requestedAt")}</th>
                    <th className="p-3 font-bold text-right">{t("actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {tRequests.map(r => <tr key={r.id} className="border-b border-border/20 hover:bg-muted/10 transition-colors">
                      <td className="p-3 text-foreground font-semibold">{r.studentName}</td>
                      <td className="p-3">{r.studentId}</td>
                      <td className="p-3 text-muted-foreground">{r.email}</td>
                      <td className="p-3 text-muted-foreground">
                        {r.studentWallet ? truncateAddress(r.studentWallet, 4) : "N/A"}
                      </td>
                      <td className="p-3 text-muted-foreground">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </td>
                      <td className="p-3 text-right">
                        <Link href={`/issue?studentId=${encodeURIComponent(r.studentId)}&requestId=${r.id}`}>
                          <Button size="sm" type="button" className="font-mono text-[9px] px-2 py-1 h-6 bg-ca-accent hover:bg-ca-accent/90 text-white">{t("iSSUETRANSCRIPT")}</Button>
                        </Link>
                      </td>
                    </tr>)}
                </tbody>
              </table>
            </div>}
        </GlowCard>}

      {activeTab === "issued" && <GlowCard className="p-6 relative overflow-hidden" glow>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border/40 pb-3 mb-4 gap-3">
            <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("issuedAcademicCredentials")}</h3>
            <Button size="sm" variant="outline" type="button" onClick={fetchIssuedTranscripts} className="font-mono text-[10px] tracking-wider uppercase border-border/60">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>

          {issuedLoading ? <div className="text-center py-8 font-mono text-xs text-muted-foreground animate-pulse">{t("lOADINGISSUEDTRANSCRIPTS")}</div> : issuedTranscripts.length === 0 ? <div className="text-center py-8 font-mono text-xs text-muted-foreground">{t("nOISSUEDTRANSCRIPTSFOUND")}</div> : <div className="overflow-x-auto w-full">
              <table className="w-full text-left border-collapse font-mono text-xs">
                <thead>
                  <tr className="border-b border-border/60 text-[10px] uppercase text-muted-foreground tracking-wider">
                    <th className="p-3 font-bold">{t("recordID")}</th>
                    <th className="p-3 font-bold">{t("studentHash")}</th>
                    <th className="p-3 font-bold">{t("dateIssued")}</th>
                    <th className="p-3 font-bold">{t("status")}</th>
                    <th className="p-3 font-bold text-right">{t("actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {issuedTranscripts.map(tr => {
              const ipfsUrl = tr.metadataCid ? `https://gateway.pinata.cloud/ipfs/${tr.metadataCid}` : "#";
              return <tr key={tr.recordId} className="border-b border-border/20 hover:bg-muted/10 transition-colors">
                        <td className="p-3 font-semibold text-foreground">
                          {tr.recordId.slice(0, 16)}...{tr.recordId.slice(-14)}
                        </td>
                        <td className="p-3 text-muted-foreground">
                          {tr.studentHash.slice(0, 14)}...</td>
                        <td className="p-3 text-muted-foreground">
                          {new Date(tr.issuedAt || tr.createdAt).toLocaleDateString()}
                        </td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${tr.status === "Active" ? "bg-green-500/10 text-green-400 border border-green-500/30" : tr.status === "Amended" ? "bg-yellow-500/10 text-yellow-400 border border-yellow-500/30" : "bg-red-500/10 text-red-400 border border-red-500/30"}`}>
                            {tr.status || "Active"}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex gap-2 justify-end items-center">
                            {tr.metadataCid && <a href={ipfsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center font-mono text-[9px] font-bold tracking-wider uppercase bg-green-950/20 text-green-400 border border-green-900/50 hover:bg-green-950/45 px-2.5 py-1.5 rounded transition-all">{t("iPFS")}</a>}
                            <Link href={`/issued/${tr.recordId}?registry=${tr.registryAddr}`}>
                              <Button size="sm" type="button" className="font-mono text-[9px] px-2.5 py-1.5 h-7 bg-ca-accent hover:bg-ca-accent/90 text-white">{t("dETAILS")}</Button>
                            </Link>
                          </div>
                        </td>
                      </tr>;
            })}
                </tbody>
              </table>
            </div>}
        </GlowCard>}

      {activeTab === "winstitutions" && <GlowCard className="p-6 relative overflow-hidden" glow>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border/40 pb-3 mb-4 gap-3">
            <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("pendingInstitutionWhitelist")}</h3>
            <Button size="sm" variant="outline" type="button" onClick={fetchPendingInsts} className="font-mono text-[10px] tracking-wider uppercase border-border/60">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>

          {instsLoading ? <div className="text-center py-8 font-mono text-xs text-muted-foreground animate-pulse">{t("lOADINGPENDINGINSTITUTIONS")}</div> : pendingInsts.length === 0 ? <div className="text-center py-8 font-mono text-xs text-muted-foreground">{t("nOPENDINGWHITELISTREQUESTS")}</div> : <div className="overflow-x-auto w-full">
              <table className="w-full text-left border-collapse font-mono text-xs">
                <thead>
                  <tr className="border-b border-border/60 text-[10px] uppercase text-muted-foreground tracking-wider">
                    <th className="p-3 font-bold">{t("organizationName")}</th>
                    <th className="p-3 font-bold">{t("contactEmail")}</th>
                    <th className="p-3 font-bold">{t("walletAddress")}</th>
                    <th className="p-3 font-bold">{t("requestedAt")}</th>
                    <th className="p-3 font-bold text-right">{t("actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingInsts.map(inst => <tr key={inst.id} className="border-b border-border/20 hover:bg-muted/10 transition-colors">
                      <td className="p-3 text-foreground font-semibold">{inst.name}</td>
                      <td className="p-3 text-muted-foreground">{inst.email}</td>
                      <td className="p-3 font-mono text-muted-foreground">
                        {truncateAddress(inst.walletAddress, 6)}
                      </td>
                      <td className="p-3 text-muted-foreground">
                        {new Date(inst.createdAt).toLocaleDateString()}
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Button size="sm" type="button" onClick={() => handleApproveInst(inst.id)} className="font-mono text-[9px] px-2 py-1 h-7 bg-ca-success hover:bg-ca-success/90 text-white font-bold">{t("aPPROVE")}</Button>
                          <Button size="sm" type="button" variant="outline" onClick={() => handleRejectInst(inst.id)} className="font-mono text-[9px] px-2 py-1 h-7 border-ca-danger/30 hover:bg-ca-danger/10 text-ca-danger font-bold">{t("rEJECT")}</Button>
                        </div>
                      </td>
                    </tr>)}
                </tbody>
              </table>
            </div>}
        </GlowCard>}

      {activeTab === "apikeys" && <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 space-y-6">
            <GlowCard className="p-6 relative overflow-hidden" glow>
              <div className="space-y-1 mb-6 border-b border-border/40 pb-3">
                <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("generateSISAPIKey")}</h3>
                <p className="text-[10px] text-muted-foreground leading-normal">{t("issueadedicatedAPI")}</p>
              </div>

              <form onSubmit={handleIssueToken} className="space-y-4">
                <div className="space-y-1.5">
                  <Label className="text-[10px] font-mono font-bold uppercase tracking-wider">{t("systemAppName")}</Label>
                  <input type="text" required value={issueTokenName} onChange={e => setIssueTokenName(e.target.value)} placeholder={t("egBannerSISIntegration")} className="w-full rounded-lg border border-border/60 bg-background py-2 px-3 text-xs font-mono focus:border-ca-accent focus:outline-none" />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-[10px] font-mono font-bold uppercase tracking-wider">{t("expiration")}</Label>
                  <select value={issueTokenDays} onChange={e => setIssueTokenDays(e.target.value)} className="w-full rounded-lg border border-border/60 bg-background py-2 px-3 text-xs font-mono focus:border-ca-accent focus:outline-none">
                    <option value="30">{t("30Days")}</option>
                    <option value="90">{t("90Days")}</option>
                    <option value="365">{t("1Year")}</option>
                    <option value="3650">{t("10YearsNever")}</option>
                  </select>
                </div>

                <Button type="submit" disabled={tokenIssueLoading} className="w-full bg-ca-accent text-white hover:bg-ca-accent-hover font-mono text-xs py-3 flex items-center justify-center gap-1.5 uppercase">
                  {tokenIssueLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlusCircle className="h-4 w-4" />}{t("issueAPIKey")}</Button>
              </form>
            </GlowCard>
          </div>

          <div className="lg:col-span-2">
            <GlowCard className="p-6 relative overflow-hidden" glow>
              <div className="flex justify-between items-center border-b border-border/40 pb-3 mb-4">
                <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("activeIntegrations")}</h3>
                <Button size="sm" variant="outline" onClick={fetchApiTokens} className="font-mono text-[10px] tracking-wider uppercase border-border/60">
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              </div>

              {tokensLoading ? <div className="text-center py-8 font-mono text-xs text-muted-foreground animate-pulse">{t("lOADINGAPIKEYS")}</div> : apiTokens.length === 0 ? <div className="text-center py-8 font-mono text-[10px] text-muted-foreground uppercase">{t("nOAPIKEYSISSUED")}</div> : <div className="overflow-x-auto w-full">
                  <table className="w-full text-left border-collapse font-mono text-xs">
                    <thead>
                      <tr className="border-b border-border/60 text-[9px] uppercase text-muted-foreground tracking-wider bg-muted/10">
                        <th className="p-3 font-bold">{t("systemName")}</th>
                        <th className="p-3 font-bold">{t("aPIKeyToken")}</th>
                        <th className="p-3 font-bold">{t("status")}</th>
                        <th className="p-3 font-bold">{t("expires")}</th>
                        <th className="p-3 font-bold text-right">{t("action")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {apiTokens.map(token => <tr key={token.id} className={`border-b border-border/20 transition-colors ${!token.isActive ? 'opacity-50' : 'hover:bg-muted/10'}`}>
                          <td className="p-3 text-foreground font-semibold">{token.institutionName}</td>
                          <td className="p-3">
                            <span className="bg-muted/30 px-2 py-1 rounded text-[10px] border border-border/40 font-mono blur-[3px] hover:blur-none transition-all cursor-pointer">
                              {token.token}
                            </span>
                          </td>
                          <td className="p-3">
                            {token.isActive ? <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-green-500/10 text-green-400">{t("active")}</span> : <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-red-500/10 text-red-400">{t("revoked")}</span>}
                          </td>
                          <td className="p-3 text-muted-foreground">
                            {token.expiresAt ? new Date(token.expiresAt).toLocaleDateString() : "Never"}
                          </td>
                          <td className="p-3 text-right">
                            {token.isActive && <Button size="sm" onClick={() => handleRevokeToken(token.id)} className="bg-red-950/20 hover:bg-red-950/45 text-red-400 border border-red-900/50 font-mono text-[9px] px-2 py-1 h-6">{t("rEVOKE")}</Button>}
                          </td>
                        </tr>)}
                    </tbody>
                  </table>
                </div>}
            </GlowCard>
          </div>
        </div>}

      {/* Wallet Bind Modal */}
      {isWalletModalOpen && selectedStudentForWallet && <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 animate-in fade-in">
          <GlowCard className="p-6 w-full max-w-md space-y-4" glow>
            <div className="flex items-center justify-between border-b border-border/40 pb-3">
              <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("bindWalletAddress")}</h3>
              <button onClick={() => setIsWalletModalOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <p className="text-xs text-muted-foreground font-mono">{t("linkawalletaddress")}<strong>{selectedStudentForWallet.fullName}</strong> ({selectedStudentForWallet.studentId})</p>

            <form onSubmit={handleBindWallet} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="walletAddr" className="text-[10px] font-mono font-bold uppercase tracking-wider">{t("walletAddress0x")}</Label>
                <input id="walletAddr" type="text" placeholder={t("0x")} value={newWalletAddress} onChange={e => setNewWalletAddress(e.target.value)} className="w-full rounded-lg border border-border/60 bg-background py-2 px-3 text-xs font-mono focus:border-ca-accent focus:outline-none" required />
              </div>

              <Button type="submit" disabled={bindLoading} className="w-full bg-ca-accent text-white hover:bg-ca-accent-hover font-mono text-xs py-2 flex items-center justify-center gap-1.5">
                {bindLoading ? <><RefreshCw className="h-3 w-3 animate-spin" />{t("bINDING")}</> : <><Check className="h-3 w-3" />{t("cONFIRMBIND")}</>}
              </Button>
            </form>
          </GlowCard>
        </div>}
      {/* Edit Student Details Modal */}
      {isEditModalOpen && selectedStudentForEdit && <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="bg-card border border-border/60 rounded-xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex justify-between items-center border-b border-border/40 pb-3">
              <h3 className="font-mono font-bold tracking-wider text-ca-accent text-sm uppercase">{t("editStudentDetails")}</h3>
              <button onClick={() => setIsEditModalOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <div className="space-y-3 pt-2">
              <div className="space-y-1">
                <label className="text-[10px] font-mono text-muted-foreground uppercase">{t("fULLNAME")}</label>
                <input type="text" value={editName} onChange={e => setEditName(e.target.value)} className="w-full rounded border border-border/60 bg-background py-2 px-3 text-xs font-mono focus:border-ca-accent focus:outline-none" />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-mono text-muted-foreground uppercase">{t("email")}</label>
                <input type="email" value={editEmail} onChange={e => setEditEmail(e.target.value)} className="w-full rounded border border-border/60 bg-background py-2 px-3 text-xs font-mono focus:border-ca-accent focus:outline-none" />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-mono text-muted-foreground uppercase">{t("walletAddressOptional")}</label>
                <input type="text" value={editWallet} onChange={e => setEditWallet(e.target.value)} placeholder="0x..." className="w-full rounded border border-border/60 bg-background py-2 px-3 text-xs font-mono focus:border-ca-accent focus:outline-none" />
              </div>
              <Button onClick={handleEditStudent} disabled={editLoading} className="w-full bg-ca-accent text-white hover:bg-ca-accent-hover font-mono text-xs mt-2">
                {editLoading ? <RefreshCw className="h-3.5 w-3.5 animate-spin mr-2" /> : <Save className="h-3.5 w-3.5 mr-2" />}
                {t("saveChanges")}
              </Button>
            </div>
          </div>
        </div>}

      <OtpApprovalModal 
        isOpen={isOtpModalOpen} 
        onClose={() => setIsOtpModalOpen(false)} 
        pendingWallets={pendingRequests.filter(s => s.walletAddress).map(s => s.walletAddress as string)} 
        onSuccess={() => {
          fetchStudents();
        }} 
      />

      <CohortCodeModal 
        isOpen={isCohortModalOpen} 
        onClose={() => setIsCohortModalOpen(false)} 
        registrarAddress={registrarAddress} 
      />

    </div>;
}
export default function DashboardPage() {
  const t = useTranslations("Common");
  const {
    address,
    isConnecting,
    isReconnecting
  } = useAccount();
  const {
    role
  } = useRoleStore();
  const {
    isLoading: isRbacLoading
  } = useRBAC();
  const {
    data: stats
  } = usePlatformStats();
  const {
    data: adminAddress
  } = usePlatformAdmin();
  const mounted = useSyncExternalStore(subscribeToNothing, () => true, () => false);

  // State for live DB stats
  const [dbStats, setDbStats] = useState<PlatformDbStats | null>(null);

  // State for live logs
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  // Student request states
  const [requestLoading, setRequestLoading] = useState(false);
  const [requestResult, setRequestResult] = useState<{
    text: string;
    type: "success" | "info" | "error";
  } | null>(null);
  const handleRequestTranscript = async () => {
    if (!address) return;
    try {
      setRequestLoading(true);
      setRequestResult(null);
      const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
      const res = await fetch(`${API_URL}/api/transcripts/request`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          studentWallet: address
        })
      });
      const data = await res.json();
      if (res.ok) {
        if (data.status === "sent") {
          setRequestResult({
            text: data.message,
            type: "success"
          });
        } else {
          setRequestResult({
            text: data.message,
            type: "info"
          });
        }
      } else {
        setRequestResult({
          text: data.error || "Failed to submit request.",
          type: "error"
        });
      }
    } catch (err) {
      setRequestResult({
        text: "Error submitting transcript request.",
        type: "error"
      });
    } finally {
      setRequestLoading(false);
    }
  };
  const isAdmin = address && adminAddress && address.toLowerCase() === adminAddress.toLowerCase();
  const totalUniversities = stats ? Number(stats[0]) : 0;
  const activeCount = stats ? Number(stats[1]) : 0;
  useEffect(() => {
    const fetchDbStats = async () => {
      try {
        const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
        const res = await fetch(`${API_URL}/api/stats/platform`);
        if (res.ok) {
          const data = await res.json();
          setDbStats(data);
        }
      } catch (err) {
        console.error("Failed to load db stats:", err);
      }
    };
    const fetchLogs = async () => {
      try {
        setLogsLoading(true);
        const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
        const res = await fetch(`${API_URL}/api/logs`);
        if (res.ok) {
          const data = await res.json();
          setLogs(data);
        }
      } catch (e) {
        console.error("Failed to load logs:", e);
      } finally {
        setLogsLoading(false);
      }
    };
    fetchDbStats();
    fetchLogs();

    // Poll every 10 seconds for real-time vibe
    const interval = setInterval(() => {
      fetchDbStats();
      fetchLogs();
    }, 10000);
    return () => clearInterval(interval);
  }, []);
  const getDashboardTitle = () => {
    switch (role) {
      case "admin":
        return "Platform Admin Console";
      case "registrar":
        return "University Registrar Dashboard";
      case "student":
        return "Student Credential Hub";
      case "verifier":
        return "Verifier Portal";
      default:
        return "CredAxis Terminal";
    }
  };

  // Only block on role === null if we actually have an address and are trying to resolve it.
  const isResolvingRole = !!address && role === null;
  if (!mounted || isConnecting || isReconnecting || isRbacLoading || isResolvingRole) {
    return <div className="mx-auto max-w-6xl space-y-10 animate-pulse">
        <div className="h-8 bg-muted rounded w-64 mb-4" />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="h-32 bg-muted rounded" />
          <div className="h-32 bg-muted rounded" />
          <div className="h-32 bg-muted rounded" />
          <div className="h-32 bg-muted rounded" />
        </div>
      </div>;
  }
  return <div className="mx-auto max-w-6xl space-y-10 animate-fade-in">
      {/* Header Section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/40 pb-6">
        <div className="space-y-1">
          <SectionLabel index={1} label="OVERVIEW" />
          <h1 className="text-3xl font-mono font-bold tracking-tight uppercase text-foreground">
            {getDashboardTitle()}
          </h1>
          <p className="text-xs text-muted-foreground">{t("connectedWallet")}<span className="font-mono text-[11px] text-foreground bg-muted/40 px-1.5 py-0.5 rounded">{address ? truncateAddress(address, 6) : "Not Connected"}</span>
          </p>
        </div>
      </div>

      {role === "registrar" ? <RegistrarDashboardView registrarAddress={address || ""} /> : <>
          {/* Main Metric Cards - Only for Admin */}
          {role === "admin" && <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Registered Universities" value={String(totalUniversities)} icon={<Building2 className="h-5 w-5" />} accent="default" trend="All instances" />
              <StatCard label="Active Networks" value={String(activeCount)} icon={<ShieldCheck className="h-5 w-5" />} accent="success" trend={`${totalUniversities - activeCount} suspended`} />
              <StatCard label="Transcripts Issued" value={dbStats ? String(dbStats.totalTranscripts) : "..."} icon={<FileText className="h-5 w-5" />} accent="teal" trend="From live database" />
              <StatCard label="Verifications Done" value={dbStats ? String(dbStats.totalVerifications) : "..."} icon={<CheckCircle2 className="h-5 w-5" />} accent="success" trend="Verified on-chain" />
            </div>}

          {/* Dynamic Content Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Quick Actions Column */}
            <div className="md:col-span-1 space-y-6">
              <SectionLabel index={2} label="QUICK ACTIONS" />
              
              <div className="space-y-3">
                {role === "admin" && <Link href="/admin" className="block group">
                    <GlowCard className="p-4 hover:border-ca-accent hover:bg-card/45 transition-all">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-ca-danger/10 rounded-lg text-ca-danger">
                          <Building2 className="h-5 w-5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground group-hover:text-ca-accent transition-colors">{t("deployUniversity")}</h4>
                          <p className="text-[10px] text-muted-foreground">{t("registernewinstitutionsonchain")}</p>
                        </div>
                      </div>
                    </GlowCard>
                  </Link>}

                {(role as string === "registrar" || !role) && <Link href="/issue" className="block group">
                    <GlowCard className="p-4 hover:border-ca-accent hover:bg-card/45 transition-all">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-ca-accent/10 rounded-lg text-ca-accent">
                          <PlusCircle className="h-5 w-5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground group-hover:text-ca-accent transition-colors">{t("issueCredentials")}</h4>
                          <p className="text-[10px] text-muted-foreground">{t("registertranscriptrecordfor")}</p>
                        </div>
                      </div>
                    </GlowCard>
                  </Link>}

                {(role === "student" || !role) && <>
                    <Link href="/transcripts" className="block group">
                      <GlowCard className="p-4 hover:border-ca-teal/10 hover:bg-card/45 transition-all">
                        <div className="flex items-center gap-3">
                          <div className="p-2 bg-ca-teal/10 rounded-lg text-ca-teal">
                            <FileText className="h-5 w-5" />
                          </div>
                          <div>
                            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground group-hover:text-ca-accent transition-colors">{t("myTranscripts")}</h4>
                            <p className="text-[10px] text-muted-foreground">{t("viewyouracademicrecords")}</p>
                          </div>
                        </div>
                      </GlowCard>
                    </Link>

                    <Link href="/access" className="block group">
                      <GlowCard className="p-4 hover:border-ca-accent hover:bg-card/45 transition-all">
                        <div className="flex items-center gap-3">
                          <div className="p-2 bg-ca-success/10 rounded-lg text-ca-success">
                            <Lock className="h-5 w-5" />
                          </div>
                          <div>
                            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground group-hover:text-ca-accent transition-colors">{t("accessDelegation")}</h4>
                            <p className="text-[10px] text-muted-foreground">{t("grantrevokeverifierpermissions")}</p>
                          </div>
                        </div>
                      </GlowCard>
                    </Link>

                    <button onClick={handleRequestTranscript} disabled={requestLoading} className="block group text-left w-full focus:outline-none">
                      <GlowCard className="p-4 hover:border-ca-accent hover:bg-card/45 transition-all">
                        <div className="flex items-center gap-3">
                          <div className="p-2 bg-ca-accent/10 rounded-lg text-ca-accent">
                            {requestLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                          </div>
                          <div>
                            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground group-hover:text-ca-accent transition-colors">
                              {requestLoading ? "Requesting..." : "Request Transcript"}
                            </h4>
                            <p className="text-[10px] text-muted-foreground">{t("automailtoinboxor")}</p>
                          </div>
                        </div>
                      </GlowCard>
                    </button>

                    {requestResult && <div className={`p-3 rounded font-mono text-[10px] border ${requestResult.type === "success" ? "bg-ca-success/8 text-ca-success border-ca-success/20" : requestResult.type === "info" ? "bg-ca-accent/8 text-ca-accent border-ca-accent/20" : "bg-ca-danger/8 text-ca-danger border-ca-danger/20"}`}>
                        {requestResult.text}
                      </div>}
                  </>}

                <Link href="/verify-onchain" className="block group">
                  <GlowCard className="p-4 hover:border-ca-success/10 hover:bg-card/45 transition-all">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-ca-success/10 rounded-lg text-ca-success">
                        <UserCheck className="h-5 w-5" />
                      </div>
                      <div>
                        <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground group-hover:text-ca-accent transition-colors">{t("onChainVerification")}</h4>
                        <p className="text-[10px] text-muted-foreground">{t("verifytranscriptcryptographichashes")}</p>
                      </div>
                    </div>
                  </GlowCard>
                </Link>
              </div>
            </div>

            {/* Dynamic Activity/News Section - Only for Admin */}
            {role === "admin" && <div className="md:col-span-2 space-y-6">
                <SectionLabel index={3} label="REALTIME NETWORK METRICS" />
                
                <GlowCard className="p-6 relative overflow-hidden" glow>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-border/40 pb-3">
                      <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("recentActivities")}</h3>
                      <span className="text-[10px] font-mono text-muted-foreground">{t("lIVESTREAMING")}</span>
                    </div>

                    <div className="space-y-4 font-mono">
                      {logsLoading && logs.length === 0 ? <div className="text-center py-8 text-xs text-muted-foreground animate-pulse">{t("lOADINGNETWORKSTREAM")}</div> : logs.length === 0 ? <div className="text-center py-8 text-xs text-muted-foreground">{t("nORECENTACTIVITIESDETECTED")}</div> : logs.slice(0, 5).map((log, index) => {
                  const timeAgo = (dateStr: string) => {
                    const seconds = Math.floor((new Date().getTime() - new Date(dateStr).getTime()) / 1000);
                    if (seconds < 60) return `${seconds}s ago`;
                    const minutes = Math.floor(seconds / 60);
                    if (minutes < 60) return `${minutes}m ago`;
                    const hours = Math.floor(minutes / 60);
                    if (hours < 24) return `${hours}h ago`;
                    return new Date(dateStr).toLocaleDateString();
                  };
                  const getBulletColor = () => {
                    switch (log.type) {
                      case "university_registered":
                        return "bg-ca-accent";
                      case "transcript_issued":
                        return "bg-ca-success";
                      case "status_changed":
                        return "bg-ca-danger";
                      default:
                        return "bg-muted";
                    }
                  };
                  return <div key={index} className="flex items-start justify-between text-xs border-b border-border/20 pb-3">
                              <div className="space-y-1">
                                <p className="text-foreground font-semibold flex items-center gap-1.5 uppercase text-[9px] tracking-wider">
                                  <span className={cn("h-1.5 w-1.5 rounded-full", getBulletColor())} />
                                  {log.type.replace(/_/g, " ")}
                                </p>
                                <p className="text-[10px] text-muted-foreground leading-normal">{log.description}</p>
                                {log.txHash && <a href={`https://sepolia.etherscan.io/tx/${log.txHash}`} target="_blank" rel="noopener noreferrer" className="text-[9px] text-ca-accent hover:underline block pt-0.5">{t("tX")}{log.txHash.slice(0, 10)}{t("text181")}{log.txHash.slice(-6)}
                                  </a>}
                              </div>
                              <span className="text-[9px] text-muted-foreground shrink-0 pl-4">{timeAgo(log.timestamp)}</span>
                            </div>;
                })}
                    </div>
                  </div>
                </GlowCard>
              </div>}
          </div>
        </>}
    </div>;
}