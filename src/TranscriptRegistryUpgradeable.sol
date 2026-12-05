// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import { Initializable } from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {
    AccessControlUpgradeable
} from "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import {
    PausableUpgradeable
} from "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import { MerkleProof } from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/**
 * @title TranscriptRegistryUpgradeable (BTCVS v2)
 * @notice Per-institution registry of academic transcript anchors. One instance is deployed per
 *         institution as a BeaconProxy; all instances share this implementation.
 *
 * Design (see docs/ARCHITECTURE.md):
 *  - No personal data is stored or emitted. A record holds only:
 *      holderCommitment = keccak256(abi.encode(holderWallet, salt))  (salt kept off-chain, per record)
 *      cidHash          = keccak256(bytes(metadataCID))              (CID of the ENCRYPTED metadata)
 *    and the document fingerprint is bound to the record id itself:
 *      recordId         = keccak256(abi.encode(address(this), fileHash))
 *    so anyone holding the PDF can recompute SHA-256 -> recordId and read status directly on-chain.
 *  - Two anchoring modes, so their cost can be compared: one storage record per transcript, or one
 *    Merkle root per issuance batch (leaf = OpenZeppelin StandardMerkleTree encoding).
 *  - Status is never deleted: Revoked and Superseded are terminal states with timestamps.
 *  - Contract state lives in an ERC-7201 namespace so future implementations cannot collide with it.
 */
contract TranscriptRegistryUpgradeable is
    Initializable,
    AccessControlUpgradeable,
    PausableUpgradeable
{
    // ------------------------------------------------------------------ roles & types

    bytes32 public constant REGISTRAR_ROLE = keccak256("REGISTRAR_ROLE");

    enum Status {
        None,
        Active,
        Revoked,
        Superseded
    }

    struct Record {
        bytes32 holderCommitment;
        bytes32 cidHash;
        uint64 issuedAt;
        uint64 revokedAt;
        Status status;
        bytes32 supersededBy;
    }

    struct Batch {
        uint64 anchoredAt;
        uint32 leafCount;
    }

    /// @custom:storage-location erc7201:btcvs.storage.TranscriptRegistry
    struct RegistryStorage {
        string universityName;
        uint256 recordCount;
        uint256 batchCount;
        mapping(bytes32 recordId => Record) records;
        mapping(bytes32 root => Batch) batches;
        mapping(bytes32 leaf => uint64) leafRevokedAt;
    }

    // keccak256(abi.encode(uint256(keccak256("btcvs.storage.TranscriptRegistry")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant STORAGE_LOCATION =
        0x4194bac5e9bdc3f36d6979c8f393c5a9cd560676e38c55ebca89ea99394d2300;

    function _s() private pure returns (RegistryStorage storage $) {
        assembly {
            $.slot := STORAGE_LOCATION
        }
    }

    // ------------------------------------------------------------------ events

    event TranscriptRegistered(
        bytes32 indexed recordId,
        bytes32 indexed fileHash,
        bytes32 holderCommitment,
        string metadataCID,
        address indexed registrar
    );
    event TranscriptRevoked(bytes32 indexed recordId, string reason, address indexed registrar);
    event TranscriptSuperseded(
        bytes32 indexed oldRecordId, bytes32 indexed newRecordId, string reason
    );
    event BatchAnchored(
        bytes32 indexed root, uint32 leafCount, string manifestCID, address indexed registrar
    );
    event BatchLeafRevoked(bytes32 indexed root, bytes32 indexed leaf, string reason);

    // ------------------------------------------------------------------ errors

    error ZeroValue();
    error EmptyCID();
    error LengthMismatch();
    error AlreadyRegistered(bytes32 recordId);
    error UnknownRecord(bytes32 recordId);
    error NotActive(bytes32 recordId, Status status);
    error BatchExists(bytes32 root);
    error UnknownBatch(bytes32 root);
    error InvalidProof();
    error LeafAlreadyRevoked(bytes32 leaf);

    // ------------------------------------------------------------------ initialisation

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @param universityName_ Display name of the institution.
     * @param universityAdmin Address controlled by the institution (not the platform). Manages registrars, pause.
     * @param registrar       Initial registrar allowed to issue and revoke.
     */
    function initialize(
        string calldata universityName_,
        address universityAdmin,
        address registrar
    )
        external
        initializer
    {
        if (universityAdmin == address(0) || registrar == address(0)) revert ZeroValue();
        if (bytes(universityName_).length == 0) revert ZeroValue();
        __AccessControl_init();
        __Pausable_init();
        _grantRole(DEFAULT_ADMIN_ROLE, universityAdmin);
        _grantRole(REGISTRAR_ROLE, registrar);
        _s().universityName = universityName_;
    }

    // ------------------------------------------------------------------ mode A: one record per transcript

    function registerTranscript(
        bytes32 holderCommitment,
        bytes32 fileHash,
        string calldata metadataCID
    )
        external
        onlyRole(REGISTRAR_ROLE)
        whenNotPaused
        returns (bytes32 recordId)
    {
        recordId = _register(holderCommitment, fileHash, metadataCID);
        unchecked {
            _s().recordCount += 1;
        }
    }

    /// @notice Registers several transcripts in one transaction (per-record storage, amortised base cost).
    function registerTranscripts(
        bytes32[] calldata holderCommitments,
        bytes32[] calldata fileHashes,
        string[] calldata metadataCIDs
    )
        external
        onlyRole(REGISTRAR_ROLE)
        whenNotPaused
        returns (bytes32[] memory recordIds)
    {
        uint256 n = fileHashes.length;
        if (holderCommitments.length != n || metadataCIDs.length != n) revert LengthMismatch();
        recordIds = new bytes32[](n);
        for (uint256 i; i < n; ++i) {
            recordIds[i] = _register(holderCommitments[i], fileHashes[i], metadataCIDs[i]);
        }
        unchecked {
            _s().recordCount += n;
        }
    }

    function revokeTranscript(
        bytes32 recordId,
        string calldata reason
    )
        external
        onlyRole(REGISTRAR_ROLE)
    {
        Record storage r = _activeRecord(recordId);
        r.status = Status.Revoked;
        r.revokedAt = uint64(block.timestamp);
        emit TranscriptRevoked(recordId, reason, msg.sender);
    }

    /// @notice Replaces a record with a corrected one. The old record stays readable and points to the new one.
    function supersedeTranscript(
        bytes32 oldRecordId,
        bytes32 holderCommitment,
        bytes32 newFileHash,
        string calldata metadataCID,
        string calldata reason
    )
        external
        onlyRole(REGISTRAR_ROLE)
        whenNotPaused
        returns (bytes32 newRecordId)
    {
        Record storage old = _activeRecord(oldRecordId);
        newRecordId = _register(holderCommitment, newFileHash, metadataCID);
        old.status = Status.Superseded;
        old.revokedAt = uint64(block.timestamp);
        old.supersededBy = newRecordId;
        unchecked {
            _s().recordCount += 1;
        }
        emit TranscriptSuperseded(oldRecordId, newRecordId, reason);
    }

    // ------------------------------------------------------------------ mode B: one Merkle root per batch

    /**
     * @notice Anchors a batch of transcripts as a single Merkle root.
     * @dev Leaves must use OpenZeppelin StandardMerkleTree encoding over (bytes32,bytes32,bytes32):
     *      leaf = keccak256(bytes.concat(keccak256(abi.encode(holderCommitment, fileHash, cidHash))))
     */
    function anchorBatch(
        bytes32 root,
        uint32 leafCount,
        string calldata manifestCID
    )
        external
        onlyRole(REGISTRAR_ROLE)
        whenNotPaused
    {
        if (root == bytes32(0) || leafCount == 0) revert ZeroValue();
        if (bytes(manifestCID).length == 0) revert EmptyCID();
        RegistryStorage storage $ = _s();
        if ($.batches[root].anchoredAt != 0) revert BatchExists(root);
        $.batches[root] = Batch({ anchoredAt: uint64(block.timestamp), leafCount: leafCount });
        unchecked {
            $.batchCount += 1;
        }
        emit BatchAnchored(root, leafCount, manifestCID, msg.sender);
    }

    function revokeBatchLeaf(
        bytes32 root,
        bytes32 leaf,
        bytes32[] calldata proof,
        string calldata reason
    )
        external
        onlyRole(REGISTRAR_ROLE)
    {
        RegistryStorage storage $ = _s();
        if ($.batches[root].anchoredAt == 0) revert UnknownBatch(root);
        if (!MerkleProof.verifyCalldata(proof, root, leaf)) revert InvalidProof();
        if ($.leafRevokedAt[leaf] != 0) revert LeafAlreadyRevoked(leaf);
        $.leafRevokedAt[leaf] = uint64(block.timestamp);
        emit BatchLeafRevoked(root, leaf, reason);
    }

    // ------------------------------------------------------------------ public verification (no access control)

    /// @notice Record id bound to a document fingerprint in this registry.
    function computeRecordId(bytes32 fileHash) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), fileHash));
    }

    /// @notice Verify a document by its SHA-256 fingerprint. Anyone can call; no personal data is returned.
    function verifyDocument(bytes32 fileHash)
        external
        view
        returns (bytes32 recordId, Record memory record)
    {
        recordId = computeRecordId(fileHash);
        record = _s().records[recordId];
    }

    function getRecord(bytes32 recordId) external view returns (Record memory) {
        return _s().records[recordId];
    }

    /// @notice Lets a holder prove control of a record (used for off-chain consent), without revealing it publicly.
    function isHolder(bytes32 recordId, address holder, bytes32 salt) external view returns (bool) {
        bytes32 c = _s().records[recordId].holderCommitment;
        return c != bytes32(0) && c == keccak256(abi.encode(holder, salt));
    }

    function leafHash(
        bytes32 holderCommitment,
        bytes32 fileHash,
        bytes32 cidHash
    )
        public
        pure
        returns (bytes32)
    {
        return keccak256(bytes.concat(keccak256(abi.encode(holderCommitment, fileHash, cidHash))));
    }

    /// @return anchored  root known and proof valid
    /// @return revoked   leaf individually revoked
    /// @return anchoredAt timestamp of the batch
    function verifyBatchLeaf(
        bytes32 root,
        bytes32 holderCommitment,
        bytes32 fileHash,
        bytes32 cidHash,
        bytes32[] calldata proof
    )
        external
        view
        returns (bool anchored, bool revoked, uint64 anchoredAt)
    {
        RegistryStorage storage $ = _s();
        anchoredAt = $.batches[root].anchoredAt;
        if (anchoredAt == 0) return (false, false, 0);
        bytes32 leaf = leafHash(holderCommitment, fileHash, cidHash);
        anchored = MerkleProof.verifyCalldata(proof, root, leaf);
        revoked = $.leafRevokedAt[leaf] != 0;
    }

    function getBatch(bytes32 root) external view returns (Batch memory) {
        return _s().batches[root];
    }

    function universityName() external view returns (string memory) {
        return _s().universityName;
    }

    function recordCount() external view returns (uint256) {
        return _s().recordCount;
    }

    function batchCount() external view returns (uint256) {
        return _s().batchCount;
    }

    function version() external pure virtual returns (string memory) {
        return "2.0.0";
    }

    // ------------------------------------------------------------------ admin

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ------------------------------------------------------------------ internals

    function _register(
        bytes32 holderCommitment,
        bytes32 fileHash,
        string calldata metadataCID
    )
        private
        returns (bytes32 recordId)
    {
        if (holderCommitment == bytes32(0) || fileHash == bytes32(0)) revert ZeroValue();
        if (bytes(metadataCID).length == 0) revert EmptyCID();
        recordId = computeRecordId(fileHash);
        Record storage r = _s().records[recordId];
        if (r.status != Status.None) revert AlreadyRegistered(recordId);
        r.holderCommitment = holderCommitment;
        r.cidHash = keccak256(bytes(metadataCID));
        r.issuedAt = uint64(block.timestamp);
        r.status = Status.Active;
        emit TranscriptRegistered(recordId, fileHash, holderCommitment, metadataCID, msg.sender);
    }

    function _activeRecord(bytes32 recordId) private view returns (Record storage r) {
        r = _s().records[recordId];
        if (r.status == Status.None) revert UnknownRecord(recordId);
        if (r.status != Status.Active) revert NotActive(recordId, r.status);
    }
}
