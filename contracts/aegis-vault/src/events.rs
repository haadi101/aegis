use soroban_sdk::{symbol_short, Address, Env, Symbol};

use crate::types::{PaymentProposal, PaymentReceipt};

pub fn emit_deposit(env: &Env, vault_id: u64, from: &Address, amount: i128, new_balance: i128) {
    env.events().publish(
        (symbol_short!("deposit"), vault_id),
        (from.clone(), amount, new_balance),
    );
}

pub fn emit_withdraw(env: &Env, vault_id: u64, to: &Address, amount: i128, new_balance: i128) {
    env.events().publish(
        (symbol_short!("withdraw"), vault_id),
        (to.clone(), amount, new_balance),
    );
}

pub fn emit_policy_updated(
    env: &Env,
    vault_id: u64,
    agent: &Address,
    per_tx_cap: i128,
    window_cap: i128,
    window_seconds: u64,
    expires_at: u64,
) {
    env.events().publish(
        (symbol_short!("pol_upd"), vault_id, agent.clone()),
        (per_tx_cap, window_cap, window_seconds, expires_at),
    );
}

pub fn emit_revoked(env: &Env, vault_id: u64, agent: &Address, now: u64) {
    env.events()
        .publish((symbol_short!("revoked"), vault_id, agent.clone()), now);
}

pub fn emit_frozen(env: &Env, vault_id: u64, frozen: bool) {
    env.events()
        .publish((symbol_short!("frozen"), vault_id), frozen);
}

pub fn emit_agent_pay(env: &Env, vault_id: u64, agent: &Address, receipt: &PaymentReceipt) {
    env.events().publish(
        (symbol_short!("agent_pay"), vault_id, agent.clone()),
        receipt.clone(),
    );
}

pub fn emit_proposal_created(
    env: &Env,
    vault_id: u64,
    agent: &Address,
    proposal: &PaymentProposal,
) {
    env.events().publish(
        (Symbol::new(env, "proposal_created"), vault_id, agent.clone()),
        proposal.clone(),
    );
}

pub fn emit_proposal_approved(env: &Env, vault_id: u64, agent: &Address, receipt: &PaymentReceipt) {
    env.events().publish(
        (Symbol::new(env, "proposal_approved"), vault_id, agent.clone()),
        receipt.clone(),
    );
}

pub fn emit_proposal_rejected(env: &Env, vault_id: u64, proposal_id: u64, agent: &Address) {
    env.events().publish(
        (Symbol::new(env, "proposal_rejected"), vault_id, agent.clone()),
        proposal_id,
    );
}
