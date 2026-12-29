# AGENTS.md: Engineering Guide for Aegis

Canonical reference for contributors and AI agents working in this monorepo.

## Source of Truth
- **Contract & HTTP 402 Protocol Spec:** [docs/CONTRACT_SPEC.md](docs/CONTRACT_SPEC.md)
- **Testnet Deployment Manifest (no secrets):** `deployments/testnet.json`
- **Public Contract ID (Testnet):** [`CDCN26SRUI2INMXKYCG2PYB3V6WINLGTEEXKJBMAEWELGYXQ7ZMHPQO3`](https://stellar.expert/explorer/testnet/contract/CDCN26SRUI2INMXKYCG2PYB3V6WINLGTEEXKJBMAEWELGYXQ7ZMHPQO3)
- **Live Demo URL:** [https://aegis-stellar-olive.vercel.app](https://aegis-stellar-olive.vercel.app)
- **Verified QA Test Counts:** `cargo test` 20/20 · `@aegis/sdk` 12/12 · `@aegis/gateway` 3/3 · `@aegis/mcp-server` 1/1 · `scripts/verify-e2e.mjs` 20/20 (live Testnet v3)

## Repository Map
| Path | Purpose |
|------|---------|
| `contracts/aegis-vault/` | Soroban smart contract (`soroban-sdk = "22"`): multi-vault custody, policy checks, receipts |
| `packages/sdk/` | `@aegis/sdk`: TypeScript client wrapping contract invocations & `aegis-x402-v1` HTTP 402 flow |
| `packages/mcp-server/` | `@aegis/mcp-server`: Model Context Protocol stdio server exposing Aegis agent tools |
| `apps/gateway/` | `@aegis/gateway`: HTTP 402 gateway serving paid endpoints & verifying Soroban RPC receipts |
| `apps/web/` | `@aegis/web`: Interactive Vault & Agent Control Dashboard (Defense Scoreboard, Custom Attack Console, x402 runner) |
| `deployments/testnet.json` | Verified Stellar Testnet deployment metadata (contract ID, token SAC, RPC, deploy tx) |
| `scripts/verify-e2e.mjs` | Live Stellar Testnet E2E verification, adversarial error checks, and git secret-leak scanner |
| `docs/CONTRACT_SPEC.md` | Canonical ABI, error codes, event formats, storage rules, and HTTP 402 headers |

## Exact Commands
```bash
# Dependencies
pnpm install

# Smart contract (Rust / Soroban)
cargo test --workspace
stellar contract build

# TypeScript workspace
pnpm typecheck
pnpm build
pnpm test

# Local dev servers
pnpm dev:gateway
pnpm dev:web
pnpm dev:mcp

# End-to-end live Testnet verification & secret audit
node scripts/verify-e2e.mjs
node scripts/verify-e2e.mjs --secret-scan-only
```

## Key Engineering Invariants
1. **Contract Error Codes (`#[repr(u32)]`)**: Must match `docs/CONTRACT_SPEC.md` (`1`-`15`):
   `1 VaultNotFound`, `2 VaultFrozen`, `3 AgentNotRegistered`, `4 AgentRevoked`, `5 SessionExpired`, `6 InvalidAmount`, `7 PerTxCapExceeded`, `8 RecipientNotAllowed`, `9 WindowCapExceeded`, `10 InsufficientBalance`, `11 TaskHashReplayed`, `12 InvalidPolicy`, `13 TooManyPendingProposals`, `14 ProposalNotFound`, `15 ProposalNotPending`.
2. **Deterministic `agent_pay` Validation Order**:
   `VaultNotFound` → `VaultFrozen` → `AgentNotRegistered` → `AgentRevoked` → `SessionExpired` → `InvalidAmount` → `PerTxCapExceeded` → `RecipientNotAllowed` → `TaskHashReplayed` → `WindowCapExceeded` → `InsufficientBalance`.
3. **Kill Switch vs. Emergency Escape Hatch**:
   - `vault.frozen == true` MUST block `agent_pay` with `VaultFrozen` (`#2`).
   - `withdraw()` MUST continue to work when `vault.frozen == true` (owner-only auth).
4. **Rolling Window Semantics**:
   - On `agent_pay`, if `now >= policy.window_start + policy.window_seconds`, reset `window_start = now` and `window_spent = 0` before checking `window_spent + amount <= window_cap`.
   - `update_policy` preserves `window_start`, `window_spent`, `total_spent`, `tx_count` (resetting the window if expired) and sets `revoked = false`.
5. **Storage & TTLs**:
   - `persistent()` storage for vaults, agent policies, receipts, and owner vault lists with `BUMP_THRESHOLD = 17280` and `BUMP_AMOUNT = 518400` ledgers.
   - `instance()` storage for `NextVaultId` (starting at `1`).
6. **HTTP 402 (`aegis-x402-v1`) Verification**:
   - Challenge uses stateless HMAC-SHA256 (`AEGIS_CHALLENGE_SECRET` or CSPRNG `crypto.randomBytes(32)` per-runtime fallback). No `?recipient=` query override; always bills `AEGIS_MERCHANT_ADDRESS`.
   - Gateway validates challenge signature/expiry/endpoint/taskHash/recipient/contractId, checks replay guard (per-instance in-memory on Vercel serverless; on-chain `TaskHashReplayed #11` prevents double-settlement permanently), calls `getTransaction(txHash)` (`SUCCESS`), verifies the emitted Aegis `agent_pay` OR `proposal_approved` `ContractEvent`, and simulates read-only `get_receipt(vault_id, task_hash)` verifying `recipient`, `token`, `amount >= requiredAmount`, and `task_hash`.
   - Retry headers: `X-Aegis-Tx-Hash`, `X-Aegis-Vault-Id`, `X-Aegis-Task-Hash`, `X-Aegis-Challenge`.
7. **Secrets & Evidence Discipline**:
   - Never commit `.env`, `.stellar/`, private keys, or Stellar secret keys (`S[A-Z2-7]{55}`).
   - Agents and MCP configs must only receive delegated agent keys, never owner keys.
   - Never invent contract IDs, transaction hashes, deployment URLs, or test counts; always verify on-chain / from command output.
   - Stellar Testnet explorer URL format: `https://stellar.expert/explorer/testnet/tx/<hash>`.
