// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import { Test } from "forge-std/Test.sol";
import { IAccessControl } from "@openzeppelin/contracts/access/IAccessControl.sol";
import {
    PausableUpgradeable
} from "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import { Initializable } from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {
    TranscriptRegistryUpgradeable as Registry
} from "../src/TranscriptRegistryUpgradeable.sol";
import { UniversityFactoryBeacon } from "../src/UniversityFactoryBeacon.sol";

contract RegistryV3Mock is Registry {
    function version() external pure override returns (string memory) {
        return "3.0.0-test";
    }

    function hello() external pure returns (uint256) {
        return 42;
    }
}

abstract contract Base is Test {
    UniversityFactoryBeacon factory;
    Registry reg;
    address platform = makeAddr("platform");
    address uniAdmin = makeAddr("uniAdmin");
    address registrar = makeAddr("registrar");
    address student = makeAddr("student");
    address stranger = makeAddr("stranger");
    bytes32 salt = keccak256("per-record-salt");
    string cid = "bafkreiexampleencryptedmetadatacid000000000000000000000000";

    function setUp() public virtual {
        Registry impl = new Registry();
        factory = new UniversityFactoryBeacon(platform, address(impl));
        vm.prank(platform);
        (, address proxy) = factory.deployUniversityProxy("Institution A", uniAdmin, registrar);
        reg = Registry(proxy);
    }

    function commit(address holder, bytes32 s) internal pure returns (bytes32) {
        return keccak256(abi.encode(holder, s));
    }

    function issue(bytes32 fileHash) internal returns (bytes32 id) {
        vm.prank(registrar);
        id = reg.registerTranscript(commit(student, salt), fileHash, cid);
    }
}

contract RegistryInitTest is Base {
    function test_initialState() public view {
        assertEq(reg.universityName(), "Institution A");
        assertTrue(reg.hasRole(reg.DEFAULT_ADMIN_ROLE(), uniAdmin));
        assertTrue(reg.hasRole(reg.REGISTRAR_ROLE(), registrar));
        assertFalse(
            reg.hasRole(reg.DEFAULT_ADMIN_ROLE(), platform),
            "platform must not administer institutions"
        );
        assertEq(reg.recordCount(), 0);
        assertEq(reg.version(), "2.0.0");
    }

    function test_cannotReinitialize() public {
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        reg.initialize("X", stranger, stranger);
    }

    function test_implementationLocked() public {
        Registry impl = Registry(factory.implementation());
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        impl.initialize("X", stranger, stranger);
    }
}

contract RegistryIssueTest is Base {
    function test_register_storesRecordAndEmits() public {
        bytes32 fh = sha256("transcript-1.pdf");
        bytes32 expected = keccak256(abi.encode(address(reg), fh));
        vm.expectEmit(true, true, true, true, address(reg));
        emit Registry.TranscriptRegistered(expected, fh, commit(student, salt), cid, registrar);
        bytes32 id = issue(fh);
        assertEq(id, expected);
        Registry.Record memory r = reg.getRecord(id);
        assertEq(uint8(r.status), uint8(Registry.Status.Active));
        assertEq(r.cidHash, keccak256(bytes(cid)));
        assertEq(r.holderCommitment, commit(student, salt));
        assertEq(r.issuedAt, block.timestamp);
        assertEq(reg.recordCount(), 1);
    }

    function test_register_onlyRegistrar() public {
        bytes32 role = reg.REGISTRAR_ROLE();
        bytes32 fh = sha256("x");
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, role
            )
        );
        vm.prank(stranger);
        reg.registerTranscript(commit(student, salt), fh, cid);
    }

    function test_register_rejectsDuplicateDocument() public {
        bytes32 fh = sha256("dup");
        bytes32 id = issue(fh);
        vm.expectRevert(abi.encodeWithSelector(Registry.AlreadyRegistered.selector, id));
        issue(fh);
    }

    function test_register_rejectsZeroAndEmpty() public {
        bytes32 a = sha256("a");
        vm.startPrank(registrar);
        vm.expectRevert(Registry.ZeroValue.selector);
        reg.registerTranscript(bytes32(0), a, cid);
        vm.expectRevert(Registry.ZeroValue.selector);
        reg.registerTranscript(commit(student, salt), bytes32(0), cid);
        vm.expectRevert(Registry.EmptyCID.selector);
        reg.registerTranscript(commit(student, salt), a, "");
        vm.stopPrank();
    }

    function test_batchRegister() public {
        bytes32[] memory c = new bytes32[](3);
        bytes32[] memory f = new bytes32[](3);
        string[] memory m = new string[](3);
        for (uint256 i; i < 3; ++i) {
            c[i] = commit(student, bytes32(i + 1));
            f[i] = sha256(abi.encode(i));
            m[i] = cid;
        }
        vm.prank(registrar);
        bytes32[] memory ids = reg.registerTranscripts(c, f, m);
        assertEq(ids.length, 3);
        assertEq(reg.recordCount(), 3);
        (bytes32 id2, Registry.Record memory r2) = reg.verifyDocument(f[2]);
        assertEq(id2, ids[2]);
        assertEq(uint8(r2.status), uint8(Registry.Status.Active));
    }

    function test_batchRegister_lengthMismatch() public {
        vm.prank(registrar);
        vm.expectRevert(Registry.LengthMismatch.selector);
        reg.registerTranscripts(new bytes32[](2), new bytes32[](1), new string[](2));
    }

    function test_batchRegister_atomicOnDuplicate() public {
        bytes32[] memory c = new bytes32[](2);
        bytes32[] memory f = new bytes32[](2);
        string[] memory m = new string[](2);
        c[0] = c[1] = commit(student, salt);
        f[0] = f[1] = sha256("same");
        m[0] = m[1] = cid;
        vm.prank(registrar);
        vm.expectRevert();
        reg.registerTranscripts(c, f, m);
        assertEq(reg.recordCount(), 0, "nothing registered on failure");
    }

    function test_additionalRegistrarGrantedByInstitution() public {
        address r2 = makeAddr("r2");
        bytes32 role = reg.REGISTRAR_ROLE();
        vm.prank(uniAdmin);
        reg.grantRole(role, r2);
        bytes32 fh = sha256("by-r2");
        vm.prank(r2);
        reg.registerTranscript(commit(student, salt), fh, cid);
        assertEq(reg.recordCount(), 1);
    }

    function test_platformCannotGrantRegistrar() public {
        bytes32 role = reg.REGISTRAR_ROLE();
        vm.prank(platform);
        vm.expectRevert();
        reg.grantRole(role, platform);
    }
}

contract RegistryLifecycleTest is Base {
    function test_verifyDocument_unknownIsNone() public view {
        (, Registry.Record memory r) = reg.verifyDocument(sha256("never"));
        assertEq(uint8(r.status), uint8(Registry.Status.None));
    }

    function test_verifyDocument_anyoneCanCall() public {
        bytes32 fh = sha256("doc");
        issue(fh);
        vm.prank(stranger);
        (, Registry.Record memory r) = reg.verifyDocument(fh);
        assertEq(uint8(r.status), uint8(Registry.Status.Active));
    }

    function test_tamperedDocumentDoesNotVerify() public {
        issue(sha256("original"));
        (, Registry.Record memory r) = reg.verifyDocument(sha256("original-tampered"));
        assertEq(uint8(r.status), uint8(Registry.Status.None));
    }

    function test_revoke() public {
        bytes32 id = issue(sha256("r"));
        vm.warp(block.timestamp + 10);
        vm.prank(registrar);
        reg.revokeTranscript(id, "issued in error");
        Registry.Record memory r = reg.getRecord(id);
        assertEq(uint8(r.status), uint8(Registry.Status.Revoked));
        assertEq(r.revokedAt, block.timestamp);
    }

    function test_revoke_twiceFails() public {
        bytes32 id = issue(sha256("r"));
        vm.startPrank(registrar);
        reg.revokeTranscript(id, "x");
        vm.expectRevert(
            abi.encodeWithSelector(Registry.NotActive.selector, id, Registry.Status.Revoked)
        );
        reg.revokeTranscript(id, "x");
        vm.stopPrank();
    }

    function test_revoke_unknown() public {
        vm.prank(registrar);
        vm.expectRevert(
            abi.encodeWithSelector(Registry.UnknownRecord.selector, bytes32(uint256(1)))
        );
        reg.revokeTranscript(bytes32(uint256(1)), "x");
    }

    function test_revoke_onlyRegistrar() public {
        bytes32 id = issue(sha256("r"));
        vm.prank(stranger);
        vm.expectRevert();
        reg.revokeTranscript(id, "x");
    }

    function test_supersede_linksOldToNew() public {
        bytes32 oldId = issue(sha256("v1"));
        bytes32 v2 = sha256("v2");
        vm.prank(registrar);
        bytes32 newId =
            reg.supersedeTranscript(oldId, commit(student, salt), v2, cid, "grade corrected");
        Registry.Record memory o = reg.getRecord(oldId);
        assertEq(uint8(o.status), uint8(Registry.Status.Superseded));
        assertEq(o.supersededBy, newId);
        assertEq(uint8(reg.getRecord(newId).status), uint8(Registry.Status.Active));
        assertEq(reg.recordCount(), 2);
    }

    function test_isHolder() public {
        bytes32 id = issue(sha256("h"));
        assertTrue(reg.isHolder(id, student, salt));
        assertFalse(reg.isHolder(id, student, keccak256("wrong salt")));
        assertFalse(reg.isHolder(id, stranger, salt));
        assertFalse(reg.isHolder(bytes32(uint256(7)), student, salt));
    }

    function test_pauseBlocksIssuanceButNotVerification() public {
        bytes32 fh = sha256("p");
        issue(fh);
        vm.prank(uniAdmin);
        reg.pause();
        bytes32 q = sha256("q");
        vm.prank(registrar);
        vm.expectRevert(PausableUpgradeable.EnforcedPause.selector);
        reg.registerTranscript(commit(student, salt), q, cid);
        (, Registry.Record memory r) = reg.verifyDocument(fh);
        assertEq(uint8(r.status), uint8(Registry.Status.Active));
        vm.prank(uniAdmin);
        reg.unpause();
        issue(sha256("q"));
    }

    function test_pause_onlyAdmin() public {
        vm.prank(registrar);
        vm.expectRevert();
        reg.pause();
    }
}

contract RegistryMerkleTest is Base {
    bytes32[4] leaves;
    bytes32[4] files;
    bytes32 root;

    function _hp(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    function setUp() public override {
        super.setUp();
        for (uint256 i; i < 4; ++i) {
            files[i] = sha256(abi.encode("batch", i));
            leaves[i] = reg.leafHash(commit(student, bytes32(i)), files[i], keccak256(bytes(cid)));
        }
        root = _hp(_hp(leaves[0], leaves[1]), _hp(leaves[2], leaves[3]));
    }

    function _proof(uint256 i) internal view returns (bytes32[] memory p) {
        p = new bytes32[](2);
        p[0] = leaves[i ^ 1];
        p[1] = i < 2 ? _hp(leaves[2], leaves[3]) : _hp(leaves[0], leaves[1]);
    }

    function test_anchorAndVerifyEveryLeaf() public {
        vm.prank(registrar);
        reg.anchorBatch(root, 4, "bafy-manifest");
        assertEq(reg.batchCount(), 1);
        for (uint256 i; i < 4; ++i) {
            (bool ok, bool revoked, uint64 at) = reg.verifyBatchLeaf(
                root, commit(student, bytes32(i)), files[i], keccak256(bytes(cid)), _proof(i)
            );
            assertTrue(ok);
            assertFalse(revoked);
            assertEq(at, block.timestamp);
        }
    }

    function test_wrongProofOrDataFails() public {
        vm.prank(registrar);
        reg.anchorBatch(root, 4, "bafy-manifest");
        (bool ok,,) = reg.verifyBatchLeaf(
            root, commit(student, bytes32(0)), files[1], keccak256(bytes(cid)), _proof(0)
        );
        assertFalse(ok);
        (ok,,) = reg.verifyBatchLeaf(
            keccak256("other root"), commit(student, 0), files[0], keccak256(bytes(cid)), _proof(0)
        );
        assertFalse(ok);
    }

    function test_duplicateRootRejected() public {
        vm.startPrank(registrar);
        reg.anchorBatch(root, 4, "m");
        vm.expectRevert(abi.encodeWithSelector(Registry.BatchExists.selector, root));
        reg.anchorBatch(root, 4, "m");
        vm.stopPrank();
    }

    function test_revokeSingleLeaf() public {
        vm.startPrank(registrar);
        reg.anchorBatch(root, 4, "m");
        reg.revokeBatchLeaf(root, leaves[2], _proof(2), "withdrawn");
        vm.expectRevert(abi.encodeWithSelector(Registry.LeafAlreadyRevoked.selector, leaves[2]));
        reg.revokeBatchLeaf(root, leaves[2], _proof(2), "again");
        vm.stopPrank();
        (bool ok, bool revoked,) = reg.verifyBatchLeaf(
            root, commit(student, bytes32(uint256(2))), files[2], keccak256(bytes(cid)), _proof(2)
        );
        assertTrue(ok);
        assertTrue(revoked);
        (, revoked,) = reg.verifyBatchLeaf(
            root, commit(student, bytes32(uint256(3))), files[3], keccak256(bytes(cid)), _proof(3)
        );
        assertFalse(revoked);
    }

    function test_revokeLeaf_badProof() public {
        vm.startPrank(registrar);
        reg.anchorBatch(root, 4, "m");
        vm.expectRevert(Registry.InvalidProof.selector);
        reg.revokeBatchLeaf(root, leaves[2], _proof(0), "x");
        vm.stopPrank();
    }

    function test_anchor_validation() public {
        vm.startPrank(registrar);
        vm.expectRevert(Registry.ZeroValue.selector);
        reg.anchorBatch(bytes32(0), 4, "m");
        vm.expectRevert(Registry.ZeroValue.selector);
        reg.anchorBatch(root, 0, "m");
        vm.expectRevert(Registry.EmptyCID.selector);
        reg.anchorBatch(root, 4, "");
        vm.stopPrank();
    }
}

contract RegistryUpgradeTest is Base {
    function test_upgradePreservesStateForAllInstitutions() public {
        vm.prank(platform);
        (, address p2) = factory.deployUniversityProxy("Institution B", uniAdmin, registrar);
        Registry reg2 = Registry(p2);
        bytes32 id1 = issue(sha256("keep-1"));
        bytes32 k2 = sha256("keep-2");
        vm.prank(registrar);
        bytes32 id2 = reg2.registerTranscript(commit(student, salt), k2, cid);

        RegistryV3Mock v3 = new RegistryV3Mock();
        vm.prank(platform);
        factory.upgradeImplementation(address(v3));

        assertEq(reg.version(), "3.0.0-test");
        assertEq(reg2.version(), "3.0.0-test");
        assertEq(RegistryV3Mock(address(reg)).hello(), 42);
        assertEq(uint8(reg.getRecord(id1).status), uint8(Registry.Status.Active));
        assertEq(uint8(reg2.getRecord(id2).status), uint8(Registry.Status.Active));
        assertEq(reg.universityName(), "Institution A");
        assertTrue(reg.hasRole(reg.REGISTRAR_ROLE(), registrar));
    }
}

contract RegistryFuzzTest is Base {
    function testFuzz_registerThenVerify(bytes32 fileHash, address holder, bytes32 s) public {
        vm.assume(fileHash != bytes32(0));
        vm.prank(registrar);
        bytes32 id = reg.registerTranscript(keccak256(abi.encode(holder, s)), fileHash, cid);
        (bytes32 vid, Registry.Record memory r) = reg.verifyDocument(fileHash);
        assertEq(vid, id);
        assertEq(uint8(r.status), uint8(Registry.Status.Active));
        assertTrue(reg.isHolder(id, holder, s));
    }

    function testFuzz_otherDocumentsNeverVerify(bytes32 a, bytes32 b) public {
        vm.assume(a != bytes32(0) && a != b);
        issue(a);
        (, Registry.Record memory r) = reg.verifyDocument(b);
        assertEq(uint8(r.status), uint8(Registry.Status.None));
    }

    function testFuzz_strangersCannotIssue(address who) public {
        vm.assume(who != registrar);
        bytes32 f = sha256("f");
        vm.prank(who);
        vm.expectRevert();
        reg.registerTranscript(commit(student, salt), f, cid);
    }
}

contract RegistryEdgeTest is Base {
    function test_initialize_rejectsZeroInputs() public {
        Registry impl = Registry(factory.implementation());
        vm.startPrank(platform);
        vm.expectRevert();
        factory.deployUniversityProxy("Z", address(0), registrar);
        vm.stopPrank();
        // Direct initialisation through a fresh proxy path is covered by the factory; check the guard via a clone
        UniversityFactoryBeacon f2 = new UniversityFactoryBeacon(address(this), address(impl));
        vm.expectRevert();
        f2.deployUniversityProxy("Z", uniAdmin, address(0));
    }

    function test_revokeLeaf_unknownBatch() public {
        bytes32[] memory p = new bytes32[](0);
        vm.prank(registrar);
        vm.expectRevert(abi.encodeWithSelector(Registry.UnknownBatch.selector, bytes32(uint256(9))));
        reg.revokeBatchLeaf(bytes32(uint256(9)), bytes32(uint256(1)), p, "x");
    }

    function test_getBatch_andCounts() public {
        vm.prank(registrar);
        reg.anchorBatch(keccak256("root"), 10, "m");
        Registry.Batch memory b = reg.getBatch(keccak256("root"));
        assertEq(b.leafCount, 10);
        assertEq(b.anchoredAt, block.timestamp);
        assertEq(reg.batchCount(), 1);
        assertEq(reg.getBatch(keccak256("none")).anchoredAt, 0);
    }

    function test_supersede_requiresActive() public {
        bytes32 id = issue(sha256("s1"));
        bytes32 n1 = sha256("s2");
        bytes32 n2 = sha256("s3");
        vm.startPrank(registrar);
        reg.revokeTranscript(id, "x");
        vm.expectRevert(
            abi.encodeWithSelector(Registry.NotActive.selector, id, Registry.Status.Revoked)
        );
        reg.supersedeTranscript(id, commit(student, salt), n1, cid, "y");
        vm.expectRevert(
            abi.encodeWithSelector(Registry.UnknownRecord.selector, bytes32(uint256(3)))
        );
        reg.supersedeTranscript(bytes32(uint256(3)), commit(student, salt), n2, cid, "y");
        vm.stopPrank();
    }

    function test_supersede_cannotReuseSameDocument() public {
        bytes32 fh = sha256("same-doc");
        bytes32 id = issue(fh);
        vm.prank(registrar);
        vm.expectRevert(abi.encodeWithSelector(Registry.AlreadyRegistered.selector, id));
        reg.supersedeTranscript(id, commit(student, salt), fh, cid, "y");
    }

    function test_pausedBlocksBatchAndAnchor() public {
        vm.prank(uniAdmin);
        reg.pause();
        vm.startPrank(registrar);
        vm.expectRevert();
        reg.anchorBatch(keccak256("r"), 1, "m");
        vm.expectRevert();
        reg.registerTranscripts(new bytes32[](0), new bytes32[](0), new string[](0));
        vm.stopPrank();
    }

    function test_computeRecordId_isRegistrySpecific() public view {
        bytes32 fh = keccak256("x");
        assertEq(reg.computeRecordId(fh), keccak256(abi.encode(address(reg), fh)));
    }
}
