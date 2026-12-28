# Aegis Contract & HTTP 402 Protocol Specification

Canonical shared interface for **Aegis** (`contracts/aegis-vault`, `packages/sdk`, `apps/gateway`, `packages/mcp-server`, `apps/web`).

## 1. Network & Addresses (Stellar Testnet)
- **Network Passphrase**: `Test SDF Network ; September 2015`
- **Soroban RPC**: `https://soroban-testnet.stellar.org`
- **Horizon**: `https://horizon-testnet.stellar.org`
- **Friendbot**: `https://friendbot.stellar.org`
- **Testnet Native XLM SAC**: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` (verify via `stellar contract id asset --asset native --network testnet`)
- **Stellar Expert Base URL**: `https://stellar.expert/explorer/testnet`
- **Deployment manifest**: `deployments/testnet.json` (committed by `contract-dev` with NO secret keys)

## 2. Soroban Smart Contract (`contracts/aegis-vault`)
Multi-vault contract deployed once to Stellar Testnet. Uses `soroban-sdk = "22"`.

### Data Types (`#[contracttype]`)
```rust
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Vault {
    pub id: u64,
    pub owner: Address,
    pub token: Address,
    pub balance: i128,
    pub frozen: bool,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentPolicy {
    pub vault_id: u64,
    pub agent: Address,
    pub per_tx_cap: i128,
    pub window_cap: i128,
    pub window_seconds: u64,
    pub window_start: u64,
    pub window_spent: i128,
    pub allowed_recipients: Vec<Address>, // empty = allow any recipient
    pub expires_at: u64,                  // ledger timestamp in seconds
    pub revoked: bool,
    pub total_spent: i128,
    pub tx_count: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentReceipt {
    pub vault_id: u64,
    pub agent: Address,
    pub recipient: Address,
    pub token: Address,
    pub amount: i128,
    pub task_hash: BytesN<32>,
    pub timestamp: u64,
}
```

### Error Codes (`#[contracterror]`, `u32`, `#[repr(u32)]`)
| Code | Variant | Meaning |
|------|---------|---------|
| 1 | `VaultNotFound` | Vault ID does not exist |
| 2 | `VaultFrozen` | Vault is frozen by owner kill switch |
| 3 | `AgentNotRegistered` | Agent has no policy on this vault |
| 4 | `AgentRevoked` | Agent policy has been permanently revoked |
| 5 | `SessionExpired` | `env.ledger().timestamp() > policy.expires_at` |
| 6 | `InvalidAmount` | Amount must be > 0 |
| 7 | `PerTxCapExceeded` | Amount exceeds `policy.per_tx_cap` |
| 8 | `RecipientNotAllowed` | Recipient not in non-empty `allowed_recipients` |
| 9 | `WindowCapExceeded` | Rolling window spend would exceed `policy.window_cap` |
| 10 | `InsufficientBalance` | Vault balance < amount |
| 11 | `TaskHashReplayed` | `task_hash` already has a receipt on this vault |
| 12 | `InvalidPolicy` | Invalid policy params (`per_tx_cap <= 0`, `window_cap < per_tx_cap`, `window_seconds == 0`, or `expires_at <= now`) |

### Public Functions
1. `init(env: Env, owner: Address, token: Address) -> u64`
   - Calls `owner.require_auth()`.
   - Allocates monotonically increasing `vault_id` (starting at `1`).
   - Stores `Vault` and appends `vault_id` to owner's vault list.
   - Returns `vault_id`.
2. `deposit(env: Env, vault_id: u64, from: Address, amount: i128)`
   - Calls `from.require_auth()`. Requires `amount > 0` (`InvalidAmount`).
   - Transfers `amount` of `vault.token` from `from` to `env.current_contract_address()`.
   - Increments `vault.balance`. Emits event `("deposit", vault_id)` with `(from, amount, new_balance)`.
3. `withdraw(env: Env, vault_id: u64, to: Address, amount: i128)`
   - Calls `vault.owner.require_auth()`. Works **even when frozen** (emergency withdraw!).
   - Requires `amount > 0` and `vault.balance >= amount`.
   - Decrements `vault.balance` and transfers `amount` of `vault.token` to `to`.
   - Emits event `("withdraw", vault_id)` with `(to, amount, new_balance)`.
4. `register_agent(env: Env, vault_id: u64, agent: Address, per_tx_cap: i128, window_cap: i128, window_seconds: u64, allowed_recipients: Vec<Address>, expires_at: u64)`
   - Calls `vault.owner.require_auth()`.
   - Validates policy (`per_tx_cap > 0`, `window_cap >= per_tx_cap`, `window_seconds > 0`, `expires_at > now`).
   - Writes `AgentPolicy` with `window_start = now`, `window_spent = 0`, `revoked = false`, `total_spent = 0`, `tx_count = 0`.
   - Emits event `("pol_upd", vault_id, agent)` with `(per_tx_cap, window_cap, window_seconds, expires_at)`.
5. `update_policy(env: Env, vault_id: u64, agent: Address, per_tx_cap: i128, window_cap: i128, window_seconds: u64, allowed_recipients: Vec<Address>, expires_at: u64)`
   - Calls `vault.owner.require_auth()`. Requires agent policy exists (`AgentNotRegistered`).
   - Validates policy; preserves `window_start`, `window_spent`, `total_spent`, `tx_count` (resets window if expired), sets `revoked = false` so owner can also re-enable or update caps.
   - Emits event `("pol_upd", vault_id, agent)` with `(per_tx_cap, window_cap, window_seconds, expires_at)`.
6. `revoke_agent(env: Env, vault_id: u64, agent: Address)`
   - Calls `vault.owner.require_auth()`. Requires agent policy exists.
   - Sets `policy.revoked = true`.
   - Emits event `("revoked", vault_id, agent)` with `now`.
7. `set_frozen(env: Env, vault_id: u64, frozen: bool)`
   - Calls `vault.owner.require_auth()`.
   - Sets `vault.frozen = frozen`.
   - Emits event `("frozen", vault_id)` with `frozen`.
8. `agent_pay(env: Env, vault_id: u64, agent: Address, recipient: Address, amount: i128, task_hash: BytesN<32>) -> PaymentReceipt`
   - Calls `agent.require_auth()`.
   - Checks in order:
     1. Vault exists (`VaultNotFound`)
     2. `!vault.frozen` (`VaultFrozen`)
     3. Agent policy exists (`AgentNotRegistered`)
     4. `!policy.revoked` (`AgentRevoked`)
     5. `now <= policy.expires_at` (`SessionExpired`)
     6. `amount > 0` (`InvalidAmount`)
     7. `amount <= policy.per_tx_cap` (`PerTxCapExceeded`)
     8. If `allowed_recipients.len() > 0`, contains `recipient` (`RecipientNotAllowed`)
     9. Receipt for `(vault_id, task_hash)` does not exist (`TaskHashReplayed`)
     10. Rolling window: if `now >= policy.window_start + policy.window_seconds`, reset `window_start = now`, `window_spent = 0`. Check `policy.window_spent + amount <= policy.window_cap` (`WindowCapExceeded`).
     11. `vault.balance >= amount` (`InsufficientBalance`)
   - Updates `vault.balance -= amount`, `policy.window_spent += amount`, `policy.total_spent += amount`, `policy.tx_count += 1`.
   - Stores `PaymentReceipt` under `(vault_id, task_hash)`.
   - Transfers `amount` of `vault.token` from contract to `recipient`.
   - Emits event `("agent_pay", vault_id, agent)` with `receipt`.
   - Returns `receipt`.
9. `get_vault(env: Env, vault_id: u64) -> Vault`
10. `get_agent_policy(env: Env, vault_id: u64, agent: Address) -> AgentPolicy`
11. `get_receipt(env: Env, vault_id: u64, task_hash: BytesN<32>) -> Option<PaymentReceipt>`
12. `get_owner_vaults(env: Env, owner: Address) -> Vec<u64>`

### Storage
Use `persistent()` storage with TTL extensions on write/read (`BUMP_THRESHOLD = 17280`, `BUMP_AMOUNT = 518400` ledgers ≈ 30 days) and `instance()` storage for the vault counter (`NextVaultId`).

## 3. HTTP 402 Protocol (`aegis-x402-v1`)
### Paid Endpoints
| Endpoint | Price (XLM) | Price (stroops) | Description |
|----------|-------------|-----------------|-------------|
| `/api/paid/stellar-brief` | `1.5` | `15000000` | Live Stellar network telemetry brief (latest ledger, fee stats, protocol version) |
| `/api/paid/contract-risk` | `2.0` | `20000000` | On-chain Soroban contract inspection & policy risk analysis |
| `/api/paid/market-pulse` | `1.0` | `10000000` | Live XLM/USDC orderbook & liquidity snapshot from Horizon |

### 402 Challenge Response JSON
```json
{
  "error": "Payment Required",
  "protocol": "aegis-x402-v1",
  "network": "testnet",
  "contractId": "C...",
  "token": "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  "assetSymbol": "XLM",
  "recipient": "G...",
  "amount": "15000000",
  "amountFormatted": "1.5 XLM",
  "taskHash": "<64-char hex sha256>",
  "endpoint": "/api/paid/stellar-brief",
  "expiresAt": 1735430000,
  "challengeToken": "<HMAC-SHA256 signed base64url payload>"
}
```
### Retry Request Headers
- `X-Aegis-Tx-Hash`: Stellar Testnet tx hash of the `agent_pay` invocation
- `X-Aegis-Vault-Id`: numeric vault ID (string)
- `X-Aegis-Task-Hash`: 64-char lowercase hex matching the challenge `taskHash`
- `X-Aegis-Challenge`: `challengeToken` returned in the 402 challenge

### Gateway Verification Rules
1. Validate `challengeToken` signature and expiry (stateless HMAC-SHA256 using `AEGIS_CHALLENGE_SECRET` or ephemeral dev secret), and verify `taskHash` + `endpoint` match.
2. Check replay guard (in-memory set of redeemed `(vaultId, taskHash)` and `txHash`).
3. Query Stellar Testnet Soroban RPC `getTransaction(txHash)`: must exist and have `status === "SUCCESS"`.
4. Simulate read-only `get_receipt(vaultId, taskHash)` against `contractId` on Stellar Testnet Soroban RPC: must return `Some(PaymentReceipt)` where:
   - `receipt.recipient === expectedRecipient`
   - `receipt.token === expectedToken`
   - `BigInt(receipt.amount) >= BigInt(requiredAmount)`
   - `receipt.task_hash === taskHash`
5. Mark `(vaultId, taskHash)` and `txHash` as redeemed and return HTTP `200 OK` with live payload + `verification` proof metadata.
