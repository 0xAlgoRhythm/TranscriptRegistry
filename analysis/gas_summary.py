"""Summarise transaction gas from forge broadcast receipts (v1 and v2 benchmark runs).
Usage: python3 analysis/gas_summary.py <v2 run-latest.json> <v1 run-latest.json> <v1_lifecycle.txt> <out.csv>
Gas values are receipt gasUsed (full transaction gas, including the 21,000 base cost and calldata)."""
import json, sys, statistics as st, csv
SELECTORS = {'0xc3ae430b': 'registerTranscript', '0xbd590a6d': 'registerTranscripts', '0x9cde081b': 'anchorBatch', '0xaf07fdd0': 'revokeTranscript', '0x20942ef9': 'supersedeTranscript', '0x255d8954': 'revokeBatchLeaf', '0x8d57460b': 'registerTranscript', '0x73818c76': 'deployUniversityProxy', '0x0545b16c': 'deployUniversityProxy', '0x83f94db7': 'upgradeImplementation'}

def load(path):
    d = json.load(open(path))
    by = {t["hash"]: t for t in d["transactions"]}
    rows = []
    for r in d["receipts"]:
        t = by[r["transactionHash"]]
        data = t["transaction"].get("input") or t["transaction"].get("data") or "0x"
        if t.get("transactionType") == "CREATE":
            name = "deploy " + (t.get("contractName") or "?")
        else:
            name = SELECTORS.get(data[:10], data[:10])
        rows.append((name, int(r["gasUsed"], 16), (len(data) - 2) // 2, int(r["status"], 16)))
    return rows

v2 = load(sys.argv[1]); v1 = load(sys.argv[2])
out = []
def add(label, ver, vals, per=None, calldata=None, note=""):
    out.append(dict(operation=label, version=ver, n=len(vals), median=int(st.median(vals)), min=min(vals), max=max(vals),
                    per_record=per if per is not None else "", calldata_bytes=calldata or "", note=note))

def pick(rows, name): return [r for r in rows if r[0] == name]

# v1
r = pick(v1, "deploy TranscriptRegistryUpgradeable"); add("Implementation deployment", "v1", [x[1] for x in r], calldata=r[0][2])
r = pick(v1, "deploy UniversityFactoryBeacon"); add("Factory deployment (incl. implementation + beacon)", "v1", [x[1] for x in r])
r = pick(v1, "deployUniversityProxy"); add("Institution registry (BeaconProxy) deployment", "v1", [x[1] for x in r], calldata=r[0][2])
r = pick(v1, "registerTranscript")
add("Register one transcript (one tx)", "v1", [x[1] for x in r][1:], calldata=r[1][2], note="first registration excluded (cold counters)")
for line in open(sys.argv[3]):
    f, ok, g = line.split()
    add({"grantAccess": "Grant verifier access (on-chain)", "verifyTranscript": "Verify a transcript",
         "updateTranscriptStatus": "Revoke / change status", "upgradeImplementation": "Upgrade all registries"}[f.split("(")[0]], "v1", [int(g)],
        note="state-changing transaction in v1" if f.startswith("verify") else "")

# v2
r = pick(v2, "deploy TranscriptRegistryUpgradeable"); add("Implementation deployment", "v2", [r[0][1]], calldata=r[0][2])
r = pick(v2, "deploy UniversityFactoryBeacon"); add("Factory deployment (incl. beacon)", "v2", [x[1] for x in r])
r = pick(v2, "deployUniversityProxy"); add("Institution registry (BeaconProxy) deployment", "v2", [x[1] for x in r], calldata=r[0][2])
r = pick(v2, "registerTranscript"); add("Register one transcript (one tx)", "v2", [x[1] for x in r][1:], calldata=r[1][2], note="first registration excluded (cold counters)")
for x, n in zip(pick(v2, "registerTranscripts"), (10, 50, 100)):
    add(f"Register {n} transcripts (one tx, per-record storage)", "v2", [x[1]], per=round(x[1] / n), calldata=x[2])
r = pick(v2, "anchorBatch")[:5]; add("Anchor one Merkle root (any batch size)", "v2", [x[1] for x in r], calldata=r[0][2],
                                       note="per-record cost = this / batch size")
for nm, lab in [("revokeTranscript", "Revoke / change status"), ("supersedeTranscript", "Supersede with corrected transcript"),
                ("revokeBatchLeaf", "Revoke one transcript inside a Merkle batch"), ("upgradeImplementation", "Upgrade all registries")]:
    r = pick(v2, nm); add(lab, "v2", [x[1] for x in r])
add("Verify a transcript", "v2", [0], note="free read (eth_call); no transaction")
assert all(x[3] == 1 for x in v1 + v2), "a benchmark transaction failed"
w = csv.DictWriter(open(sys.argv[4], "w", newline=""), fieldnames=list(out[0].keys())); w.writeheader(); w.writerows(out)
for o in out: print(o)
