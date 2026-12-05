"use client";

import { useTranslations } from "next-intl";
import React, { useState } from "react";
import { type Address } from "viem";
import { useAccount, useWriteContract } from "wagmi";
import { transcriptRegistryAbi, CHAIN } from "@/lib/contracts";
import { useRoleStore } from "@/lib/stores/role-store";
import { useWallets } from "@privy-io/react-auth";
import { usePlatformStats, usePlatformAdmin, useUniversityCount, useUniversity, useDeployUniversity, useDeactivateUniversity, useReactivateUniversity } from "@/hooks/use-university-factory";
import { REGISTRAR_ROLE } from "@/hooks/use-transcript-registry";
import { StatCard } from "@/components/ui/stat-card";
import { GlowCard } from "@/components/ui/glow-card";
import { SectionLabel } from "@/components/ui/section-label";
import { AddressInput } from "@/components/ui/address-input";
import { StatusBadge } from "@/components/ui/status-badge";
import { HashDisplay } from "@/components/ui/hash-display";
import { TxPanel } from "@/components/ui/tx-panel";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Shield, Sparkles, Building2, Plus, AlertTriangle, Play, Pause, RefreshCw } from "lucide-react";
import { VerifierTokenManager } from "@/components/app/verifier-token-manager";
interface LogItem {
  type: string;
  description: string;
  operator: string;
  timestamp: string;
  txHash: string | null;
}
function ActivityLogs() {
  const t = useTranslations("Common");
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
  const loadLogs = async () => {
    try {
      const res = await fetch(`${API_URL}/api/logs`);
      if (res.ok) {
        const data = await res.json();
        setLogs(data);
      } else {
        setError("Failed to fetch system activity logs.");
      }
    } catch (e) {
      setError("Failed to connect to backend server.");
    } finally {
      setLoading(false);
    }
  };
  const fetchLogs = () => {
    setLoading(true);
    return loadLogs();
  };
  React.useEffect(() => {
    const loadInitialLogs = async () => {
      await loadLogs();
    };
    loadInitialLogs();
  }, []);
  return <div className="space-y-4">
      <div className="flex items-center justify-between">
        <SectionLabel index={3} label="GLOBAL SYSTEM ACTIVITY LOGS" />
        <Button size="sm" variant="outline" onClick={fetchLogs} className="font-mono text-[10px] tracking-wider uppercase border-border/60">
          <RefreshCw className="h-3 w-3 mr-1" />{t("rEFRESH")}</Button>
      </div>

      <GlowCard className="p-6 relative overflow-hidden" glow>
        {loading ? <div className="text-center py-8 font-mono text-xs text-muted-foreground animate-pulse">{t("lOADINGEVENTINDEXERLOGS")}</div> : error ? <div className="text-center py-8 font-mono text-xs text-ca-danger">
            {error}
          </div> : logs.length === 0 ? <div className="text-center py-8 font-mono text-xs text-muted-foreground">{t("nOSYSTEMLOGSFOUND")}</div> : <div className="space-y-4 font-mono text-xs max-h-[400px] overflow-y-auto pr-2">
            {logs.map((log, index) => {
          let dotColor = "bg-ca-accent";
          if (log.type === "university_registered") dotColor = "bg-ca-success";
          if (log.type === "status_changed") dotColor = "bg-ca-danger";
          return <div key={index} className="flex flex-col sm:flex-row sm:items-start justify-between border-b border-border/20 pb-3 last:border-0 last:pb-0 gap-2">
                  <div className="space-y-1">
                    <p className="text-foreground font-semibold flex items-center gap-1.5 uppercase text-[10px]">
                      <span className={cn("h-1.5 w-1.5 rounded-full", dotColor)} />
                      {log.type.replace(/_/g, " ")}
                    </p>
                    <p className="text-[10px] text-muted-foreground leading-relaxed">
                      {log.description}
                    </p>
                    <p className="text-[9px] text-muted-foreground/60">{t("operator")}{log.operator}
                      {log.txHash && ` | Tx: ${log.txHash.slice(0, 10)}...`}
                    </p>
                  </div>
                  <span className="text-[10px] text-muted-foreground shrink-0 sm:pl-4">
                    {new Date(log.timestamp).toLocaleString()}
                  </span>
                </div>;
        })}
          </div>}
      </GlowCard>
    </div>;
}
interface UniversityRowProps {
  id: bigint;
  onDeactivate: (id: bigint, reason: string) => void;
  onReactivate: (id: bigint) => void;
  isDeactivatePending: boolean;
  isReactivatePending: boolean;
}
const UniversityRow = React.memo(function UniversityRow({
  id,
  onDeactivate,
  onReactivate,
  isDeactivatePending,
  isReactivatePending
}: UniversityRowProps) {
  const t = useTranslations("Common");
  const {
    data
  } = useUniversity(id);
  if (!data) return null;
  const {
    name,
    contractAddress,
    registrar,
    isActive
  } = data;
  return <tr className="border-b border-border/40 hover:bg-muted/10 transition-colors">
      <td className="p-4 font-mono font-bold text-foreground text-xs uppercase">{name}</td>
      <td className="p-4 font-mono text-xs">
        <HashDisplay hash={contractAddress} />
      </td>
      <td className="p-4 font-mono text-xs">
        <HashDisplay hash={registrar} />
      </td>
      <td className="p-4 text-xs">
        <StatusBadge status={isActive ? "success" : "error"} label={isActive ? "Active" : "Suspended"} />
      </td>
      <td className="p-4 text-right">
        {isActive ? <Button size="sm" onClick={() => onDeactivate(id, "Administrative Suspension")} disabled={isDeactivatePending} className="bg-ca-danger/15 text-ca-danger hover:bg-ca-danger/25 border border-ca-danger/30 font-mono text-[10px] py-1 h-7">
            <Pause className="h-3 w-3 mr-1" />{t("sUSPEND")}</Button> : <Button size="sm" onClick={() => onReactivate(id)} disabled={isReactivatePending} className="bg-ca-success/15 text-ca-success hover:bg-ca-success/25 border border-ca-success/30 font-mono text-[10px] py-1 h-7">
            <Play className="h-3 w-3 mr-1" />{t("rEACTIVATE")}</Button>}
      </td>
    </tr>;
});
function UniversityList() {
  const t = useTranslations("Common");
  const {
    data: count
  } = useUniversityCount();
  const total = count ? Number(count) : 0;
  const deactivateHook = useDeactivateUniversity();
  const reactivateHook = useReactivateUniversity();
  const handleDeactivate = React.useCallback((id: bigint, reason: string) => {
    deactivateHook.deactivate(id, reason);
  }, [deactivateHook.deactivate]);
  const handleReactivate = React.useCallback((id: bigint) => {
    reactivateHook.reactivate(id);
  }, [reactivateHook.reactivate]);

  const [displayCount, setDisplayCount] = useState(10);

  if (total === 0) {
    return <div className="text-center py-8 font-mono text-xs text-muted-foreground">{t("nOREGISTEREDINSTITUTIONSDETECTED")}</div>;
  }
  const displayTotal = Math.min(total, displayCount);

  return <div className="overflow-x-auto w-full space-y-4">
      <table className="w-full text-left border-collapse font-mono">
        <thead>
          <tr className="border-b border-border/60 text-[10px] uppercase text-muted-foreground tracking-wider">
            <th className="p-4 font-bold">{t("universityName")}</th>
            <th className="p-4 font-bold">{t("registryAddress")}</th>
            <th className="p-4 font-bold">{t("registrarWallet")}</th>
            <th className="p-4 font-bold">{t("status")}</th>
            <th className="p-4 font-bold text-right">{t("actions")}</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({
          length: displayTotal
        }, (_, i) => <UniversityRow key={i} id={BigInt(i)} onDeactivate={handleDeactivate} onReactivate={handleReactivate} isDeactivatePending={deactivateHook.isPending || deactivateHook.isConfirming} isReactivatePending={reactivateHook.isPending || reactivateHook.isConfirming} />)}
        </tbody>
      </table>
      {total > displayCount && (
        <div className="flex justify-center pt-2">
          <Button variant="outline" size="sm" onClick={() => setDisplayCount(prev => prev + 10)} className="font-mono text-[10px] tracking-wider uppercase">
            Load More
          </Button>
        </div>
      )}
    </div>;
}
function DeployUniversityForm() {
  const t = useTranslations("Common");
  const {
    address
  } = useAccount();
  const {
    wallets
  } = useWallets();
  const activeWallet = wallets.find(w => w.address.toLowerCase() === address?.toLowerCase());
  const isEmbeddedWallet = activeWallet?.walletClientType === "privy";
  const [name, setName] = useState("");
  const [registrar, setRegistrar] = useState("");
  const [email, setEmail] = useState("");
  const {
    deploy,
    hash,
    isPending,
    isConfirming,
    isSuccess,
    error
  } = useDeployUniversity();
  const [deployError, setDeployError] = useState("");
  const [isChecking, setIsChecking] = useState(false);
  const [isPendingTransition, startTransition] = React.useTransition();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setDeployError("");
    if (!name || !registrar || !email) return;

    try {
      setIsChecking(true);
      const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
      const res = await fetch(`${API_URL}/api/universities/check-registrar/${registrar}`);
      if (res.ok) {
        const data = await res.json();
        if (data.isLinked) {
          setDeployError(`This wallet address is already linked to another institution (${data.name}). A 1-to-1 wallet-to-school mapping is required.`);
          setIsChecking(false);
          return;
        }
      }
    } catch (err) {
      console.error("Failed to check existing registries", err);
    } finally {
      setIsChecking(false);
    }

    startTransition(() => {
      deploy(name, registrar as Address);
    });
  }
  React.useEffect(() => {
    if (hash && email) {
      const registerEmail = async () => {
        try {
          const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
          await fetch(`${API_URL}/api/universities/register-email`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              txHash: hash,
              email
            })
          });
          console.log("Registered registrar email mapping for tx:", hash);
        } catch (err) {
          console.error("Failed to register registrar email mapping:", err);
        }
      };
      registerEmail();
    }
  }, [hash, email]);
  return <GlowCard className="p-6 md:p-8 space-y-6 relative overflow-hidden" glow>
      <div className="space-y-1">
        <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">{t("deployOnChainUniversity")}</h3>
        <p className="text-xs text-muted-foreground">{t("spawnanewinstance")}</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-mono tracking-wider text-muted-foreground uppercase">{t("institutionName")}</label>
          <input type="text" placeholder={t("egMassachusettsInstituteof")} value={name} onChange={e => setName(e.target.value)} className="w-full rounded-lg border border-border/60 bg-card py-2.5 px-4 text-sm focus:border-ca-accent focus:outline-none" required />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-mono tracking-wider text-muted-foreground uppercase">{t("designatedRegistrarEmail")}</label>
          <input type="email" placeholder={t("egregistraruniversityedu")} value={email} onChange={e => setEmail(e.target.value)} className="w-full rounded-lg border border-border/60 bg-card py-2.5 px-4 text-sm focus:border-ca-accent focus:outline-none" required />
        </div>

        <AddressInput label="Designated Registrar Wallet" placeholder={t("0x")} value={registrar} onChange={setRegistrar} />

        {deployError && <div className="rounded border border-ca-danger/30 bg-ca-danger/10 p-3 font-mono text-xs text-ca-danger flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <p className="leading-relaxed">{deployError}</p>
          </div>}

        {isEmbeddedWallet && <div className="rounded border border-ca-warning/30 bg-ca-warning-dim p-4 font-mono text-xs text-ca-warning flex items-start gap-2">
            <AlertTriangle className="h-4.5 w-4.5 mt-0.5 text-ca-warning shrink-0" />
            <p className="leading-relaxed">
              <strong>{t("warning")}</strong>{t("youarecurrentlyconnected")}</p>
          </div>}

        <Button type="submit" disabled={isChecking || isPending || isConfirming || isEmbeddedWallet} className="w-full bg-ca-accent text-white hover:bg-ca-accent-hover font-mono tracking-wider text-xs py-4 flex items-center justify-center gap-1.5">
          <Plus className="h-5 w-5" />{isChecking ? "CHECKING REGISTRY..." : t("dEPLOYREGISTRYCONTRACT")}</Button>

        <TxPanel status={isPending ? "signing" : isConfirming ? "pending" : isSuccess ? "success" : error ? "error" : "idle"} hash={hash} error={error ? error.message : undefined} title="Deploy University Contract Transaction" />
      </form>
    </GlowCard>;
}
interface GovernanceRequest {
  id: number;
  type: string;
  universityId: number;
  contractAddr: string;
  currentValue: string;
  newValue: string;
  status: string;
  createdAt: string;
}
function PendingGovernanceApprovals() {
  const t = useTranslations("Common");
  const [requests, setRequests] = useState<GovernanceRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [processingId, setProcessingId] = useState<number | null>(null);
  const {
    writeContractAsync
  } = useWriteContract();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
  const loadRequests = async () => {
    try {
      const res = await fetch(`${API_URL}/api/governance/requests`);
      if (res.ok) {
        const data = await res.json();
        setRequests(data.filter((r: GovernanceRequest) => r.status === "pending"));
      } else {
        setError("Failed to fetch pending requests.");
      }
    } catch (e) {
      setError("Failed to connect to backend server.");
    } finally {
      setLoading(false);
    }
  };
  const fetchRequests = () => {
    setLoading(true);
    return loadRequests();
  };
  React.useEffect(() => {
    const loadInitialRequests = async () => {
      await loadRequests();
    };
    loadInitialRequests();
  }, []);
  const handleApprove = async (req: GovernanceRequest) => {
    try {
      setProcessingId(req.id);

      // v2: registrar changes are made by the INSTITUTION's admin (DEFAULT_ADMIN_ROLE on its registry), not by the
      // platform owner. This call succeeds only if the connected wallet is that institution admin; otherwise it reverts.
      if (req.type === "wallet") {
        console.log("Granting REGISTRAR_ROLE on registry:", req.contractAddr);
        const hash = await writeContractAsync({
          address: req.contractAddr as Address,
          abi: transcriptRegistryAbi,
          functionName: "grantRole",
          args: [REGISTRAR_ROLE, req.newValue as Address],
          chainId: CHAIN.id
        });
        console.log("On-chain update registrar txn submitted:", hash);
      }

      // Now approve in our DB backend
      const res = await fetch(`${API_URL}/api/governance/requests/${req.id}/approve`, {
        method: "POST"
      });
      if (res.ok) {
        await fetchRequests();
      } else {
        alert("Failed to approve request in database.");
      }
    } catch (err: unknown) {
      console.error(err);
      alert((err instanceof Error ? err.message : "") || "Action failed.");
    } finally {
      setProcessingId(null);
    }
  };
  const handleReject = async (req: GovernanceRequest) => {
    try {
      setProcessingId(req.id);
      const res = await fetch(`${API_URL}/api/governance/requests/${req.id}/reject`, {
        method: "POST"
      });
      if (res.ok) {
        await fetchRequests();
      } else {
        alert("Failed to reject request.");
      }
    } catch (err: unknown) {
      console.error(err);
      alert((err instanceof Error ? err.message : "") || "Action failed.");
    } finally {
      setProcessingId(null);
    }
  };
  return <div className="space-y-4">
      <div className="flex items-center justify-between">
        <SectionLabel index={3} label="PENDING SECURITY & GOVERNANCE APPROVALS" />
        <Button size="sm" variant="outline" onClick={fetchRequests} className="font-mono text-[10px] tracking-wider uppercase border-border/60">
          <RefreshCw className="h-3 w-3 mr-1" />{t("rEFRESH")}</Button>
      </div>

      <GlowCard className="p-6 relative overflow-hidden" glow>
        {loading ? <div className="text-center py-8 font-mono text-xs text-muted-foreground animate-pulse">{t("lOADINGGOVERNANCEREQUESTS")}</div> : error ? <div className="text-center py-8 font-mono text-xs text-ca-danger">
            {error}
          </div> : requests.length === 0 ? <div className="text-center py-8 font-mono text-xs text-muted-foreground uppercase tracking-wide">{t("nopendingsecurityapprovals")}</div> : <div className="space-y-4">
            {requests.map(req => <div key={req.id} className="flex flex-col md:flex-row md:items-center justify-between border-b border-border/20 pb-4 last:border-0 last:pb-0 gap-4">
                <div className="space-y-1.5 font-mono text-xs">
                  <div className="flex items-center gap-2">
                    <span className={cn("px-2 py-0.5 rounded text-[10px] uppercase font-bold border", req.type === "wallet" ? "bg-ca-accent/10 text-ca-accent border-ca-accent/20" : "bg-ca-warning/10 text-ca-warning border-ca-warning/20")}>
                      {req.type === "wallet" ? "WALLET CHANGE" : "EMAIL CHANGE"}
                    </span>
                    <span className="text-[10px] text-muted-foreground">{t("universityID")}{req.universityId}
                    </span>
                  </div>
                  <p className="text-[10px] text-muted-foreground">{t("registry")}<span className="text-foreground">{req.contractAddr}</span>
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 mt-1 text-[11px]">
                    <div>
                      <span className="text-muted-foreground">{t("current")}</span>
                      <span className="text-ca-danger font-semibold">{req.currentValue}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t("newRequested")}</span>
                      <span className="text-ca-success font-semibold">{req.newValue}</span>
                    </div>
                  </div>
                  <p className="text-[9px] text-muted-foreground/60">{t("requested")}{new Date(req.createdAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button size="sm" disabled={processingId !== null} onClick={() => handleReject(req)} className="bg-ca-danger/15 text-ca-danger hover:bg-ca-danger/25 border border-ca-danger/30 font-mono text-[10px] py-1 h-8 px-3">{t("rEJECT")}</Button>
                  <Button size="sm" disabled={processingId !== null} onClick={() => handleApprove(req)} className="bg-ca-success/15 text-ca-success hover:bg-ca-success/25 border border-ca-success/30 font-mono text-[10px] py-1 h-8 px-3 flex items-center gap-1.5">
                    {processingId === req.id ? <span className="animate-spin h-3.5 w-3.5 border-2 border-ca-success border-t-transparent rounded-full" /> : null}
                    {req.type === "wallet" ? "SIGN & APPROVE" : "APPROVE"}
                  </Button>
                </div>
              </div>)}
          </div>}
      </GlowCard>
    </div>;
}
export default function AdminPage() {
  const t = useTranslations("Common");
  const {
    address
  } = useAccount();
  const {
    role
  } = useRoleStore();
  const {
    data: stats
  } = usePlatformStats();
  const {
    data: adminAddress
  } = usePlatformAdmin();
  const hasAccess = role === "admin";
  if (!hasAccess) {
    return <div className="flex min-h-[60vh] items-center justify-center animate-fade-in">
        <GlowCard className="p-8 max-w-md text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-ca-danger/15 flex items-center justify-center text-ca-danger">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-mono font-bold uppercase tracking-wider text-foreground">{t("uNAUTHORIZEDACCESS")}</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">{t("administrativeconsolerestrictedConnect")}</p>
        </GlowCard>
      </div>;
  }
  const totalUniversities = stats ? Number(stats[0]) : 0;
  const activeCount = stats ? Number(stats[1]) : 0;
  return <div className="mx-auto max-w-5xl space-y-10 animate-fade-in pb-16">
      {/* Wallet Address Warning Banner */}
      {address && adminAddress && address.toLowerCase() !== (adminAddress as string).toLowerCase() && <div className="rounded-xl border border-ca-danger/30 bg-ca-danger/10 p-5 font-mono text-xs text-foreground flex flex-col md:flex-row items-start md:items-center justify-between gap-4 backdrop-blur-sm shadow-lg">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-ca-danger shrink-0 mt-0.5 animate-pulse" />
            <div>
              <p className="font-bold text-ca-danger uppercase tracking-wider text-[11px] mb-1">{t("platformAdminWalletMismatch")}</p>
              <p className="text-[10px] text-muted-foreground leading-relaxed">{t("youareloggedin")}<span className="text-ca-danger font-semibold">{address}</span>{t("insteadofthePlatform")}<span className="text-ca-success font-semibold">{adminAddress as string}</span>{t("switchaccountsinsideMetaMask")}</p>
            </div>
          </div>
          <div className="text-[10px] bg-ca-danger/15 border border-ca-danger/30 px-3 py-1.5 rounded-lg text-ca-danger shrink-0 uppercase tracking-wider font-bold">{t("switchAccountinMetaMask")}</div>
        </div>}

      {/* Header */}
      <div className="space-y-1">
        <SectionLabel index={1} label="ADMINISTRATIVE ACTION" />
        <h1 className="text-3xl font-mono font-bold tracking-tight uppercase text-foreground">{t("platformGovernance")}</h1>
        <p className="text-xs text-muted-foreground">{t("managesysteminstancesregister")}</p>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <StatCard label="Total Universities" value={String(totalUniversities)} icon={<Building2 className="h-5 w-5" />} accent="default" />
        <StatCard label="Active Networks" value={String(activeCount)} icon={<Shield className="h-5 w-5" />} accent="success" />
      </div>

      <DeployUniversityForm />

      {/* Registry Table */}
      <div className="space-y-4">
        <SectionLabel index={2} label="CONTRACT REGISTRIES" />
        <GlowCard className="p-4 overflow-hidden">
          <UniversityList />
        </GlowCard>
      </div>

      {/* Governance Approvals */}
      <PendingGovernanceApprovals />

      {/* Token Management */}
      <div className="space-y-4">
        <SectionLabel index={4} label="API INTEGRATIONS" />
        <VerifierTokenManager role="admin" />
      </div>

      {/* Activity Logs */}
      <ActivityLogs />
    </div>;
}