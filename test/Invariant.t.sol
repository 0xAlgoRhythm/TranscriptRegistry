// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import { Test } from "forge-std/Test.sol";
import {
    TranscriptRegistryUpgradeable as Registry
} from "../src/TranscriptRegistryUpgradeable.sol";
import { UniversityFactoryBeacon } from "../src/UniversityFactoryBeacon.sol";

/// Random sequences of issue / revoke / supersede by the registrar, plus attempts by an outsider.
contract Handler is Test {
    Registry public reg;
    address public registrar;
    bytes32[] public ids;
    bytes32[] public fileHashes;
    uint256 public issued;
    uint256 public terminal; // revoked + superseded
    bool public outsiderSucceeded;

    constructor(Registry r, address reg_) {
        reg = r;
        registrar = reg_;
    }

    function issue(uint256 seed) external {
        bytes32 fh = keccak256(abi.encode("fh", seed, issued));
        vm.prank(registrar);
        try reg.registerTranscript(keccak256(abi.encode(seed)), fh, "cid") returns (bytes32 id) {
            ids.push(id);
            fileHashes.push(fh);
            issued++;
        } catch { }
    }

    function revoke(uint256 i) external {
        if (ids.length == 0) return;
        bytes32 id = ids[i % ids.length];
        vm.prank(registrar);
        try reg.revokeTranscript(id, "r") {
            terminal++;
        } catch { }
    }

    function supersede(uint256 i, uint256 seed) external {
        if (ids.length == 0) return;
        bytes32 id = ids[i % ids.length];
        bytes32 fh = keccak256(abi.encode("sup", seed, issued));
        vm.prank(registrar);
        try reg.supersedeTranscript(id, keccak256(abi.encode(seed)), fh, "cid", "s") returns (
            bytes32 nid
        ) {
            ids.push(nid);
            fileHashes.push(fh);
            issued++;
            terminal++;
        } catch { }
    }

    function outsiderIssue(address who, uint256 seed) external {
        if (who == registrar) return;
        vm.prank(who);
        try reg.registerTranscript(
            keccak256(abi.encode(seed)), keccak256(abi.encode("o", seed)), "cid"
        ) {
            outsiderSucceeded = true;
        } catch { }
    }

    function count() external view returns (uint256) {
        return ids.length;
    }
}

contract RegistryInvariantTest is Test {
    Registry reg;
    Handler h;

    function setUp() public {
        Registry impl = new Registry();
        UniversityFactoryBeacon f = new UniversityFactoryBeacon(address(this), address(impl));
        address registrar = makeAddr("registrar");
        (, address p) = f.deployUniversityProxy("Inv", makeAddr("admin"), registrar);
        reg = Registry(p);
        h = new Handler(reg, registrar);
        targetContract(address(h));
    }

    function invariant_recordCountMatchesIssued() public view {
        assertEq(reg.recordCount(), h.issued());
    }

    function invariant_onlyRegistrarIssues() public view {
        assertFalse(h.outsiderSucceeded());
    }

    function invariant_everyRecordVerifiesByItsDocument() public view {
        uint256 n = h.count();
        uint256 active;
        for (uint256 i; i < n; ++i) {
            (bytes32 id, Registry.Record memory r) = reg.verifyDocument(h.fileHashes(i));
            assertEq(id, h.ids(i));
            assertTrue(r.status != Registry.Status.None);
            if (r.status == Registry.Status.Active) active++;
            if (r.status == Registry.Status.Superseded) assertTrue(r.supersededBy != bytes32(0));
        }
        assertEq(active + h.terminal(), n);
    }
}
