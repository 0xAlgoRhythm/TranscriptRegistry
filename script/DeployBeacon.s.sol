// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import { Script, console } from "forge-std/Script.sol";
import { TranscriptRegistryUpgradeable } from "../src/TranscriptRegistryUpgradeable.sol";
import { UniversityFactoryBeacon } from "../src/UniversityFactoryBeacon.sol";

/**
 * Deploys BTCVS v2: implementation, factory (which deploys the beacon), and optional pilot registries.
 *
 * Usage (Base Sepolia, chain id 84532):
 *   export PRIVATE_KEY=0x...            # deployer; becomes factory owner unless FACTORY_OWNER is set
 *   export FACTORY_OWNER=0x...          # optional; recommended: a Safe multisig
 *   export PILOT_REGISTRAR=0x...        # optional; registrar wallet for the pilot registries
 *   export PILOT_UNI_ADMIN=0x...        # optional; institution admin for the pilot registries
 *   forge script script/DeployBeacon.s.sol:DeployBeacon --rpc-url base_sepolia --broadcast --verify
 *
 * Pilot registries use neutral names (Institution A/B/C). Do not name a real university without its agreement.
 */
contract DeployBeacon is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address owner = vm.envOr("FACTORY_OWNER", deployer);
        address registrar = vm.envOr("PILOT_REGISTRAR", address(0));
        address uniAdmin = vm.envOr("PILOT_UNI_ADMIN", deployer);

        vm.startBroadcast(pk);
        TranscriptRegistryUpgradeable impl = new TranscriptRegistryUpgradeable();
        UniversityFactoryBeacon factory = new UniversityFactoryBeacon(deployer, address(impl));

        if (registrar != address(0)) {
            string[3] memory names =
                ["Institution A (pilot)", "Institution B (pilot)", "Institution C (pilot)"];
            for (uint256 i; i < names.length; ++i) {
                (uint256 id, address proxy) =
                    factory.deployUniversityProxy(names[i], uniAdmin, registrar);
                console.log("Registry", id, proxy);
            }
        }
        if (owner != deployer) factory.transferOwnership(owner); // owner must call acceptOwnership()
        vm.stopBroadcast();

        console.log("Chain id:", block.chainid);
        console.log("Implementation:", address(impl));
        console.log("Factory:", address(factory));
        console.log("Beacon:", address(factory.beacon()));
    }
}

/// Upgrades every registry to a new implementation. Run by the factory owner.
contract UpgradeBeacon is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        UniversityFactoryBeacon factory = UniversityFactoryBeacon(vm.envAddress("FACTORY_ADDRESS"));
        vm.startBroadcast(pk);
        TranscriptRegistryUpgradeable next = new TranscriptRegistryUpgradeable();
        factory.upgradeImplementation(address(next));
        vm.stopBroadcast();
        console.log("New implementation:", address(next));
    }
}
