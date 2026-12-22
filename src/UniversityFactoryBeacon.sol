// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import { UpgradeableBeacon } from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";
import { BeaconProxy } from "@openzeppelin/contracts/proxy/beacon/BeaconProxy.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { TranscriptRegistryUpgradeable } from "./TranscriptRegistryUpgradeable.sol";

/**
 * @title UniversityFactoryBeacon (BTCVS v2)
 * @notice Deploys one BeaconProxy registry per institution; all share one implementation via an
 *         UpgradeableBeacon owned by this factory. Platform ownership uses two-step transfer.
 *
 * Trust note: the factory owner can upgrade the logic of every registry in one transaction.
 * Institutions, not the platform, hold DEFAULT_ADMIN_ROLE and REGISTRAR_ROLE on their own registry.
 * In production the owner should be a multisig behind a timelock (see docs/SECURITY.md).
 */
contract UniversityFactoryBeacon is Ownable2Step {
    struct UniversityInfo {
        string name;
        address proxyAddress;
        address universityAdmin;
        address registrar;
        uint64 deployedAt;
        bool isActive;
    }

    UpgradeableBeacon public immutable beacon;
    uint256 public universityCount;

    mapping(uint256 universityId => UniversityInfo) private _universities;
    mapping(address proxy => uint256) private _idPlusOne; // 0 = not a proxy of this factory

    event UniversityDeployed(
        uint256 indexed universityId,
        address indexed proxyAddress,
        string universityName,
        address indexed registrar,
        address universityAdmin,
        uint256 timestamp
    );
    event UniversityStatusChanged(uint256 indexed universityId, bool isActive, string reason);
    event ImplementationUpgraded(
        address indexed oldImplementation, address indexed newImplementation
    );

    error InvalidInput();
    error UnknownUniversity(uint256 universityId);
    error NoStatusChange();

    constructor(address initialOwner, address initialImplementation) Ownable(initialOwner) {
        if (initialImplementation.code.length == 0) revert InvalidInput();
        beacon = new UpgradeableBeacon(initialImplementation, address(this));
    }

    function deployUniversityProxy(
        string calldata universityName,
        address universityAdmin,
        address registrar
    )
        external
        onlyOwner
        returns (uint256 universityId, address proxyAddress)
    {
        if (
            bytes(universityName).length == 0 || universityAdmin == address(0)
                || registrar == address(0)
        ) {
            revert InvalidInput();
        }
        proxyAddress = address(
            new BeaconProxy(
                address(beacon),
                abi.encodeCall(
                    TranscriptRegistryUpgradeable.initialize,
                    (universityName, universityAdmin, registrar)
                )
            )
        );
        universityId = universityCount++;
        _universities[universityId] = UniversityInfo({
            name: universityName,
            proxyAddress: proxyAddress,
            universityAdmin: universityAdmin,
            registrar: registrar,
            deployedAt: uint64(block.timestamp),
            isActive: true
        });
        _idPlusOne[proxyAddress] = universityId + 1;
        emit UniversityDeployed(
            universityId, proxyAddress, universityName, registrar, universityAdmin, block.timestamp
        );
    }

    /// @notice Upgrades the logic of ALL registries at once. Storage is preserved (ERC-7201 namespaces).
    function upgradeImplementation(address newImplementation) external onlyOwner {
        address old = beacon.implementation();
        beacon.upgradeTo(newImplementation); // reverts if newImplementation has no code
        emit ImplementationUpgraded(old, newImplementation);
    }

    /// @notice Directory flag only; an institution pauses its own registry via its admin role.
    function setUniversityActive(
        uint256 universityId,
        bool isActive,
        string calldata reason
    )
        external
        onlyOwner
    {
        if (universityId >= universityCount) revert UnknownUniversity(universityId);
        UniversityInfo storage u = _universities[universityId];
        if (u.isActive == isActive) revert NoStatusChange();
        u.isActive = isActive;
        emit UniversityStatusChanged(universityId, isActive, reason);
    }

    function implementation() external view returns (address) {
        return beacon.implementation();
    }

    function getUniversity(uint256 universityId) external view returns (UniversityInfo memory) {
        if (universityId >= universityCount) revert UnknownUniversity(universityId);
        return _universities[universityId];
    }

    function isUniversityProxy(address proxy) external view returns (bool) {
        return _idPlusOne[proxy] != 0;
    }

    function getUniversityIdByProxy(address proxy) external view returns (uint256) {
        uint256 idp = _idPlusOne[proxy];
        if (idp == 0) revert InvalidInput();
        return idp - 1;
    }
}
