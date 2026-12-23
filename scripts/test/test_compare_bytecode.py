"""Tests for scripts/compare-bytecode.py.

Fixtures are the creation bytecode of the v2 contracts built from the v2.0.0 sources by Foundry 1.7.1 (the CI pin)
and Foundry 1.10.1 (used for live deployments). Run: python -m pytest scripts/test -q
"""
import importlib.util
import subprocess
import sys
import tempfile
from pathlib import Path

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

HERE = Path(__file__).resolve().parent
SCRIPT = HERE.parent / "compare-bytecode.py"
FIXTURES = HERE / "fixtures"

_spec = importlib.util.spec_from_file_location("compare_bytecode", SCRIPT)
cb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cb)


def load(name: str) -> bytes:
    return cb.parse_hex((FIXTURES / name).read_text(encoding="ascii"))


REGISTRY = load("TranscriptRegistryUpgradeable.forge-1.7.1.hex")
FACTORY = load("UniversityFactoryBeacon.forge-1.7.1.hex")
CODES = {"registry": REGISTRY, "factory": FACTORY}

PBT = settings(max_examples=150, deadline=None, suppress_health_check=[HealthCheck.too_slow])


def digest_positions(code: bytes) -> list[int]:
    return [k for s, e in cb.digest_spans(code) for k in range(s, e)]


def outside_positions(code: bytes) -> list[int]:
    inside = set(digest_positions(code))
    return [k for k in range(len(code)) if k not in inside]


def mutate(code: bytes, positions, data) -> bytes:
    out = bytearray(code)
    for p in positions:
        out[p] = data.draw(st.integers(0, 255).filter(lambda v, old=code[p]: v != old))
    return bytes(out)


def test_fixtures_have_expected_metadata_blocks():
    assert len(cb.digest_spans(REGISTRY)) == 1
    assert len(cb.digest_spans(FACTORY)) == 3


def run_cli_bytes(a: bytes, b: bytes) -> subprocess.CompletedProcess:
    with tempfile.TemporaryDirectory() as d:
        pa, pb = Path(d) / "a.hex", Path(d) / "b.hex"
        pa.write_text("0x" + a.hex(), encoding="ascii")
        pb.write_text("0x" + b.hex(), encoding="ascii")
        return subprocess.run([sys.executable, str(SCRIPT), str(pa), str(pb)], capture_output=True, text=True)


# **Property 1: metadata-only changes are accepted**
# **Validates: Requirements 3.2**
@PBT
@given(which=st.sampled_from(sorted(CODES)), data=st.data())
def test_property1_metadata_only_changes_accepted(which, data):
    code = CODES[which]
    positions = data.draw(st.sets(st.sampled_from(digest_positions(code)), min_size=1))
    other = mutate(code, sorted(positions), data)
    r = cb.compare(code, other)
    assert r["ok"]
    assert r["differing"] == len(positions)
    assert r["outside"] == 0
    # The command-line tool agrees: exit 0 with the same counts in its report.
    p = run_cli_bytes(code, other)
    assert p.returncode == 0, p.stdout
    assert f"differing {len(positions)} outside-metadata 0" in p.stdout


# **Property 2: any change outside the digests, or any length change, is rejected**
# **Validates: Requirements 3.2**
@PBT
@given(which=st.sampled_from(sorted(CODES)), data=st.data())
def test_property2_outside_change_rejected(which, data):
    code = CODES[which]
    p = data.draw(st.sampled_from(outside_positions(code)))
    extra = data.draw(st.sets(st.sampled_from(digest_positions(code)), max_size=8))
    other = mutate(code, sorted(extra | {p}), data)
    r = cb.compare(code, other)
    assert not r["ok"]
    assert r["outside"] >= 1
    # The command-line tool rejects it with exit 1 (not a usage error).
    assert run_cli_bytes(code, other).returncode == 1


# **Property 2: any change outside the digests, or any length change, is rejected**
# **Validates: Requirements 3.2**
@PBT
@given(which=st.sampled_from(sorted(CODES)), data=st.data())
def test_property2_length_change_rejected(which, data):
    code = CODES[which]
    pos = data.draw(st.integers(0, len(code)))
    if data.draw(st.booleans()):
        chunk = data.draw(st.binary(min_size=1, max_size=40))
        other = code[:pos] + chunk + code[pos:]
    else:
        pos = min(pos, len(code) - 1)
        n = data.draw(st.integers(1, min(40, len(code) - pos)))
        other = code[:pos] + code[pos + n:]
    assert not cb.compare(code, other)["ok"]
    assert run_cli_bytes(code, other).returncode == 1


# **Property 3: comparison is symmetric and reflexive**
# **Validates: Requirements 3.2**
@PBT
@given(which=st.sampled_from(sorted(CODES)), data=st.data())
def test_property3_symmetric_and_reflexive(which, data):
    code = CODES[which]
    # Mutation b of a: byte changes anywhere (digest or not), optionally with an appended or truncated tail.
    positions = data.draw(st.sets(st.integers(0, len(code) - 1), max_size=12))
    if data.draw(st.booleans()):  # bias towards metadata-only mutations so both exit codes are exercised
        positions = data.draw(st.sets(st.sampled_from(digest_positions(code)), max_size=12))
    other = mutate(code, sorted(positions), data)
    tail = data.draw(st.sampled_from(["none", "append", "truncate"]))
    if tail == "append":
        other += data.draw(st.binary(min_size=1, max_size=8))
    elif tail == "truncate":
        other = other[: len(other) - data.draw(st.integers(1, 8))]

    # Symmetric: both argument orders give the same exit code and the same difference counts.
    ab, ba = run_cli_bytes(code, other), run_cli_bytes(other, code)
    assert ab.returncode == ba.returncode, (ab.stdout, ba.stdout)
    assert ab.returncode in (0, 1)
    assert cb.compare(code, other)["differing"] == cb.compare(other, code)["differing"]
    assert cb.compare(code, other)["outside"] == cb.compare(other, code)["outside"]

    # Reflexive: a compared with itself exits 0 with 0 differing bytes (both for a and for b).
    for c in (code, other):
        p = run_cli_bytes(c, c)
        assert p.returncode == 0, p.stdout
        assert f"differing 0 outside-metadata 0" in p.stdout


# Example tests on the real Foundry builds (task 3.5).  Requirements 3.2
def run_cli(a: Path, b: Path) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(SCRIPT), str(a), str(b)], capture_output=True, text=True)


def test_registry_builds_identical():
    r = run_cli(FIXTURES / "TranscriptRegistryUpgradeable.forge-1.7.1.hex",
                FIXTURES / "TranscriptRegistryUpgradeable.forge-1.10.1.hex")
    assert r.returncode == 0, r.stdout
    assert "differing 0 outside-metadata 0" in r.stdout


def test_factory_builds_differ_only_in_metadata():
    r = run_cli(FIXTURES / "UniversityFactoryBeacon.forge-1.7.1.hex",
                FIXTURES / "UniversityFactoryBeacon.forge-1.10.1.hex")
    assert r.returncode == 0, r.stdout
    assert "differing 96 outside-metadata 0 metadata-blocks 3" in r.stdout


@pytest.mark.parametrize("change", ["flip-opcode", "append-byte"])
def test_registry_tampered_rejected(tmp_path, change):
    code = bytearray(REGISTRY)
    if change == "flip-opcode":
        code[10] ^= 0xFF  # inside the constructor, far from the metadata block
    else:
        code.append(0x00)
    bad = tmp_path / "bad.hex"
    bad.write_text("0x" + code.hex(), encoding="ascii")
    r = run_cli(FIXTURES / "TranscriptRegistryUpgradeable.forge-1.7.1.hex", bad)
    assert r.returncode == 1, r.stdout


def test_bad_input_is_usage_error(tmp_path):
    bad = tmp_path / "bad.hex"
    bad.write_text("not hex", encoding="ascii")
    r = run_cli(bad, bad)
    assert r.returncode == 2
