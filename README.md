# Aegis: Give AI Agents a Budget, Never Your Private Key

**Assume the AI is 100% compromised.** Give an autonomous agent 10 XLM on Stellar to buy live data over HTTP 402 (`aegis-x402-v1`), then try to steal the funds yourself and watch the Soroban smart contract refuse.

- **Live Demo:** [https://aegis-stellar-olive.vercel.app](https://aegis-stellar-olive.vercel.app) (public, zero setup, 1-Click Testnet Sandbox)
- **Soroban Contract (Testnet v3):** [`CDCN26SRUI2INMXKYCG2PYB3V6WINLGTEEXKJBMAEWELGYXQ7ZMHPQO3`](https://stellar.expert/explorer/testnet/contract/CDCN26SRUI2INMXKYCG2PYB3V6WINLGTEEXKJBMAEWELGYXQ7ZMHPQO3)
- **Source Repo:** [https://github.com/haadi101/aegis](https://github.com/haadi101/aegis)

## 60-Second Judge Verification

1. Open [https://aegis-stellar-olive.vercel.app](https://aegis-stellar-olive.vercel.app) and click **Launch Testnet Sandbox**. It funds fresh ephemeral Owner and Agent keypairs via Stellar Friendbot, deploys **Vault #N** on Testnet contract `CDCN26...PQO3`, deposits `10.00 XLM`, and arms an agent policy (`2.00 XLM/tx`, `5.00 XLM/hr`, whitelisted server merchant).
2. Click **Pay & Fetch** on any Tier 1 paid endpoint (`Stellar Network Brief`, `Contract Risk Audit`, or `Market Pulse`). Watch the 4-stage flow: stateless HMAC-signed HTTP `402` challenge, delegated Soroban `agent_pay`, independent Soroban RPC event & receipt verification, and `200 OK` live data unlocked.
3. Click **Pay & Fetch** on **Deep Audit (`4.5 XLM`)**. Autonomous `agent_pay` is rejected (`#7 PerTxCapExceeded`). Click **Escalate to Owner Approval (`propose_payment`)**, inspect the full untruncated 56-char recipient & exact `4.50 XLM` read from chain via `get_proposal` in the **Owner Approval Queue**, then click **Approve & Settle** to execute `approve_payment`, verify the `proposal_approved` event & receipt, and unlock **HTTP 200 live data**.
4. Open **Attack Lab**. Run the 1-click scenarios (`#7`, `#8`, `#2`, `#11`) or enter **any custom XLM amount and `G...` Stellar address** inside **Custom Attack**. Watch the **Defense Scoreboard** record the exact Soroban refusal and `Funds Stolen: 0.00 XLM`.
5. Click **Freeze vault** to trigger the owner kill switch. Delegated agent spends AND pending `approve_payment` calls immediately fail with `#2 VaultFrozen` while owner **Emergency withdraw** stays unlocked.

## Threat Model & Residual Risk

Aegis enforces spending guardrails inside Soroban WASM rather than soft LLM prompts, so a prompt-injected or stolen **delegated agent key** can never access the owner's wallet key or exceed policy bounds.

**What a compromised agent key *can* still do (explicit residual risk):**
- Spend up to `per_tx_cap` per transaction and up to `window_cap` per rolling `window_seconds` period, strictly to addresses inside `allowed_recipients`.
- Keep spending within those remaining bounds until either `expires_at` elapses, the owner calls `set_frozen(vault_id, true)`, or the owner calls `revoke_agent(vault_id, agent)`.
- If `allowed_recipients` is configured as an empty list, any recipient is permitted (except the contract itself, which is always rejected with `#8 RecipientNotAllowed`).

**What Aegis enforces hard at the contract layer:**
- Owner key isolation (`owner.require_auth()` vs `agent.require_auth()`).
- Hard `per_tx_cap` (`#7`), rolling `window_cap` (`#9`), recipient allowlist + self-payment block (`#8`), session expiry (`#5`), replay-proof `(vault_id, task_hash)` receipts across both `agent_pay` and `propose_payment` (`#11`), `MAX_PENDING_PROPOSALS = 5` per `(vault_id, agent)` (`#13`), vault freeze kill switch (`#2`), and agent revocation (`#4`).
- **Two-Tier Owner Co-Sign Policy:** Tier 2 `approve_payment` requires explicit `vault.owner.require_auth()`, re-checks `frozen`, `revoked`, `expires_at`, whitelist, self-payment, receipt uniqueness, and balance at approval time, and **intentionally overrides `per_tx_cap` and `window_cap`**. It leaves `policy.window_spent` untouched so autonomous Tier 1 rolling budgets remain accurate, while still incrementing `policy.total_spent` and `policy.tx_count` and storing the shared `PaymentReceipt`.
- Stateless HMAC-signed HTTP 402 challenge + independent Soroban RPC event & receipt verification before any paid API payload is returned.
- Note on replay protection: on Vercel serverless (`apps/web`), the HTTP-layer redemption cache is per-instance in-memory while on-chain `TaskHashReplayed (#11)` enforces global replay finality.

---

## Deployment Details

| Field | Value |
|-------|-------|
| **Network** | Stellar Testnet (`Test SDF Network ; September 2015`) |
| **Vault Contract ID** | [`CDCN26SRUI2INMXKYCG2PYB3V6WINLGTEEXKJBMAEWELGYXQ7ZMHPQO3`](https://stellar.expert/explorer/testnet/contract/CDCN26SRUI2INMXKYCG2PYB3V6WINLGTEEXKJBMAEWELGYXQ7ZMHPQO3) |
| **WASM Hash** | `a410706ed500410243949b7f09b5875509b06b729c9127c6cc457cc5af66ae6d` (`20,418` bytes) |
| **Native XLM SAC** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| **Live Demo** | [https://aegis-stellar-olive.vercel.app](https://aegis-stellar-olive.vercel.app) (Vercel Production: public, live HTTP 402 + 1-Click Testnet Sandbox) |
| **Protocol** | `aegis-x402-v1` (HTTP 402 Payment Required) |
| **Explorer** | [Stellar Expert (Testnet)](https://stellar.expert/explorer/testnet) |

## Why Aegis Fits Real Agent Workflows

1. **Zero Custody Risk for Owner Keys:** Autonomous agents authenticate with their own delegated Stellar keypair (`agent.require_auth()`). The vault owner's secret key never leaves the owner's signer and is never exposed to LLM prompts, MCP servers, or API providers.
2. **Defense-in-Depth On-Chain Guardrails:** Per-transaction caps, rolling-window budgets, recipient allowlists, session expiry timestamps, replay-proof `task_hash` receipts, instant vault freeze (kill switch), and permanent agent revocation are all enforced atomically inside Soroban WASM, not in soft app-layer prompts.
3. **Emergency Owner Escape Hatch:** Freezing a vault (`set_frozen(true)`) immediately halts every `agent_pay` call, while `withdraw()` remains callable by the vault owner even when frozen so funds can never be trapped.
4. **Stateless HMAC-Signed HTTP 402 Challenge + Independent Soroban RPC Verification:** Paid endpoints return a stateless HMAC-SHA256–signed `402` challenge (no `?recipient=` override; always bills `AEGIS_MERCHANT_ADDRESS`). After paying on-chain, the server confirms `getTransaction(txHash)` succeeded, verifies the emitted Aegis `agent_pay` `ContractEvent`, and simulates read-only `get_receipt(vault_id, task_hash)` on Soroban RPC before serving data.
5. **Drop-In Agent Tooling:** Ships with a TypeScript SDK (`@aegis/sdk`), a Model Context Protocol server (`@aegis/mcp-server`) for Claude / Cursor / Antigravity, a live HTTP 402 gateway (`@aegis/gateway`), and an interactive web dashboard (`@aegis/web`).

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
    Gateway -->|"5. getTransaction + event check + simulate get_receipt"| RPC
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
    GW->>RPC: getTransaction(txHash) == SUCCESS + matching agent_pay event
    GW->>RPC: simulate get_receipt(vault_id, task_hash)
    RPC-->>GW: Some(PaymentReceipt) matching recipient, token, amount, task_hash
    GW-->>Agent: 200 OK {data, verification}
```

### Paid Endpoints

| Endpoint | Price | Stroops | Output |
|----------|-------|---------|--------|
| `GET /api/paid/stellar-brief` | `1.5 XLM` | `15000000` | Live Stellar network telemetry brief (ledger, fee stats, protocol version) |
| `GET /api/paid/contract-risk` | `2.0 XLM` | `20000000` | Live Soroban RPC WASM inspection (`wasmBytesLength`, `wasmSha256`, manifest hash match) |
| `GET /api/paid/market-pulse` | `1.0 XLM` | `10000000` | Live XLM/USDC orderbook & liquidity snapshot from Horizon |
| `GET /api/paid/deep-audit` | `4.5 XLM` | `45000000` | Tier 2 owner-approved deep Soroban ledger & WASM inspection report |

---

## Contract Error Codes (`agent_pay` Validation Order)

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
| `8` | `RecipientNotAllowed` | Redirecting funds to attacker or contract itself | Blocks `recipient == contract_address`; if `allowed_recipients` is non-empty, `recipient` must be in the list |
| `9` | `WindowCapExceeded` | Death-by-a-thousand-cuts rapid draining | Rolling window resets after `window_seconds`; requires `window_spent + amount <= window_cap` |
| `10` | `InsufficientBalance` | Overdrawing vault reserves | Requires `vault.balance >= amount` |
| `11` | `TaskHashReplayed` | Duplicate billing / receipt replay attack | `(vault_id, task_hash)` receipt must not already exist |
| `12` | `InvalidPolicy` | Misconfigured safety rails at setup | Requires `per_tx_cap > 0`, `window_cap >= per_tx_cap`, `window_seconds > 0`, `expires_at > now`, `allowed_recipients.len() <= 32` |
| `13` | `TooManyPendingProposals` | Pending queue spam | Max `5` pending proposals per `(vault_id, agent)` |
| `14` | `ProposalNotFound` | Invalid proposal reference | Proposal ID must exist and belong to `vault_id` |
| `15` | `ProposalNotPending` | Double-approve / double-reject | Proposal must still be in `Pending` status |

---

## Quick Start (Local Development)

**Prerequisites:** Node.js `>= 20`, `pnpm@10`, and (for contract compilation/tests) Rust + `stellar` CLI.

```bash
pnpm install
pnpm build
```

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
pnpm test                         # SDK, gateway, and MCP test suites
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
        "AEGIS_CONTRACT_ID": "CDCN26SRUI2INMXKYCG2PYB3V6WINLGTEEXKJBMAEWELGYXQ7ZMHPQO3",
        "AEGIS_VAULT_ID": "1",
        "AEGIS_GATEWAY_URL": "http://localhost:4020",
        "AEGIS_AGENT_SECRET": "<DELEGATED_AGENT_SECRET_ONLY_NEVER_OWNER_KEY>"
      }
    }
  }
}
```

> **Important:** Only ever supply a **delegated agent secret key** bounded by an on-chain Aegis policy, **never** an owner or treasury wallet key.

---

## Security Notes

- **Zero Raw Owner Keys Exposed to Agents:** The owner's key only signs vault administration transactions (`init`, `deposit`, `register_agent`, `update_policy`, `revoke_agent`, `set_frozen`, `withdraw`). Agents only hold a scoped keypair authorized exclusively for `agent_pay`.
- **Ephemeral Browser Sandbox Keys:** Any demo/sandbox keys created in the web UI or `scripts/verify-e2e.mjs` are generated in memory for Stellar Testnet only and are never committed to source control or sent to backend APIs.
- **Independent RPC Event & Receipt Verification:** The HTTP 402 gateway never trusts client-supplied payment claims or recipient overrides. It validates the stateless HMAC challenge token (signed with `AEGIS_CHALLENGE_SECRET` or a CSPRNG `crypto.randomBytes(32)` per-runtime fallback), requires `challenge.recipient === AEGIS_MERCHANT_ADDRESS`, confirms `getTransaction(txHash)` succeeded **and** emitted the matching Aegis `agent_pay` `ContractEvent` for `(vaultId, taskHash, recipient, token, amount)`, and independently simulates read-only `get_receipt(vault_id, task_hash)` on Soroban RPC.
- **Replay Protection at Two Layers:** On-chain uniqueness on `(vault_id, task_hash)` permanently prevents double-settlement (`TaskHashReplayed`, `#11`). On serverless deployments (Vercel `apps/web`), the HTTP-layer redemption cache is per-instance in-memory while on-chain `TaskHashReplayed (#11)` enforces global replay finality.
- **Self-Payment & Budget Hardening:** `agent_pay` rejects `recipient == contract_address` (`#8 RecipientNotAllowed`) so vault funds can never be bricked; `allowed_recipients` is capped at `32` entries (`#12 InvalidPolicy`); and re-registering an existing agent preserves `window_start`, `window_spent`, `total_spent`, and `tx_count`.
- **Kill Switch Without Lock-In:** `set_frozen(vault_id, true)` immediately stops all agent spending while preserving owner emergency `withdraw()`.
- **Storage Longevity:** Vaults, policies, and receipts live in Soroban `persistent()` storage with automatic TTL extensions (`BUMP_THRESHOLD = 17280`, `BUMP_AMOUNT = 518400` ledgers ≈ 30 days).

---

## Verified Testnet Proof

All entries below were executed and verified against live **Stellar Testnet** RPC (`https://soroban-testnet.stellar.org`):

| Check | Status | Artifact / Evidence |
|-------|--------|---------------------|
| Contract Deployment (v3 + Approval Queue) | Verified | [`CDCN26SRUI2INMXKYCG2PYB3V6WINLGTEEXKJBMAEWELGYXQ7ZMHPQO3`](https://stellar.expert/explorer/testnet/contract/CDCN26SRUI2INMXKYCG2PYB3V6WINLGTEEXKJBMAEWELGYXQ7ZMHPQO3) · [upload tx](https://stellar.expert/explorer/testnet/tx/a65c1960eec784c9bd48abca66da990410d04878037733cca198332f9e71dd55) · [deploy tx](https://stellar.expert/explorer/testnet/tx/3cf2c701569a612defeeed37327d213eb66f1df6b92e10ccab9988c254be57f1) |
| QA E2E Vault `#1` (`init` + `deposit` 20 XLM + `register_agent`) | Verified | [init](https://stellar.expert/explorer/testnet/tx/86f4b95b8292bf34f86eb1f3b1dae149a3b9d3a15c9e2a58535de50bd0041113) · [deposit](https://stellar.expert/explorer/testnet/tx/756a21e15f0b87629ba788f465d0c5c39958287e3be9277bd8dfff17d6413b5f) · [register_agent](https://stellar.expert/explorer/testnet/tx/e33cf882fb00781245312002f9c4b7ec56aba4f78728301bc61d4c7416f3d4e7) |
| QA E2E Vault `#1` (`agent_pay` + `get_receipt`, 1 XLM) | Verified | [`6a4bcaab…e262`](https://stellar.expert/explorer/testnet/tx/6a4bcaab2ae5d79c1df2a6b3d75c8ad1982bb3a95b81aebcdc3a6e38e296e262) |
| Tier 2 `propose_payment` + `reject_payment` (`0 XLM` moved) | Verified | [`d7d1e165…c0e9`](https://stellar.expert/explorer/testnet/tx/d7d1e165fab975eec1b51f6a8d4b16d9fce17fca87f8f0376fff62b05bffc0e9) |
| Tier 2 `approve_payment` (`4.5 XLM > 2 XLM cap`, `window_spent` preserved) | Verified | [`783c32b9…5eac`](https://stellar.expert/explorer/testnet/tx/783c32b96533e5f993744e2bcc1cbb6981fcd3eb1ad1bc5948e49f19869a5eac) |
| Kill Switch `set_frozen(true)` + Emergency `withdraw` (5 XLM) | Verified | [freeze](https://stellar.expert/explorer/testnet/tx/fa087c118eda6a81a128c835a7202f953449b7369ead0db32cdeee99025e21e6) · [emergency withdraw](https://stellar.expert/explorer/testnet/tx/9680f0124003c69af771247e2e601de8fbf5979859bab3c94b34a7a0a3334f9c) · [unfreeze](https://stellar.expert/explorer/testnet/tx/255fe8148af9f360553b47b96d310ffc1b08fc943f09d1d0bda02b2de70b0c9a) |
| `revoke_agent` + `#4 AgentRevoked` | Verified | [`31478174…85595`](https://stellar.expert/explorer/testnet/tx/31478174b50942757192411c0111a1d7db5606471698e858a5fc23a0f2885595) (follow-up pay rejected `#4`) |
| Adversarial & Tier 2 Checks (`verify-e2e.mjs`) | Verified | `20/20 passed`: `#2`, `#4`, `#7`, `#8`, `#11` (cross-path), `#13` (`MAX_PENDING_PROPOSALS`), freeze-blocks-approve |
| Automated Test Suites (`cargo` + `pnpm`) | Verified | `cargo test`: **20/20** · `@aegis/sdk`: **12/12** · `@aegis/gateway`: **3/3** · `@aegis/mcp-server`: **1/1** · `pnpm typecheck` & `pnpm build` (incl. `@aegis/web`): **0 errors** |
| Secret-Leak Audit | Verified | `0` leaks across `81` tracked files |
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

Built for **Stellar Hacks: Full Orbit**. Testnet software. Review and audit before any mainnet deployment.
