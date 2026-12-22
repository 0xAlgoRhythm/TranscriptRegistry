"""Regenerates frontend/lib/contracts/abis.ts and abis/*.json from the Foundry build output."""
import json, pathlib
root = pathlib.Path(__file__).resolve().parents[1]
abis = {}
for name in ["TranscriptRegistryUpgradeable", "UniversityFactoryBeacon"]:
    abi = json.loads((root / f"out/{name}.sol/{name}.json").read_text())["abi"]
    (root / f"abis/{name}.json").write_text(json.dumps(abi, indent=2))
    abis[name] = abi
(root / "frontend/lib/contracts/abis.ts").write_text(
    "// GENERATED from abis/*.json (forge build output of src/). Do not edit by hand.\n"
    "// Regenerate: forge build && python3 scripts/gen-frontend-abis.py\n"
    f"export const transcriptRegistryAbi = {json.dumps(abis['TranscriptRegistryUpgradeable'], indent=2)} as const\n\n"
    f"export const universityFactoryAbi = {json.dumps(abis['UniversityFactoryBeacon'], indent=2)} as const\n")
print("ok")
