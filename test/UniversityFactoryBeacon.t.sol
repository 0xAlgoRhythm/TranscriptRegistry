// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import { Test } from "forge-std/Test.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import {
    TranscriptRegistryUpgradeable as Registry
} from "../src/TranscriptRegistryUpgradeable.sol";
import { UniversityFactoryBeacon as Factory } from "../src/UniversityFactoryBeacon.sol";

contract FactoryTest is Test {
    Factory factory;
    Registry impl;
    address platform = makeAddr("platform");
    address uniAdmin = makeAddr("uniAdmin");
    address registrar = makeAddr("registrar");
    address stranger = makeAddr("stranger");

    function setUp() public {
        impl = new Registry();
        factory = new Factory(platform, address(impl));
    }

    function test_constructor() public view {
        assertEq(factory.owner(), platform);
        assertEq(factory.implementation(), address(impl));
        assertEq(factory.beacon().owner(), address(factory));
    }

    function test_constructor_rejectsNonContractImplementation() public {
        vm.expectRevert(Factory.InvalidInput.selector);
        new Factory(platform, stranger);
    }

    function test_deploy_recordsAndInitialises() public {
        vm.prank(platform);
        (uint256 id, address proxy) =
            factory.deployUniversityProxy("Institution A", uniAdmin, registrar);
        assertEq(id, 0);
        assertEq(factory.universityCount(), 1);
        assertTrue(factory.isUniversityProxy(proxy));
        assertEq(factory.getUniversityIdByProxy(proxy), 0);
        Factory.UniversityInfo memory u = factory.getUniversity(0);
        assertEq(u.name, "Institution A");
        assertEq(u.registrar, registrar);
        assertEq(u.universityAdmin, uniAdmin);
        assertTrue(u.isActive);
        assertEq(Registry(proxy).universityName(), "Institution A");
    }

    function test_deploy_onlyOwner() public {
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger)
        );
        factory.deployUniversityProxy("X", uniAdmin, registrar);
    }

    function test_deploy_validation() public {
        vm.startPrank(platform);
        vm.expectRevert(Factory.InvalidInput.selector);
        factory.deployUniversityProxy("", uniAdmin, registrar);
        vm.expectRevert(Factory.InvalidInput.selector);
        factory.deployUniversityProxy("X", address(0), registrar);
        vm.expectRevert(Factory.InvalidInput.selector);
        factory.deployUniversityProxy("X", uniAdmin, address(0));
        vm.stopPrank();
    }

    function test_proxiesAreIndependent() public {
        vm.startPrank(platform);
        (, address a) = factory.deployUniversityProxy("A", uniAdmin, registrar);
        (, address b) = factory.deployUniversityProxy("B", uniAdmin, registrar);
        vm.stopPrank();
        assertTrue(a != b);
        bytes32 doc = sha256("doc");
        vm.prank(registrar);
        Registry(a).registerTranscript(keccak256("c"), doc, "cid");
        assertEq(Registry(a).recordCount(), 1);
        assertEq(Registry(b).recordCount(), 0);
        (, Registry.Record memory r) = Registry(b).verifyDocument(sha256("doc"));
        assertEq(uint8(r.status), 0, "a document registered at A must not verify at B");
    }

    function test_upgrade_onlyOwner() public {
        Registry next = new Registry();
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger)
        );
        factory.upgradeImplementation(address(next));
    }

    function test_upgrade_rejectsNonContract() public {
        vm.prank(platform);
        vm.expectRevert();
        factory.upgradeImplementation(stranger);
    }

    function test_upgrade_emits() public {
        Registry next = new Registry();
        vm.expectEmit(true, true, false, false, address(factory));
        emit Factory.ImplementationUpgraded(address(impl), address(next));
        vm.prank(platform);
        factory.upgradeImplementation(address(next));
        assertEq(factory.implementation(), address(next));
    }

    function test_twoStepOwnership() public {
        vm.prank(platform);
        factory.transferOwnership(stranger);
        assertEq(factory.owner(), platform, "not transferred until accepted");
        vm.prank(stranger);
        factory.acceptOwnership();
        assertEq(factory.owner(), stranger);
    }

    function test_setUniversityActive() public {
        vm.startPrank(platform);
        factory.deployUniversityProxy("A", uniAdmin, registrar);
        factory.setUniversityActive(0, false, "left consortium");
        assertFalse(factory.getUniversity(0).isActive);
        vm.expectRevert(Factory.NoStatusChange.selector);
        factory.setUniversityActive(0, false, "again");
        vm.expectRevert(abi.encodeWithSelector(Factory.UnknownUniversity.selector, 5));
        factory.setUniversityActive(5, true, "");
        vm.stopPrank();
    }

    function test_unknownLookups() public {
        vm.expectRevert(abi.encodeWithSelector(Factory.UnknownUniversity.selector, 0));
        factory.getUniversity(0);
        vm.expectRevert(Factory.InvalidInput.selector);
        factory.getUniversityIdByProxy(stranger);
    }

    function testFuzz_deployManyNames(string calldata name) public {
        vm.assume(bytes(name).length > 0 && bytes(name).length < 200);
        vm.prank(platform);
        (, address p) = factory.deployUniversityProxy(name, uniAdmin, registrar);
        assertEq(Registry(p).universityName(), name);
    }
}
