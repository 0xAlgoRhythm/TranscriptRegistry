// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import { Script } from "forge-std/Script.sol";
import {
    TranscriptRegistryUpgradeable as Registry
} from "../src/TranscriptRegistryUpgradeable.sol";
import { UniversityFactoryBeacon } from "../src/UniversityFactoryBeacon.sol";

/**
 * Reproducible gas benchmark. Every call below is a real transaction; gas is read from the receipts that
 * `forge script --broadcast` writes to broadcast/Benchmark.s.sol/<chainid>/run-latest.json.
 *
 *   anvil &   # local EVM, chain id 31337
 *   forge script script/Benchmark.s.sol:Benchmark --rpc-url http://127.0.0.1:8545 --broadcast \
 *     --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
 *   python3 analysis/gas_summary.py broadcast/Benchmark.s.sol/31337/run-latest.json
 *
 * CID strings are 59 characters (CIDv1, base32, sha2-256), the length Pinata returns for cidVersion 1.
 */
contract Benchmark is Script {
    string constant CID = "bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy";

    function _hp(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    function run() external {
        address me = msg.sender;
        vm.startBroadcast();
        Registry impl = new Registry(); // 1 implementation deployment
        UniversityFactoryBeacon f = new UniversityFactoryBeacon(me, address(impl)); // 2 factory (+beacon)
        (, address p) = f.deployUniversityProxy("Institution A (benchmark)", me, me); // 3
        f.deployUniversityProxy("Institution B (benchmark)", me, me); // 4
        f.deployUniversityProxy("Institution C (benchmark)", me, me); // 5
        Registry reg = Registry(p);

        // 20 single registrations
        for (uint256 i; i < 20; ++i) {
            reg.registerTranscript(
                keccak256(abi.encode("holder", i)), sha256(abi.encode("single", i)), CID
            );
        }
        // per-record batches of 10, 50, 100
        uint256[3] memory sizes = [uint256(10), 50, 100];
        for (uint256 k; k < 3; ++k) {
            uint256 n = sizes[k];
            bytes32[] memory c = new bytes32[](n);
            bytes32[] memory fh = new bytes32[](n);
            string[] memory m = new string[](n);
            for (uint256 i; i < n; ++i) {
                c[i] = keccak256(abi.encode("bh", k, i));
                fh[i] = sha256(abi.encode("batch", k, i));
                m[i] = CID;
            }
            reg.registerTranscripts(c, fh, m);
        }
        // 5 Merkle anchors (cost is independent of batch size)
        for (uint256 i; i < 5; ++i) {
            reg.anchorBatch(keccak256(abi.encode("root", i)), uint32(10 ** (i % 4 + 1)), CID);
        }
        // lifecycle
        bytes32 id0 = reg.computeRecordId(sha256(abi.encode("single", uint256(0))));
        reg.revokeTranscript(id0, "issued in error");
        bytes32 id1 = reg.computeRecordId(sha256(abi.encode("single", uint256(1))));
        reg.supersedeTranscript(
            id1, keccak256("holder-1"), sha256("corrected"), CID, "grade corrected"
        );
        // revoke one leaf of a real 2-leaf tree
        bytes32 l0 = reg.leafHash(keccak256("h0"), sha256("leaf0"), keccak256(bytes(CID)));
        bytes32 l1 = reg.leafHash(keccak256("h1"), sha256("leaf1"), keccak256(bytes(CID)));
        bytes32 root = _hp(l0, l1);
        reg.anchorBatch(root, 2, CID);
        bytes32[] memory proof = new bytes32[](1);
        proof[0] = l1;
        reg.revokeBatchLeaf(root, l0, proof, "withdrawn");
        f.upgradeImplementation(address(new Registry()));
        vm.stopBroadcast();
    }
}
