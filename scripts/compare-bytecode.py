#!/usr/bin/env python3
"""Compare two EVM bytecodes, allowing differences only inside Solidity metadata digests.

Usage: python scripts/compare-bytecode.py <a.hex> <b.hex>

Each input file holds hex bytecode (an optional 0x prefix and surrounding whitespace are ignored). Solidity appends
a CBOR metadata block to every contract, `{"ipfs": <34-byte multihash>, "solc": ...}`. The multihash is sha2-256,
so the block starts with the 10-byte prefix a2 64 69 70 66 73 58 22 12 20 and is followed by a 32-byte digest of
the compiler's metadata JSON. That digest changes with the build environment but not with the executed code.
Factory creation code embeds the child contracts' bytecode, so it can hold several such blocks.

Exit 0: same length, and every differing byte lies inside a metadata digest of either input.
Exit 1: lengths differ, or some byte outside the metadata digests differs.
Exit 2: usage or input error.
"""
import sys

METADATA_PREFIX = bytes.fromhex("a264697066735822" "1220")
DIGEST_LEN = 32


def parse_hex(text: str) -> bytes:
    s = text.strip()
    if s[:2].lower() == "0x":
        s = s[2:]
    return bytes.fromhex(s)


def digest_spans(code: bytes) -> list[tuple[int, int]]:
    """Half-open [start, end) ranges of every metadata digest in `code`."""
    spans, i = [], 0
    while (j := code.find(METADATA_PREFIX, i)) >= 0:
        start = j + len(METADATA_PREFIX)
        if start + DIGEST_LEN <= len(code):
            spans.append((start, start + DIGEST_LEN))
        i = j + 1
    return spans


def compare(a: bytes, b: bytes) -> dict:
    spans = sorted(set(digest_spans(a)) | set(digest_spans(b)))
    in_digest = bytearray(max(len(a), len(b)))
    for s, e in spans:
        in_digest[s:e] = b"\x01" * (e - s)
    n = min(len(a), len(b))
    differing = [k for k in range(n) if a[k] != b[k]]
    outside = [k for k in differing if not in_digest[k]]
    return {
        "len_a": len(a),
        "len_b": len(b),
        "differing": len(differing),
        "outside": len(outside),
        "blocks": len(digest_spans(b)),
        "ok": len(a) == len(b) and not outside,
    }


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__.strip().splitlines()[2], file=sys.stderr)
        return 2
    try:
        a = parse_hex(open(argv[1], encoding="ascii").read())
        b = parse_hex(open(argv[2], encoding="ascii").read())
    except (OSError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    r = compare(a, b)
    print(f"len {r['len_a']}/{r['len_b']} differing {r['differing']} outside-metadata {r['outside']} "
          f"metadata-blocks {r['blocks']}")
    return 0 if r["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
