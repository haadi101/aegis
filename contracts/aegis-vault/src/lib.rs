#![no_std]

pub mod errors;
pub mod events;
pub mod types;

use soroban_sdk::{contract, contractimpl, token, Address, BytesN, Env, Vec};

pub use errors::AegisError;
pub use types::{
    AgentPolicy, DataKey, PaymentProposal, PaymentReceipt, ProposalStatus, Vault, BUMP_AMOUNT,
    BUMP_THRESHOLD, MAX_PENDING_PROPOSALS,
};

#[contract]
pub struct AegisVault;

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(BUMP_THRESHOLD, BUMP_AMOUNT);
}

fn load_vault(env: &Env, vault_id: u64) -> Result<Vault, AegisError> {
    let key = DataKey::Vault(vault_id);
    let vault: Vault = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(AegisError::VaultNotFound)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
    Ok(vault)
}

fn save_vault(env: &Env, vault: &Vault) {
    let key = DataKey::Vault(vault.id);
    env.storage().persistent().set(&key, vault);
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
}

fn load_policy(env: &Env, vault_id: u64, agent: &Address) -> Result<AgentPolicy, AegisError> {
    let key = DataKey::AgentPolicy(vault_id, agent.clone());
    let policy: AgentPolicy = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(AegisError::AgentNotRegistered)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
    Ok(policy)
}

fn save_policy(env: &Env, policy: &AgentPolicy) {
    let key = DataKey::AgentPolicy(policy.vault_id, policy.agent.clone());
    env.storage().persistent().set(&key, policy);
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
}

fn load_proposal(env: &Env, proposal_id: u64) -> Result<PaymentProposal, AegisError> {
    let key = DataKey::Proposal(proposal_id);
    let proposal: PaymentProposal = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(AegisError::ProposalNotFound)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
    Ok(proposal)
}

fn save_proposal(env: &Env, proposal: &PaymentProposal) {
    let key = DataKey::Proposal(proposal.id);
    env.storage().persistent().set(&key, proposal);
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
}

fn read_pending_count(env: &Env, vault_id: u64, agent: &Address) -> u32 {
    let key = DataKey::PendingProposalCount(vault_id, agent.clone());
    env.storage().persistent().get(&key).unwrap_or(0u32)
}

fn write_pending_count(env: &Env, vault_id: u64, agent: &Address, count: u32) {
    let key = DataKey::PendingProposalCount(vault_id, agent.clone());
    env.storage().persistent().set(&key, &count);
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
}

const MAX_ALLOWED_RECIPIENTS: u32 = 32;

fn validate_policy(
    now: u64,
    per_tx_cap: i128,
    window_cap: i128,
    window_seconds: u64,
    expires_at: u64,
    allowed_recipients_len: u32,
) -> Result<(), AegisError> {
    if per_tx_cap <= 0
        || window_cap < per_tx_cap
        || window_seconds == 0
        || expires_at <= now
        || allowed_recipients_len > MAX_ALLOWED_RECIPIENTS
    {
        return Err(AegisError::InvalidPolicy);
    }
    Ok(())
}

#[contractimpl]
impl AegisVault {
    pub fn init(env: Env, owner: Address, token: Address) -> u64 {
        owner.require_auth();

        let next_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextVaultId)
            .unwrap_or(1u64);
        let vault_id = next_id;
        env.storage()
            .instance()
            .set(&DataKey::NextVaultId, &(next_id + 1));
        bump_instance(&env);

        let now = env.ledger().timestamp();
        let vault = Vault {
            id: vault_id,
            owner: owner.clone(),
            token,
            balance: 0,
            frozen: false,
            created_at: now,
        };
        save_vault(&env, &vault);

        let owner_key = DataKey::OwnerVaults(owner);
        let mut owner_vaults: Vec<u64> = env
            .storage()
            .persistent()
            .get(&owner_key)
            .unwrap_or_else(|| Vec::new(&env));
        owner_vaults.push_back(vault_id);
        env.storage().persistent().set(&owner_key, &owner_vaults);
        env.storage()
            .persistent()
            .extend_ttl(&owner_key, BUMP_THRESHOLD, BUMP_AMOUNT);

        vault_id
    }

    pub fn deposit(
        env: Env,
        vault_id: u64,
        from: Address,
        amount: i128,
    ) -> Result<(), AegisError> {
        from.require_auth();

        if amount <= 0 {
            return Err(AegisError::InvalidAmount);
        }

        let mut vault = load_vault(&env, vault_id)?;
        let token_client = token::Client::new(&env, &vault.token);
        token_client.transfer(&from, &env.current_contract_address(), &amount);

        vault.balance = vault
            .balance
            .checked_add(amount)
            .ok_or(AegisError::InvalidAmount)?;
        save_vault(&env, &vault);
        bump_instance(&env);

        events::emit_deposit(&env, vault_id, &from, amount, vault.balance);
        Ok(())
    }

    /// Emergency withdraw works even when the vault is frozen.
    pub fn withdraw(
        env: Env,
        vault_id: u64,
        to: Address,
        amount: i128,
    ) -> Result<(), AegisError> {
        let mut vault = load_vault(&env, vault_id)?;
        vault.owner.require_auth();

        if amount <= 0 {
            return Err(AegisError::InvalidAmount);
        }
        if vault.balance < amount {
            return Err(AegisError::InsufficientBalance);
        }

        vault.balance -= amount;
        save_vault(&env, &vault);
        bump_instance(&env);

        let token_client = token::Client::new(&env, &vault.token);
        token_client.transfer(&env.current_contract_address(), &to, &amount);

        events::emit_withdraw(&env, vault_id, &to, amount, vault.balance);
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn register_agent(
        env: Env,
        vault_id: u64,
        agent: Address,
        per_tx_cap: i128,
        window_cap: i128,
        window_seconds: u64,
        allowed_recipients: Vec<Address>,
        expires_at: u64,
    ) -> Result<(), AegisError> {
        let vault = load_vault(&env, vault_id)?;
        vault.owner.require_auth();

        let now = env.ledger().timestamp();
        validate_policy(
            now,
            per_tx_cap,
            window_cap,
            window_seconds,
            expires_at,
            allowed_recipients.len(),
        )?;

        let existing = load_policy(&env, vault_id, &agent).ok();
        let (window_start, window_spent, total_spent, tx_count) = match existing {
            Some(prev) => {
                if now >= prev.window_start.saturating_add(prev.window_seconds) {
                    (now, 0, prev.total_spent, prev.tx_count)
                } else {
                    (
                        prev.window_start,
                        prev.window_spent,
                        prev.total_spent,
                        prev.tx_count,
                    )
                }
            }
            None => (now, 0, 0, 0),
        };

        let policy = AgentPolicy {
            vault_id,
            agent: agent.clone(),
            per_tx_cap,
            window_cap,
            window_seconds,
            window_start,
            window_spent,
            allowed_recipients,
            expires_at,
            revoked: false,
            total_spent,
            tx_count,
        };
        save_policy(&env, &policy);
        bump_instance(&env);

        events::emit_policy_updated(
            &env,
            vault_id,
            &agent,
            per_tx_cap,
            window_cap,
            window_seconds,
            expires_at,
        );
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_policy(
        env: Env,
        vault_id: u64,
        agent: Address,
        per_tx_cap: i128,
        window_cap: i128,
        window_seconds: u64,
        allowed_recipients: Vec<Address>,
        expires_at: u64,
    ) -> Result<(), AegisError> {
        let vault = load_vault(&env, vault_id)?;
        vault.owner.require_auth();

        let mut policy = load_policy(&env, vault_id, &agent)?;
        let now = env.ledger().timestamp();
        validate_policy(
            now,
            per_tx_cap,
            window_cap,
            window_seconds,
            expires_at,
            allowed_recipients.len(),
        )?;

        // Reset rolling window only if the previous window has elapsed.
        if now >= policy.window_start.saturating_add(policy.window_seconds) {
            policy.window_start = now;
            policy.window_spent = 0;
        }

        policy.per_tx_cap = per_tx_cap;
        policy.window_cap = window_cap;
        policy.window_seconds = window_seconds;
        policy.allowed_recipients = allowed_recipients;
        policy.expires_at = expires_at;
        policy.revoked = false;

        save_policy(&env, &policy);
        bump_instance(&env);

        events::emit_policy_updated(
            &env,
            vault_id,
            &agent,
            per_tx_cap,
            window_cap,
            window_seconds,
            expires_at,
        );
        Ok(())
    }

    pub fn revoke_agent(env: Env, vault_id: u64, agent: Address) -> Result<(), AegisError> {
        let vault = load_vault(&env, vault_id)?;
        vault.owner.require_auth();

        let mut policy = load_policy(&env, vault_id, &agent)?;
        policy.revoked = true;
        save_policy(&env, &policy);
        bump_instance(&env);

        let now = env.ledger().timestamp();
        events::emit_revoked(&env, vault_id, &agent, now);
        Ok(())
    }

    pub fn set_frozen(env: Env, vault_id: u64, frozen: bool) -> Result<(), AegisError> {
        let mut vault = load_vault(&env, vault_id)?;
        vault.owner.require_auth();

        vault.frozen = frozen;
        save_vault(&env, &vault);
        bump_instance(&env);

        events::emit_frozen(&env, vault_id, frozen);
        Ok(())
    }

    pub fn agent_pay(
        env: Env,
        vault_id: u64,
        agent: Address,
        recipient: Address,
        amount: i128,
        task_hash: BytesN<32>,
    ) -> Result<PaymentReceipt, AegisError> {
        agent.require_auth();

        // 1. Vault exists
        let mut vault = load_vault(&env, vault_id)?;
        // 2. Not frozen
        if vault.frozen {
            return Err(AegisError::VaultFrozen);
        }
        // 3. Agent policy exists
        let mut policy = load_policy(&env, vault_id, &agent)?;
        // 4. Not revoked
        if policy.revoked {
            return Err(AegisError::AgentRevoked);
        }
        // 5. Session not expired
        let now = env.ledger().timestamp();
        if now > policy.expires_at {
            return Err(AegisError::SessionExpired);
        }
        // 6. Positive amount
        if amount <= 0 {
            return Err(AegisError::InvalidAmount);
        }
        // 7. Per-tx cap
        if amount > policy.per_tx_cap {
            return Err(AegisError::PerTxCapExceeded);
        }
        // 8. Disallow self-payment (would permanently lock funds in contract) & enforce whitelist
        if recipient == env.current_contract_address() {
            return Err(AegisError::RecipientNotAllowed);
        }
        if !policy.allowed_recipients.is_empty() && !policy.allowed_recipients.contains(&recipient)
        {
            return Err(AegisError::RecipientNotAllowed);
        }
        // 9. Replay protection
        let receipt_key = DataKey::Receipt(vault_id, task_hash.clone());
        if env.storage().persistent().has(&receipt_key) {
            return Err(AegisError::TaskHashReplayed);
        }
        // 10. Rolling window cap
        if now >= policy.window_start.saturating_add(policy.window_seconds) {
            policy.window_start = now;
            policy.window_spent = 0;
        }
        let next_window_spent = policy
            .window_spent
            .checked_add(amount)
            .ok_or(AegisError::WindowCapExceeded)?;
        if next_window_spent > policy.window_cap {
            return Err(AegisError::WindowCapExceeded);
        }
        // 11. Vault balance
        if vault.balance < amount {
            return Err(AegisError::InsufficientBalance);
        }

        // Effects
        vault.balance -= amount;
        policy.window_spent = next_window_spent;
        policy.total_spent = policy
            .total_spent
            .checked_add(amount)
            .ok_or(AegisError::InvalidAmount)?;
        policy.tx_count = policy.tx_count.saturating_add(1);

        let receipt = PaymentReceipt {
            vault_id,
            agent: agent.clone(),
            recipient: recipient.clone(),
            token: vault.token.clone(),
            amount,
            task_hash,
            timestamp: now,
        };

        save_vault(&env, &vault);
        save_policy(&env, &policy);
        env.storage().persistent().set(&receipt_key, &receipt);
        env.storage()
            .persistent()
            .extend_ttl(&receipt_key, BUMP_THRESHOLD, BUMP_AMOUNT);
        bump_instance(&env);

        // Interaction
        let token_client = token::Client::new(&env, &vault.token);
        token_client.transfer(&env.current_contract_address(), &recipient, &amount);

        events::emit_agent_pay(&env, vault_id, &agent, &receipt);
        Ok(receipt)
    }

    /// Tier 2 Escalation: queue an on-chain payment proposal requiring explicit owner co-sign.
    /// Zero funds move until `approve_payment` is called by `vault.owner`.
    pub fn propose_payment(
        env: Env,
        vault_id: u64,
        agent: Address,
        recipient: Address,
        amount: i128,
        task_hash: BytesN<32>,
    ) -> Result<PaymentProposal, AegisError> {
        agent.require_auth();

        // 1. Vault exists & not frozen
        let vault = load_vault(&env, vault_id)?;
        if vault.frozen {
            return Err(AegisError::VaultFrozen);
        }
        // 2. Agent policy exists, not revoked, not expired
        let policy = load_policy(&env, vault_id, &agent)?;
        if policy.revoked {
            return Err(AegisError::AgentRevoked);
        }
        let now = env.ledger().timestamp();
        if now > policy.expires_at {
            return Err(AegisError::SessionExpired);
        }
        // 3. Valid amount
        if amount <= 0 {
            return Err(AegisError::InvalidAmount);
        }
        // 4. Disallow self-payment & enforce whitelist
        if recipient == env.current_contract_address() {
            return Err(AegisError::RecipientNotAllowed);
        }
        if !policy.allowed_recipients.is_empty() && !policy.allowed_recipients.contains(&recipient)
        {
            return Err(AegisError::RecipientNotAllowed);
        }
        // 5. Strict cross-path task_hash uniqueness (no settled receipt and no active pending proposal)
        let receipt_key = DataKey::Receipt(vault_id, task_hash.clone());
        let pending_hash_key = DataKey::PendingTaskHash(vault_id, task_hash.clone());
        if env.storage().persistent().has(&receipt_key)
            || env.storage().persistent().has(&pending_hash_key)
        {
            return Err(AegisError::TaskHashReplayed);
        }
        // 6. Anti-spam pending proposal limit per (vault_id, agent)
        let pending_count = read_pending_count(&env, vault_id, &agent);
        if pending_count >= MAX_PENDING_PROPOSALS {
            return Err(AegisError::TooManyPendingProposals);
        }
        // 7. Vault balance check
        if vault.balance < amount {
            return Err(AegisError::InsufficientBalance);
        }

        let next_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextProposalId)
            .unwrap_or(1u64);
        env.storage()
            .instance()
            .set(&DataKey::NextProposalId, &(next_id + 1));

        let proposal = PaymentProposal {
            id: next_id,
            vault_id,
            agent: agent.clone(),
            recipient,
            token: vault.token,
            amount,
            task_hash,
            status: ProposalStatus::Pending,
            created_at: now,
            resolved_at: 0,
        };

        save_proposal(&env, &proposal);
        env.storage()
            .persistent()
            .set(&pending_hash_key, &proposal.id);
        env.storage()
            .persistent()
            .extend_ttl(&pending_hash_key, BUMP_THRESHOLD, BUMP_AMOUNT);
        write_pending_count(&env, vault_id, &agent, pending_count.saturating_add(1));

        let vp_key = DataKey::VaultProposals(vault_id);
        let mut vault_proposals: Vec<u64> = env
            .storage()
            .persistent()
            .get(&vp_key)
            .unwrap_or_else(|| Vec::new(&env));
        vault_proposals.push_back(proposal.id);
        env.storage().persistent().set(&vp_key, &vault_proposals);
        env.storage()
            .persistent()
            .extend_ttl(&vp_key, BUMP_THRESHOLD, BUMP_AMOUNT);
        bump_instance(&env);

        events::emit_proposal_created(&env, vault_id, &agent, &proposal);
        Ok(proposal)
    }

    /// Owner approves and settles a pending proposal.
    /// Intentionally overrides `per_tx_cap` and `window_cap` via explicit `vault.owner.require_auth()`
    /// while re-checking frozen, revoked, expired, whitelist, self-payment, replay, and balance invariants.
    /// Leaves `policy.window_spent` untouched for autonomous Tier 1 caps; increments `total_spent` and `tx_count`.
    pub fn approve_payment(
        env: Env,
        vault_id: u64,
        proposal_id: u64,
    ) -> Result<PaymentReceipt, AegisError> {
        let mut vault = load_vault(&env, vault_id)?;
        vault.owner.require_auth();

        let mut proposal = load_proposal(&env, proposal_id)?;
        if proposal.vault_id != vault_id {
            return Err(AegisError::ProposalNotFound);
        }
        if proposal.status != ProposalStatus::Pending {
            return Err(AegisError::ProposalNotPending);
        }

        // Re-check ALL safety invariants at approval time
        if vault.frozen {
            return Err(AegisError::VaultFrozen);
        }
        let mut policy = load_policy(&env, vault_id, &proposal.agent)?;
        if policy.revoked {
            return Err(AegisError::AgentRevoked);
        }
        let now = env.ledger().timestamp();
        if now > policy.expires_at {
            return Err(AegisError::SessionExpired);
        }
        if proposal.amount <= 0 {
            return Err(AegisError::InvalidAmount);
        }
        if proposal.recipient == env.current_contract_address() {
            return Err(AegisError::RecipientNotAllowed);
        }
        if !policy.allowed_recipients.is_empty()
            && !policy.allowed_recipients.contains(&proposal.recipient)
        {
            return Err(AegisError::RecipientNotAllowed);
        }
        let receipt_key = DataKey::Receipt(vault_id, proposal.task_hash.clone());
        if env.storage().persistent().has(&receipt_key) {
            return Err(AegisError::TaskHashReplayed);
        }
        if vault.balance < proposal.amount {
            return Err(AegisError::InsufficientBalance);
        }

        // Effects
        vault.balance -= proposal.amount;
        policy.total_spent = policy
            .total_spent
            .checked_add(proposal.amount)
            .ok_or(AegisError::InvalidAmount)?;
        policy.tx_count = policy.tx_count.saturating_add(1);

        proposal.status = ProposalStatus::Approved;
        proposal.resolved_at = now;

        let receipt = PaymentReceipt {
            vault_id,
            agent: proposal.agent.clone(),
            recipient: proposal.recipient.clone(),
            token: vault.token.clone(),
            amount: proposal.amount,
            task_hash: proposal.task_hash.clone(),
            timestamp: now,
        };

        save_vault(&env, &vault);
        save_policy(&env, &policy);
        save_proposal(&env, &proposal);
        env.storage().persistent().set(&receipt_key, &receipt);
        env.storage()
            .persistent()
            .extend_ttl(&receipt_key, BUMP_THRESHOLD, BUMP_AMOUNT);

        let pending_hash_key = DataKey::PendingTaskHash(vault_id, proposal.task_hash.clone());
        env.storage().persistent().remove(&pending_hash_key);
        let pending_count = read_pending_count(&env, vault_id, &proposal.agent);
        write_pending_count(
            &env,
            vault_id,
            &proposal.agent,
            pending_count.saturating_sub(1),
        );
        bump_instance(&env);

        // Interaction
        let token_client = token::Client::new(&env, &vault.token);
        token_client.transfer(
            &env.current_contract_address(),
            &proposal.recipient,
            &proposal.amount,
        );

        events::emit_proposal_approved(&env, vault_id, &proposal.agent, &receipt);
        Ok(receipt)
    }

    /// Owner rejects a pending proposal. Zero funds move and pending count decrements.
    pub fn reject_payment(env: Env, vault_id: u64, proposal_id: u64) -> Result<(), AegisError> {
        let vault = load_vault(&env, vault_id)?;
        vault.owner.require_auth();

        let mut proposal = load_proposal(&env, proposal_id)?;
        if proposal.vault_id != vault_id {
            return Err(AegisError::ProposalNotFound);
        }
        if proposal.status != ProposalStatus::Pending {
            return Err(AegisError::ProposalNotPending);
        }

        let now = env.ledger().timestamp();
        proposal.status = ProposalStatus::Rejected;
        proposal.resolved_at = now;
        save_proposal(&env, &proposal);

        let pending_hash_key = DataKey::PendingTaskHash(vault_id, proposal.task_hash.clone());
        env.storage().persistent().remove(&pending_hash_key);
        let pending_count = read_pending_count(&env, vault_id, &proposal.agent);
        write_pending_count(
            &env,
            vault_id,
            &proposal.agent,
            pending_count.saturating_sub(1),
        );
        bump_instance(&env);

        events::emit_proposal_rejected(&env, vault_id, proposal_id, &proposal.agent);
        Ok(())
    }

    pub fn get_proposal(env: Env, proposal_id: u64) -> Option<PaymentProposal> {
        let key = DataKey::Proposal(proposal_id);
        let proposal: Option<PaymentProposal> = env.storage().persistent().get(&key);
        if proposal.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
        }
        proposal
    }

    pub fn get_vault_proposals(env: Env, vault_id: u64) -> Vec<u64> {
        let key = DataKey::VaultProposals(vault_id);
        let list: Option<Vec<u64>> = env.storage().persistent().get(&key);
        if let Some(proposals) = list {
            env.storage()
                .persistent()
                .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
            proposals
        } else {
            Vec::new(&env)
        }
    }

    pub fn get_pending_proposal_count(env: Env, vault_id: u64, agent: Address) -> u32 {
        read_pending_count(&env, vault_id, &agent)
    }

    pub fn get_vault(env: Env, vault_id: u64) -> Result<Vault, AegisError> {
        load_vault(&env, vault_id)
    }

    pub fn get_agent_policy(
        env: Env,
        vault_id: u64,
        agent: Address,
    ) -> Result<AgentPolicy, AegisError> {
        load_policy(&env, vault_id, &agent)
    }

    pub fn get_receipt(env: Env, vault_id: u64, task_hash: BytesN<32>) -> Option<PaymentReceipt> {
        let key = DataKey::Receipt(vault_id, task_hash);
        let receipt: Option<PaymentReceipt> = env.storage().persistent().get(&key);
        if receipt.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
        }
        receipt
    }

    pub fn get_owner_vaults(env: Env, owner: Address) -> Vec<u64> {
        let key = DataKey::OwnerVaults(owner);
        let vaults: Option<Vec<u64>> = env.storage().persistent().get(&key);
        if let Some(list) = vaults {
            env.storage()
                .persistent()
                .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
            list
        } else {
            Vec::new(&env)
        }
    }
}

#[cfg(test)]
mod test;
