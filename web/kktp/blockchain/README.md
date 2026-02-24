# KKTP Blockchain

Anchors game moves and state to the Kaspa DAG and provides audit data for the KKTP game protocol.

## What this component does

- **Anchoring:** Encodes game moves and metadata into binary payloads and sends them as Kaspa transactions so the chain is the single source of truth.
- **GHF pattern:** Three anchor types — **Genesis** (game start, entropy window), **Heartbeat(s)** (batches of moves plus optional entropy deltas), **Final** (result, merkle root, outcome).
- **Audit:** Builds audit payloads (anchor chain, decoded moves, entropy, VRF proofs) for the cheating-audit pipeline in `kktp/audit`.

## Flow

The diagram below uses [Mermaid](https://mermaid.js.org/). It renders on GitHub, in Mermaid-enabled Markdown previews, or at [mermaid.live](https://mermaid.live/) if your editor shows raw code.

```mermaid
flowchart TB
  subgraph gameLayer[Game layer]
    GameNode[KKGameEngine]
  end

  subgraph facadeLayer[Facade]
    FacadeNode[KaspaAnchorFacade]
  end

  subgraph processorLayer[MoveProcessor]
    Vault[MoveVault]
    Packer[BinaryPacker]
    Merkle[MerkleManager]
    Vrf[VrfManager]
    Entropy[EntropyProvider]
    Strategy[AnchorStrategy]
    AuditTrailNode[AuditTrail]
    ProcessorCore[MoveProcessor]
    ProcessorCore --> Vault
    ProcessorCore --> Packer
    ProcessorCore --> Merkle
    ProcessorCore --> Vrf
    ProcessorCore --> Entropy
    ProcessorCore --> Strategy
    ProcessorCore --> AuditTrailNode
    Vrf --> Entropy
    Strategy --> Packer
    Strategy --> Vault
    Strategy --> Merkle
    AuditTrailNode --> Packer
  end

  subgraph walletLayer[Wallet]
    KaspaLink[KaspaLink]
    UtxoMgr[UtxoManager]
    KaspaLink --> UtxoMgr
  end

  subgraph networkLayer[Kaspa]
    KaspaNet["Kaspa DAG"]
  end

  GameNode --> FacadeNode
  FacadeNode --> ProcessorCore
  Strategy --> KaspaLink
  UtxoMgr --> KaspaNet
  ProcessorCore --> KaspaLink
  AuditTrailNode --> GameNode
```

**Request flow:** Game calls the facade (`processMove`, `sendGenesisAnchor`, `sendHeartbeatAnchor`, `sendFinalAnchor`). The facade delegates to MoveProcessor. The processor stores moves in the vault, updates the merkle tree and VRF state, and uses AnchorStrategy to build and send anchor payloads. Strategy uses BinaryPacker for move bytes and the wallet (KaspaLink/UtxoManager) to submit transactions to the Kaspa network.

**Audit flow:** AuditTrail (and optionally anchorParser) builds human-readable or structured audit data from the anchor chain and decoded moves for `kktp/audit`.

## Main sub-components

| Component | Role |
|-----------|------|
| **KaspaAnchorFacade** | Public API for the game; wraps MoveProcessor (start/stop, processMove, send genesis/heartbeat/final, getAuditData). |
| **MoveProcessor** | Central orchestrator: owns KaspaLink, UtxoManager, EntropyProvider, VrfManager, BinaryPacker, MerkleManager, MoveVault, AnchorStrategy, AuditTrail. Processes moves and drives when anchors are sent. |
| **AnchorStrategy** | GHF orchestration: sends genesis (with entropy), then periodic heartbeats (batches of moves from vault), then final. Handles retries and backoff. |
| **wallet/** | **KaspaLink** — bridge to KaspaAdapter (send, balance, UTXOs, blocks). **UtxoManager** — selects UTXOs for sends, runway, degraded mode. **UtxoPool** — pool of spendable UTXOs. |
| **crypto/** | **VrfManager** — per-move VRF proof from entropy. **EntropyProvider** — BTC block hashes and NIST beacon (and optional QRNG) for entropy window. |
| **protocol/** | **BinaryPacker** — move-packet encoding and legacy full-anchor pack/decode. **MoveVault** — in-memory move history and VRF archive. **MerkleManager** — merkle tree of moves for final root. **anchorPayloadParser** — parse genesis/final hex. **movePacketDecoder** — decode one move packet from bytes. **heartbeatParser** — parse heartbeat hex into header and moves. **auditTrail** — build audit payload. **stateSerializer** — serialize/restore processor state. |
| **anchorParser** | Turn raw anchor bytes into human-readable lines for UI/debug; uses movePacketDecoder and core helpers. |

## Single source of truth

- **Move-packet encoding:** [protocol/binaryPacker.js](protocol/binaryPacker.js) — `packSingleMove`, `writeMoveToBuffer`. All on-wire move bytes are produced here; [anchor/anchorStrategy.js](anchor/anchorStrategy.js) and any other producer must use the packer.
- **Move-packet decoding:** [protocol/movePacketDecoder.js](protocol/movePacketDecoder.js) — `decodeMovePacket`. Used by [anchor/heartbeatParser.js](anchor/heartbeatParser.js), `binaryPacker.decodeMovesFromBinary`, and [anchorParser.js](anchorParser.js).
- **Genesis and final payload parsing (hex):** [protocol/anchorPayloadParser.js](protocol/anchorPayloadParser.js) — `parseGenesisPayloadHex`, `parseFinalPayloadHex`. Used by [protocol/auditTrail.js](protocol/auditTrail.js) and by `kktp/audit`.

## Folder layout

| Folder       | Purpose |
|-------------|---------|
| `anchor/`   | Heartbeat send/parse, GHF strategy |
| `crypto/`   | VRF, entropy provider |
| `protocol/` | Binary packer, move decoder, anchor payload parser, merkle, audit trail, vault |
| `wallet/`   | Kaspa link, UTXO manager/pool |
| `tests/`    | Unit tests |

## Key entry points

- [kaspaAnchorFacade.js](kaspaAnchorFacade.js) — Game-facing anchor API (genesis, heartbeats, final).
- [moveProcessor.js](moveProcessor.js) — Processes moves and drives anchoring.
- [anchor/anchorStrategy.js](anchor/anchorStrategy.js) — Genesis–heartbeat–final orchestration.

## Running tests

From `web/kktp` (or repo root with appropriate path):

```bash
node blockchain/tests/binaryPacker.unit.test.js
node blockchain/tests/movePacketDecoder.unit.test.js
```

Run each test file’s default export `runTests()` and check the returned `{ passed, details }`. The anchorStrategy test may require a loader that supports `https:` imports if it pulls in network-dependent code.

## Dependencies

Depends on `kktp/core` (constants, conversions, logger, cryptoUtils, etc.).
