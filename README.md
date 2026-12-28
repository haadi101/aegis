# Aegis — Policy-Enforced Smart Vaults & Autonomous HTTP 402 Rails on Stellar Soroban

> **Give AI agents a budget, never your private key.**

Aegis lets humans lock funds inside a **multi-vault Soroban smart contract** on Stellar, delegate **scoped, revocable agent keys** with strict on-chain spending guardrails, and unlock **autonomous HTTP 402 (`aegis-x402-v1`) machine-to-machine API payments** verified independently via Soroban RPC receipts.

| Field | Value |
|-------|-------|
| **Network** | Stellar Testnet (`Test SDF Network ; September 2015`) |
| **Vault Contract ID** | [`CABBITMSHYN7FVXTQWDVDPRKILFHMAV3GDSTGGHRLI45UY73ALGGUCKH`](https://stellar.expert/explorer/testnet/contract/CABBITMSHYN7FVXTQWDVDPRKILFHMAV3GDSTGGHRLI45UY73ALGGUCKH) |
| **WASM Hash** | `50bcb7e9a4f70bb7c9b6ac3e771611fe41fbc6cd08386c9d62cd5f9cc88c494a` (`13,483` bytes) |
| **Native XLM SAC** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| **Live Demo** | [https://aegis-stellar-olive.vercel.app](https://aegis-stellar-olive.vercel.app) (Vercel Production — public, live HTTP 402 + 1-Click Testnet Sandbox) |
| **Protocol** | `aegis-x402-v1` (HTTP 402 Payment Required) |
| **Explorer** | [Stellar Expert (Testnet)](https://stellar.expert/explorer/testnet) |

---

## Why Aegis Wins on Soroban

1. **Zero Custody Risk for Agent Keys** — Autonomous agents authenticate with their own delegated Stellar keypair (`agent.require_auth()`). The vault owner's secret key never leaves the owner's signer and is never exposed to LLM prompts, MCP servers, or API providers.
2. **Defense-in-Depth On-Chain Guardrails** — Per-transaction caps, rolling-window budgets, recipient allowlists, session expiry timestamps, replay-proof `task_hash` receipts, instant vault freeze (kill switch), and permanent agent revocation are all enforced atomically inside Soroban WASM — not in soft app-layer prompts.
3. **Emergency Owner Escape Hatch** — Freezing a vault (`set_frozen(true)`) immediately halts every `agent_pay` call, while `withdraw()` remains callable by the vault owner even when frozen so funds can never be trapped.
4. **Trustless HTTP 402 (`aegis-x402-v1`) Verification** — Paid endpoints return a stateless HMAC-SHA256–signed `402` challenge. After paying on-chain, the gateway independently checks `getTransaction(txHash)` **and** simulates read-only `get_receipt(vault_id, task_hash)` on Soroban RPC before serving data.
5. **Drop-In Agent Tooling** — Ships with a TypeScript SDK (`@aegis/sdk`), a Model Context Protocol server (`@aegis/mcp-server`) for Claude / Cursor / Antigravity, a live HTTP 402 gateway (`@aegis/gateway`), and an interactive web dashboard (`@aegis/web`).

---

## Architecture

### System Overview

```mermaid
flowchart LR
    Owner["Vault Owner (Wallet / Signer)"]
    Vault["Aegis Vault Contract (Soroban Testnet)"]
    Agent["AI Agent / MCP Client (Delegated Key)"]
    Gateway["HTTP 402 Gateway (aegis-x402-v1)"]
    RPC["Soroban RPC Verifier"]
    Merchant["API Merchant Account"]

    Owner -->|"init, deposit, register_agent, set_frozen, revoke_agent, withdraw"| Vault
    Agent -->|"1. GET /api/paid/*"| Gateway
    Gateway -->|"2. 402 Challenge (taskHash, amount, recipient, challengeToken)"| Agent
    Agent -->|"3. agent_pay(vault_id, agent, recipient, amount, task_hash)"| Vault
    Vault -->|"Policy checks + token transfer"| Merchant
    Vault -->|"Stores PaymentReceipt"| RPC
    Agent -->|"4. Retry w/ X-Aegis-* headers"| Gateway
    Gateway -->|"5. getTransaction + simulate get_receipt"| RPC
    RPC -->|"6. Verified PaymentReceipt"| Gateway
    Gateway -->|"7. 200 OK + live data + proof"| Agent
```

### HTTP 402 (`aegis-x402-v1`) Payment Sequence

```mermaid
sequenceDiagram
    actor Agent as AI Agent
    participant GW as HTTP 402 Gateway
    participant SC as Aegis Vault (Soroban)
    participant RPC as Soroban RPC

    Agent->>GW: GET /api/paid/stellar-brief
    GW-->>Agent: 402 Payment Required {taskHash, amount, recipient, challengeToken}
    Agent->>SC: agent_pay(vault_id, agent, recipient, amount, task_hash)
    SC-->>Agent: PaymentReceipt + txHash (committed on Testnet)
    Agent->>GW: GET /api/paid/stellar-brief (X-Aegis-Tx-Hash, Vault-Id, Task-Hash, Challenge)
    GW->>GW: Verify HMAC challengeToken, expiry & replay guard
    GW->>RPC: getTransaction(txHash) == SUCCESS
    GW->>RPC: simulate get_receipt(vault_id, task_hash)
    RPC-->>GW: Some(PaymentReceipt) matching recipient, token, amount, task_hash
    GW-->>Agent: 200 OK {data, verification}
```

### Paid Endpoints

| Endpoint | Price | Stroops | Output |
|----------|-------|---------|--------|
| `GET /api/paid/stellar-brief` | `1.5 XLM` | `15000000` | Live Stellar network telemetry brief (ledger, fee stats, protocol version) |
| `GET /api/paid/contract-risk` | `2.0 XLM` | `20000000` | On-chain Soroban contract inspection & policy risk analysis |
| `GET /api/paid/market-pulse` | `1.0 XLM` | `10000000` | Live XLM/USDC orderbook & liquidity snapshot from Horizon |

---

## Threat Model & On-Chain Guardrails

Every `agent_pay` invocation executes `agent.require_auth()` and enforces all policy invariants in deterministic order inside `contracts/aegis-vault`:

| Code | Error Variant | Threat Mitigated | Enforcement Rule |
|------|---------------|------------------|------------------|
| `1` | `VaultNotFound` | Spoofed / nonexistent vault targeting | Vault record must exist for `vault_id` |
| `2` | `VaultFrozen` | Compromised agent / runaway loop | Rejects all agent payments while `vault.frozen == true` (owner `withdraw` still works!) |
| `3` | `AgentNotRegistered` | Unauthorized key probing a vault | Calling `agent` must have an `AgentPolicy` on `vault_id` |
| `4` | `AgentRevoked` | Continued spend after key rotation | Rejects if `policy.revoked == true` |
| `5` | `SessionExpired` | Stale delegated session key | Rejects if `env.ledger().timestamp() > policy.expires_at` |
| `6` | `InvalidAmount` | Zero / negative amount arithmetic abuse | Requires `amount > 0` |
| `7` | `PerTxCapExceeded` | Single oversized drain / prompt-injection payment | Requires `amount <= policy.per_tx_cap` |
| `8` | `RecipientNotAllowed` | Redirecting funds to attacker address | If `allowed_recipients` is non-empty, `recipient` must be in the list |
| `9` | `WindowCapExceeded` | Death-by-a-thousand-cuts rapid draining | Rolling window resets after `window_seconds`; requires `window_spent + amount <= window_cap` |
| `10` | `InsufficientBalance` | Overdrawing vault reserves | Requires `vault.balance >= amount` |
| `11` | `TaskHashReplayed` | Duplicate billing / receipt replay attack | `(vault_id, task_hash)` receipt must not already exist |
| `12` | `InvalidPolicy` | Misconfigured safety rails at setup | Requires `per_tx_cap > 0`, `window_cap >= per_tx_cap`, `window_seconds > 0`, `expires_at > now` |

---

## Quick Start (3 Steps)

**Prerequisites:** Node.js `>= 20`, `pnpm@10`, and (for contract compilation/tests) Rust + `stellar` CLI.

### 1. Install dependencies
```bash
pnpm install
```

### 2. Build all packages & apps
```bash
pnpm build
```

### 3. Start the local stack
Run the services you need (in separate terminals):
```bash
pnpm dev:gateway   # HTTP 402 x402 API gateway
pnpm dev:web       # Interactive Vault & Agent Control Dashboard
pnpm dev:mcp       # MCP stdio server for AI agents
```

### Verify Smart Contract & End-to-End Testnet Flow
```bash
cargo test --workspace            # Rust / Soroban unit & adversarial tests
pnpm typecheck                    # Strict TypeScript checks across workspace
pnpm test                         # SDK, gateway, MCP, and web test suites
node scripts/verify-e2e.mjs       # Live Stellar Testnet E2E + adversarial + secret scan
```

---

## MCP Server Configuration

Connect Aegis directly to **Claude Desktop**, **Cursor**, or **Antigravity** so your agent can inspect vault policy, discover paid HTTP 402 endpoints, pay on-chain within its delegated cap, and verify receipts:

```json
{
  "mcpServers": {
    "aegis": {
      "command": "node",
      "args": ["/absolute/path/to/soroban/packages/mcp-server/dist/index.js"],
      "env": {
        "AEGIS_RPC_URL": "https://soroban-testnet.stellar.org",
        "AEGIS_NETWORK_PASSPHRASE": "Test SDF Network ; September 2015",
        "AEGIS_CONTRACT_ID": "CABBITMSHYN7FVXTQWDVDPRKILFHMAV3GDSTGGHRLI45UY73ALGGUCKH",
        "AEGIS_VAULT_ID": "1",
        "AEGIS_GATEWAY_URL": "http://localhost:4020",
        "AEGIS_AGENT_SECRET": "<DELEGATED_AGENT_SECRET_ONLY_NEVER_OWNER_KEY>"
      }
    }
  }
}
```

> **Important:** Only ever supply a **delegated agent secret key** bounded by an on-chain Aegis policy — **never** an owner or treasury wallet key.

---

## Security Notes

- **Zero Raw Owner Keys Exposed to Agents:** The owner's key only signs vault administration transactions (`init`, `deposit`, `register_agent`, `update_policy`, `revoke_agent`, `set_frozen`, `withdraw`). Agents only hold a scoped keypair authorized exclusively for `agent_pay`.
- **Ephemeral Browser Sandbox Keys:** Any demo/sandbox keys created in the web UI or `scripts/verify-e2e.mjs` are generated in memory for Stellar Testnet only and are never committed to source control or sent to backend APIs.
- **Independent RPC Receipt Verification:** The HTTP 402 gateway never trusts client-supplied payment claims. It verifies HMAC challenge integrity, checks transaction finality via `getTransaction(txHash)`, and independently simulates `get_receipt(vault_id, task_hash)` on Soroban RPC to confirm recipient, token, amount, and task hash.
- **Replay Protection at Two Layers:** On-chain uniqueness on `(vault_id, task_hash)` prevents duplicate settlement (`TaskHashReplayed`, `#11`), while the gateway maintains an additional redemption guard for `(vaultId, taskHash)` and `txHash`.
- **Kill Switch Without Lock-In:** `set_frozen(vault_id, true)` immediately stops all agent spending while preserving owner emergency `withdraw()`.
- **Storage Longevity:** Vaults, policies, and receipts live in Soroban `persistent()` storage with automatic TTL extensions (`BUMP_THRESHOLD = 17280`, `BUMP_AMOUNT = 518400` ledgers ≈ 30 days).

---

## Verified Testnet Proof

All entries below were executed and verified against live **Stellar Testnet** RPC (`https://soroban-testnet.stellar.org`):

| Check | Status | Artifact / Evidence |
|-------|--------|---------------------|
| Contract Deployment | Verified | [`CABBITMSHYN7FVXTQWDVDPRKILFHMAV3GDSTGGHRLI45UY73ALGGUCKH`](https://stellar.expert/explorer/testnet/contract/CABBITMSHYN7FVXTQWDVDPRKILFHMAV3GDSTGGHRLI45UY73ALGGUCKH) · [upload tx](https://stellar.expert/explorer/testnet/tx/87fc46fbc41694694e6196d4fb06fccaf93178117fbd91b7c2a2b74872beed43) · [deploy tx](https://stellar.expert/explorer/testnet/tx/b2152c61aa19d1df818edca80335448d41b369af7188e584f822959aab2ff0a1) |
| Demo Vault `#1` (`agent_pay` 1.5 XLM) | Verified | [`979a395b…db8c06`](https://stellar.expert/explorer/testnet/tx/979a395bf9665fc9a7e66a1de3e1e5d1ba59d21d2364503271d715f91cdb8c06) |
| QA E2E Vault `#2` (`agent_pay` + `get_receipt`, 1 XLM) | Verified | [`237b4d86…f25250`](https://stellar.expert/explorer/testnet/tx/237b4d86cd926ab2eade3f07612f989fdd73d0187f4c182a87f6ccdc16f25250) |
| Kill Switch `set_frozen(true)` + Emergency `withdraw` (5 XLM) | Verified | [freeze](https://stellar.expert/explorer/testnet/tx/86937475b8a2b1f2069ac10f386ca67dbe5930bc547ae028241623b2c5804fcc) · [emergency withdraw](https://stellar.expert/explorer/testnet/tx/9742824372010c91f4b0875cee76d463f255750fe761d0ccdc45eaf0b7e6d557) · [unfreeze](https://stellar.expert/explorer/testnet/tx/e7920c84118af12691769bbbec40e4c57faf207c1fdbb643c2db9e25f1a5f601) |
| `revoke_agent` + `#4 AgentRevoked` | Verified | [`672a3f41…e6a50`](https://stellar.expert/explorer/testnet/tx/672a3f413f5109225c4ba1c67f7897a1e5302a7b2a1a79b344588fbc52be6a50) (follow-up pay rejected `#4`) |
| Adversarial Rejections (`verify-e2e.mjs`) | Verified | `15/15 passed` — `#7 PerTxCapExceeded`, `#8 RecipientNotAllowed`, `#11 TaskHashReplayed`, `#2 VaultFrozen`, `#4 AgentRevoked` |
| Live HTTP `402` → `agent_pay` → `200` (Gateway) | Verified | `/api/paid/stellar-brief` (1.5 XLM, ledger `6495040`, [tx](https://stellar.expert/explorer/testnet/tx/0a340cf3b4ba756bbdeef455cf3758cc082ba980a5a25bc3990cc1da0325e995), replay → `409`) |
| Live HTTP `402` → `agent_pay` → `200` (Web API) | Verified | `/api/paid/market-pulse` (1.0 XLM, ledger `6495041`, [tx](https://stellar.expert/explorer/testnet/tx/3d29fc95aca6c92a8cb22698e26a8bf7f02891e6f16d4f8c74912bc66c57e7da)) |
| Automated Test Suites (`cargo` + `pnpm`) | Verified | `cargo test`: **11/11** · `@aegis/sdk`: **12/12** · `@aegis/gateway`: **3/3** · `@aegis/mcp-server`: **1/1** · `pnpm typecheck` & `pnpm build` (incl. `@aegis/web`): **0 errors** |
| Secret-Leak Audit | Verified | `0` leaks across `75` tracked + untracked files |
| Hosted Web Demo URL | **PASS** | [https://aegis-stellar-olive.vercel.app](https://aegis-stellar-olive.vercel.app) (HTTP 200 `/`, `/api/health`, `/api/config`; HTTP 402 on all 3 paid endpoints) |

---

## Monorepo Layout

```text
├── contracts/aegis-vault/   # Soroban Rust smart contract (soroban-sdk 22)
├── packages/sdk/            # TypeScript SDK for vaults, policies & aegis-x402-v1 client
├── packages/mcp-server/     # MCP server exposing Aegis tools to AI agents
├── apps/gateway/            # HTTP 402 paid API gateway + Soroban RPC verifier
├── apps/web/                # Owner & Agent Control Console (web app)
├── deployments/testnet.json # Public Testnet deployment manifest (no secrets)
├── scripts/verify-e2e.mjs   # Live Testnet E2E, adversarial & secret-leak verifier
└── docs/CONTRACT_SPEC.md    # Canonical contract & HTTP 402 protocol spec
```

---

## License

Built for **Stellar Hacks: Full Orbit**. Testnet software — review and audit before any mainnet deployment.
