#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{Client as TokenClient, StellarAssetClient},
    vec, Address, BytesN, Env, IntoVal,
};

use crate::{AegisError, AegisVault, AegisVaultClient};

const XLM: i128 = 10_000_000;

struct TestFixture<'a> {
    env: Env,
    client: AegisVaultClient<'a>,
    token_id: Address,
    token_client: TokenClient<'a>,
    owner: Address,
    agent: Address,
    recipient: Address,
    other_recipient: Address,
    outsider: Address,
}

fn setup() -> TestFixture<'static> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000;
        li.sequence_number = 100_000;
    });

    let token_admin = Address::generate(&env);
    let token_contract = env.register_stellar_asset_contract_v2(token_admin);
    let token_id = token_contract.address();
    let sac = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    let owner = Address::generate(&env);
    let agent = Address::generate(&env);
    let recipient = Address::generate(&env);
    let other_recipient = Address::generate(&env);
    let outsider = Address::generate(&env);

    sac.mint(&owner, &(100 * XLM));

    let contract_id = env.register(AegisVault, ());
    let client = AegisVaultClient::new(&env, &contract_id);

    TestFixture {
        env,
        client,
        token_id,
        token_client,
        owner,
        agent,
        recipient,
        other_recipient,
        outsider,
    }
}

fn task_hash(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

fn init_funded_vault(f: &TestFixture, deposit_amount: i128) -> u64 {
    let vault_id = f.client.init(&f.owner, &f.token_id);
    if deposit_amount > 0 {
        f.client.deposit(&vault_id, &f.owner, &deposit_amount);
    }
    vault_id
}

#[test]
fn test_happy_path_full_lifecycle() {
    let f = setup();
    let now = f.env.ledger().timestamp();

    let v1 = init_funded_vault(&f, 10 * XLM);
    let v2 = f.client.init(&f.owner, &f.token_id);
    assert_eq!(v1, 1);
    assert_eq!(v2, 2);

    let owner_vaults = f.client.get_owner_vaults(&f.owner);
    assert_eq!(owner_vaults, vec![&f.env, 1u64, 2u64]);

    let vault = f.client.get_vault(&v1);
    assert_eq!(vault.owner, f.owner);
    assert_eq!(vault.token, f.token_id);
    assert_eq!(vault.balance, 10 * XLM);
    assert!(!vault.frozen);
    assert_eq!(vault.created_at, now);

    // Contract holds deposited tokens
    assert_eq!(f.token_client.balance(&f.client.address), 10 * XLM);
    assert_eq!(f.token_client.balance(&f.owner), 90 * XLM);

    // Register agent with whitelist
    let whitelist = vec![&f.env, f.recipient.clone()];
    f.client.register_agent(
        &v1,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600u64,
        &whitelist,
        &(now + 86_400),
    );

    let hash = task_hash(&f.env, 0xAA);
    assert_eq!(f.client.get_receipt(&v1, &hash), None);

    // Agent pays 1.5 XLM
    let receipt = f
        .client
        .agent_pay(&v1, &f.agent, &f.recipient, &(15_000_000i128), &hash);

    assert_eq!(receipt.vault_id, v1);
    assert_eq!(receipt.agent, f.agent);
    assert_eq!(receipt.recipient, f.recipient);
    assert_eq!(receipt.token, f.token_id);
    assert_eq!(receipt.amount, 15_000_000i128);
    assert_eq!(receipt.task_hash, hash);
    assert_eq!(receipt.timestamp, now);

    // Receipt persisted
    let stored = f.client.get_receipt(&v1, &hash).unwrap();
    assert_eq!(stored, receipt);

    // Balances & policy stats updated
    assert_eq!(f.token_client.balance(&f.recipient), 15_000_000i128);
    assert_eq!(f.client.get_vault(&v1).balance, 85_000_000i128);
    let policy = f.client.get_agent_policy(&v1, &f.agent);
    assert_eq!(policy.window_spent, 15_000_000i128);
    assert_eq!(policy.total_spent, 15_000_000i128);
    assert_eq!(policy.tx_count, 1);

    // Owner withdraws remaining funds
    f.client.withdraw(&v1, &f.owner, &(85_000_000i128));
    assert_eq!(f.client.get_vault(&v1).balance, 0);
    assert_eq!(f.token_client.balance(&f.owner), 985_000_000i128);
}

#[test]
fn test_per_tx_cap_exceeded() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);
    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 86_400),
    );

    let err = f
        .client
        .try_agent_pay(&v, &f.agent, &f.recipient, &(2 * XLM + 1), &task_hash(&f.env, 1))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, AegisError::PerTxCapExceeded);
}

#[test]
fn test_window_cap_exceeded_and_rolling_reset() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 20 * XLM);
    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 86_400),
    );

    // 2 + 2 = 4 XLM within 5 XLM window
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &(2 * XLM), &task_hash(&f.env, 1));
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &(2 * XLM), &task_hash(&f.env, 2));

    // Another 2 XLM would make 6 XLM > 5 XLM window cap
    let err = f
        .client
        .try_agent_pay(&v, &f.agent, &f.recipient, &(2 * XLM), &task_hash(&f.env, 3))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, AegisError::WindowCapExceeded);

    // Exactly 1 XLM still succeeds (4 + 1 == 5)
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &XLM, &task_hash(&f.env, 4));
    assert_eq!(f.client.get_agent_policy(&v, &f.agent).window_spent, 5 * XLM);

    // Advance ledger past window_seconds (3600)
    f.env.ledger().with_mut(|li| {
        li.timestamp = now + 3600;
    });

    // Window resets, agent can spend 2 XLM again while total_spent keeps accumulating
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &(2 * XLM), &task_hash(&f.env, 5));
    let policy = f.client.get_agent_policy(&v, &f.agent);
    assert_eq!(policy.window_spent, 2 * XLM);
    assert_eq!(policy.window_start, now + 3600);
    assert_eq!(policy.total_spent, 7 * XLM);
    assert_eq!(policy.tx_count, 4);
}

#[test]
fn test_recipient_whitelist_and_empty_allows_any() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);

    // Restricted whitelist
    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 86_400),
    );
    let err = f
        .client
        .try_agent_pay(
            &v,
            &f.agent,
            &f.other_recipient,
            &XLM,
            &task_hash(&f.env, 1),
        )
        .unwrap_err()
        .unwrap();
    assert_eq!(err, AegisError::RecipientNotAllowed);

    // Empty whitelist allows any recipient
    f.client.update_policy(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env],
        &(now + 86_400),
    );
    f.client.agent_pay(
        &v,
        &f.agent,
        &f.other_recipient,
        &XLM,
        &task_hash(&f.env, 2),
    );
    assert_eq!(f.token_client.balance(&f.other_recipient), XLM);
}

#[test]
fn test_session_expired() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);
    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env],
        &(now + 100),
    );

    // Advance past expires_at
    f.env.ledger().with_mut(|li| {
        li.timestamp = now + 101;
    });

    let err = f
        .client
        .try_agent_pay(&v, &f.agent, &f.recipient, &XLM, &task_hash(&f.env, 1))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, AegisError::SessionExpired);
}

#[test]
fn test_vault_frozen_blocks_agent_but_allows_emergency_withdraw() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);
    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env],
        &(now + 86_400),
    );

    f.client.set_frozen(&v, &true);
    assert!(f.client.get_vault(&v).frozen);

    let err = f
        .client
        .try_agent_pay(&v, &f.agent, &f.recipient, &XLM, &task_hash(&f.env, 1))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, AegisError::VaultFrozen);

    // Emergency withdraw still succeeds while frozen
    f.client.withdraw(&v, &f.owner, &(6 * XLM));
    assert_eq!(f.client.get_vault(&v).balance, 4 * XLM);
    assert_eq!(f.token_client.balance(&f.owner), 96 * XLM);

    // Unfreezing allows agent payments again
    f.client.set_frozen(&v, &false);
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &XLM, &task_hash(&f.env, 2));
    assert_eq!(f.client.get_vault(&v).balance, 3 * XLM);
}

#[test]
fn test_agent_revoked_and_reenabled_via_update_policy() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);
    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env],
        &(now + 86_400),
    );

    // First payment succeeds
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &XLM, &task_hash(&f.env, 1));

    // Revoke agent
    f.client.revoke_agent(&v, &f.agent);
    assert!(f.client.get_agent_policy(&v, &f.agent).revoked);

    let err = f
        .client
        .try_agent_pay(&v, &f.agent, &f.recipient, &XLM, &task_hash(&f.env, 2))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, AegisError::AgentRevoked);

    // update_policy updates caps, preserves total_spent/tx_count/window_spent, and re-enables
    f.client.update_policy(
        &v,
        &f.agent,
        &(3 * XLM),
        &(6 * XLM),
        &7200,
        &vec![&f.env],
        &(now + 172_800),
    );
    let policy = f.client.get_agent_policy(&v, &f.agent);
    assert!(!policy.revoked);
    assert_eq!(policy.per_tx_cap, 3 * XLM);
    assert_eq!(policy.window_cap, 6 * XLM);
    assert_eq!(policy.window_seconds, 7200);
    assert_eq!(policy.window_spent, XLM);
    assert_eq!(policy.total_spent, XLM);
    assert_eq!(policy.tx_count, 1);

    // Re-enabled agent can pay again
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &(3 * XLM), &task_hash(&f.env, 3));
    let policy_after = f.client.get_agent_policy(&v, &f.agent);
    assert_eq!(policy_after.total_spent, 4 * XLM);
    assert_eq!(policy_after.tx_count, 2);
}

#[test]
fn test_task_hash_replayed() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);
    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env],
        &(now + 86_400),
    );

    let hash = task_hash(&f.env, 0x42);
    f.client.agent_pay(&v, &f.agent, &f.recipient, &XLM, &hash);

    let err = f
        .client
        .try_agent_pay(&v, &f.agent, &f.recipient, &XLM, &hash)
        .unwrap_err()
        .unwrap();
    assert_eq!(err, AegisError::TaskHashReplayed);
}

#[test]
fn test_validation_and_lookup_errors() {
    let f = setup();
    let now = f.env.ledger().timestamp();

    // VaultNotFound (#1)
    assert_eq!(
        f.client.try_get_vault(&999).unwrap_err().unwrap(),
        AegisError::VaultNotFound
    );
    assert_eq!(
        f.client
            .try_agent_pay(&999, &f.agent, &f.recipient, &XLM, &task_hash(&f.env, 1))
            .unwrap_err()
            .unwrap(),
        AegisError::VaultNotFound
    );

    let v = init_funded_vault(&f, 2 * XLM);

    // AgentNotRegistered (#3)
    assert_eq!(
        f.client
            .try_get_agent_policy(&v, &f.agent)
            .unwrap_err()
            .unwrap(),
        AegisError::AgentNotRegistered
    );
    assert_eq!(
        f.client
            .try_agent_pay(&v, &f.agent, &f.recipient, &XLM, &task_hash(&f.env, 1))
            .unwrap_err()
            .unwrap(),
        AegisError::AgentNotRegistered
    );
    assert_eq!(
        f.client.try_revoke_agent(&v, &f.agent).unwrap_err().unwrap(),
        AegisError::AgentNotRegistered
    );
    assert_eq!(
        f.client
            .try_update_policy(
                &v,
                &f.agent,
                &XLM,
                &(2 * XLM),
                &3600,
                &vec![&f.env],
                &(now + 100),
            )
            .unwrap_err()
            .unwrap(),
        AegisError::AgentNotRegistered
    );

    // InvalidPolicy (#12)
    assert_eq!(
        f.client
            .try_register_agent(&v, &f.agent, &0, &XLM, &3600, &vec![&f.env], &(now + 100))
            .unwrap_err()
            .unwrap(),
        AegisError::InvalidPolicy
    );
    assert_eq!(
        f.client
            .try_register_agent(
                &v,
                &f.agent,
                &(2 * XLM),
                &XLM,
                &3600,
                &vec![&f.env],
                &(now + 100),
            )
            .unwrap_err()
            .unwrap(),
        AegisError::InvalidPolicy
    );
    assert_eq!(
        f.client
            .try_register_agent(&v, &f.agent, &XLM, &XLM, &0, &vec![&f.env], &(now + 100))
            .unwrap_err()
            .unwrap(),
        AegisError::InvalidPolicy
    );
    assert_eq!(
        f.client
            .try_register_agent(&v, &f.agent, &XLM, &XLM, &3600, &vec![&f.env], &now)
            .unwrap_err()
            .unwrap(),
        AegisError::InvalidPolicy
    );

    // InvalidAmount (#6)
    assert_eq!(
        f.client.try_deposit(&v, &f.owner, &0).unwrap_err().unwrap(),
        AegisError::InvalidAmount
    );
    assert_eq!(
        f.client
            .try_withdraw(&v, &f.owner, &-10)
            .unwrap_err()
            .unwrap(),
        AegisError::InvalidAmount
    );

    f.client.register_agent(
        &v,
        &f.agent,
        &(5 * XLM),
        &(10 * XLM),
        &3600,
        &vec![&f.env],
        &(now + 86_400),
    );
    assert_eq!(
        f.client
            .try_agent_pay(&v, &f.agent, &f.recipient, &0, &task_hash(&f.env, 1))
            .unwrap_err()
            .unwrap(),
        AegisError::InvalidAmount
    );

    // InsufficientBalance (#10)
    assert_eq!(
        f.client
            .try_agent_pay(&v, &f.agent, &f.recipient, &(3 * XLM), &task_hash(&f.env, 2))
            .unwrap_err()
            .unwrap(),
        AegisError::InsufficientBalance
    );
    assert_eq!(
        f.client
            .try_withdraw(&v, &f.owner, &(3 * XLM))
            .unwrap_err()
            .unwrap(),
        AegisError::InsufficientBalance
    );
}

#[test]
fn test_unauthorized_callers_rejected() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);
    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env],
        &(now + 86_400),
    );

    let contract_addr = f.client.address.clone();

    // Non-owner cannot withdraw
    let res = f
        .client
        .mock_auths(&[MockAuth {
            address: &f.outsider,
            invoke: &MockAuthInvoke {
                contract: &contract_addr,
                fn_name: "withdraw",
                args: (v, f.outsider.clone(), XLM).into_val(&f.env),
                sub_invokes: &[],
            },
        }])
        .try_withdraw(&v, &f.outsider, &XLM);
    assert!(res.is_err());

    // Non-owner cannot register_agent
    let empty_vec: soroban_sdk::Vec<Address> = vec![&f.env];
    let res = f
        .client
        .mock_auths(&[MockAuth {
            address: &f.outsider,
            invoke: &MockAuthInvoke {
                contract: &contract_addr,
                fn_name: "register_agent",
                args: (
                    v,
                    f.outsider.clone(),
                    XLM,
                    2 * XLM,
                    3600u64,
                    empty_vec.clone(),
                    now + 86_400,
                )
                    .into_val(&f.env),
                sub_invokes: &[],
            },
        }])
        .try_register_agent(&v, &f.outsider, &XLM, &(2 * XLM), &3600, &empty_vec, &(now + 86_400));
    assert!(res.is_err());

    // Non-owner cannot update_policy
    let res = f
        .client
        .mock_auths(&[MockAuth {
            address: &f.outsider,
            invoke: &MockAuthInvoke {
                contract: &contract_addr,
                fn_name: "update_policy",
                args: (
                    v,
                    f.agent.clone(),
                    XLM,
                    2 * XLM,
                    3600u64,
                    empty_vec.clone(),
                    now + 86_400,
                )
                    .into_val(&f.env),
                sub_invokes: &[],
            },
        }])
        .try_update_policy(&v, &f.agent, &XLM, &(2 * XLM), &3600, &empty_vec, &(now + 86_400));
    assert!(res.is_err());

    // Non-owner cannot revoke_agent
    let res = f
        .client
        .mock_auths(&[MockAuth {
            address: &f.outsider,
            invoke: &MockAuthInvoke {
                contract: &contract_addr,
                fn_name: "revoke_agent",
                args: (v, f.agent.clone()).into_val(&f.env),
                sub_invokes: &[],
            },
        }])
        .try_revoke_agent(&v, &f.agent);
    assert!(res.is_err());

    // Non-owner cannot set_frozen
    let res = f
        .client
        .mock_auths(&[MockAuth {
            address: &f.outsider,
            invoke: &MockAuthInvoke {
                contract: &contract_addr,
                fn_name: "set_frozen",
                args: (v, true).into_val(&f.env),
                sub_invokes: &[],
            },
        }])
        .try_set_frozen(&v, &true);
    assert!(res.is_err());

    // Non-agent cannot sign agent_pay for registered agent
    let hash = task_hash(&f.env, 0x99);
    let res = f
        .client
        .mock_auths(&[MockAuth {
            address: &f.outsider,
            invoke: &MockAuthInvoke {
                contract: &contract_addr,
                fn_name: "agent_pay",
                args: (v, f.agent.clone(), f.recipient.clone(), XLM, hash.clone()).into_val(&f.env),
                sub_invokes: &[],
            },
        }])
        .try_agent_pay(&v, &f.agent, &f.recipient, &XLM, &hash);
    assert!(res.is_err());
}

#[test]
fn test_empty_owner_vaults_returns_empty() {
    let f = setup();
    let vaults = f.client.get_owner_vaults(&f.outsider);
    assert!(vaults.is_empty());
}

#[test]
fn test_agent_pay_rejects_self_payment() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);
    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env],
        &(now + 86_400),
    );

    let err = f
        .client
        .try_agent_pay(
            &v,
            &f.agent,
            &f.client.address,
            &XLM,
            &task_hash(&f.env, 0x77),
        )
        .unwrap_err()
        .unwrap();
    assert_eq!(err, AegisError::RecipientNotAllowed);
    assert_eq!(f.client.get_vault(&v).balance, 10 * XLM);
}

#[test]
fn test_register_agent_rejects_oversized_whitelist() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);

    let mut list = vec![&f.env];
    for _ in 0..33 {
        list.push_back(Address::generate(&f.env));
    }

    let err = f
        .client
        .try_register_agent(
            &v,
            &f.agent,
            &(2 * XLM),
            &(5 * XLM),
            &3600,
            &list,
            &(now + 86_400),
        )
        .unwrap_err()
        .unwrap();
    assert_eq!(err, AegisError::InvalidPolicy);
}

#[test]
fn test_register_agent_preserves_spend_history() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);

    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 86_400),
    );
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &(2 * XLM), &task_hash(&f.env, 0x55));

    // Re-registering the same agent must NOT wipe window_spent / total_spent / tx_count
    f.client.register_agent(
        &v,
        &f.agent,
        &(3 * XLM),
        &(6 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 172_800),
    );

    let policy = f.client.get_agent_policy(&v, &f.agent);
    assert_eq!(policy.per_tx_cap, 3 * XLM);
    assert_eq!(policy.window_cap, 6 * XLM);
    assert_eq!(policy.window_spent, 2 * XLM);
    assert_eq!(policy.total_spent, 2 * XLM);
    assert_eq!(policy.tx_count, 1);
    assert_eq!(policy.window_start, now);
}

#[test]
fn test_proposal_approve_overrides_caps_and_preserves_window_spent() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);

    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 86_400),
    );

    // Spend 1 XLM autonomously via Tier 1
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &XLM, &task_hash(&f.env, 0x01));

    // Propose 6 XLM (exceeds BOTH per_tx_cap=2 XLM and window_cap=5 XLM!)
    let prop_hash = task_hash(&f.env, 0x02);
    let proposal = f
        .client
        .propose_payment(&v, &f.agent, &f.recipient, &(6 * XLM), &prop_hash);
    assert_eq!(proposal.status, crate::ProposalStatus::Pending);
    assert_eq!(f.client.get_pending_proposal_count(&v, &f.agent), 1);
    assert_eq!(f.client.get_vault(&v).balance, 9 * XLM);

    // Owner approves and settles
    let receipt = f.client.approve_payment(&v, &proposal.id);
    assert_eq!(receipt.amount, 6 * XLM);
    assert_eq!(receipt.task_hash, prop_hash);
    assert_eq!(f.client.get_receipt(&v, &prop_hash), Some(receipt));
    assert_eq!(f.client.get_vault(&v).balance, 3 * XLM);
    assert_eq!(f.token_client.balance(&f.recipient), 7 * XLM);
    assert_eq!(f.client.get_pending_proposal_count(&v, &f.agent), 0);

    let updated = f.client.get_proposal(&proposal.id).unwrap();
    assert_eq!(updated.status, crate::ProposalStatus::Approved);
    assert_eq!(updated.resolved_at, now);

    // window_spent stays strictly at 1 XLM for Tier 1 autonomous caps,
    // while total_spent (7 XLM) and tx_count (2) include the approved proposal.
    let policy = f.client.get_agent_policy(&v, &f.agent);
    assert_eq!(policy.window_spent, XLM);
    assert_eq!(policy.total_spent, 7 * XLM);
    assert_eq!(policy.tx_count, 2);

    // Autonomous Tier 1 can still spend up to remaining window (2 XLM <= 5-1)
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &(2 * XLM), &task_hash(&f.env, 0x03));
    assert_eq!(f.client.get_agent_policy(&v, &f.agent).window_spent, 3 * XLM);
}

#[test]
fn test_proposal_reject_moves_zero_funds_and_decrements_pending() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);

    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 86_400),
    );

    let prop_hash = task_hash(&f.env, 0x22);
    let proposal = f
        .client
        .propose_payment(&v, &f.agent, &f.recipient, &(45_000_000i128), &prop_hash);
    assert_eq!(f.client.get_pending_proposal_count(&v, &f.agent), 1);

    f.client.reject_payment(&v, &proposal.id);
    assert_eq!(f.client.get_pending_proposal_count(&v, &f.agent), 0);
    assert_eq!(f.client.get_vault(&v).balance, 10 * XLM);
    assert_eq!(f.token_client.balance(&f.recipient), 0);
    assert_eq!(f.client.get_receipt(&v, &prop_hash), None);
    assert_eq!(
        f.client.get_proposal(&proposal.id).unwrap().status,
        crate::ProposalStatus::Rejected
    );

    // Re-rejecting or approving a non-pending proposal fails with #15
    assert_eq!(
        f.client
            .try_approve_payment(&v, &proposal.id)
            .unwrap_err()
            .unwrap(),
        AegisError::ProposalNotPending
    );
    assert_eq!(
        f.client
            .try_reject_payment(&v, &proposal.id)
            .unwrap_err()
            .unwrap(),
        AegisError::ProposalNotPending
    );
}

#[test]
fn test_approve_rechecks_frozen_revoked_and_expired() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);

    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 500),
    );

    let p = f.client.propose_payment(
        &v,
        &f.agent,
        &f.recipient,
        &(45_000_000i128),
        &task_hash(&f.env, 0x31),
    );

    // Freeze AFTER proposal created -> approve MUST fail with #2 VaultFrozen
    f.client.set_frozen(&v, &true);
    assert_eq!(
        f.client.try_approve_payment(&v, &p.id).unwrap_err().unwrap(),
        AegisError::VaultFrozen
    );
    f.client.set_frozen(&v, &false);

    // Revoke agent AFTER proposal created -> approve MUST fail with #4 AgentRevoked
    f.client.revoke_agent(&v, &f.agent);
    assert_eq!(
        f.client.try_approve_payment(&v, &p.id).unwrap_err().unwrap(),
        AegisError::AgentRevoked
    );

    // Re-enable policy, advance past expires_at -> approve MUST fail with #5 SessionExpired
    f.client.update_policy(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 500),
    );
    f.env.ledger().with_mut(|li| {
        li.timestamp = now + 501;
    });
    assert_eq!(
        f.client.try_approve_payment(&v, &p.id).unwrap_err().unwrap(),
        AegisError::SessionExpired
    );
}

#[test]
fn test_cross_path_task_hash_uniqueness() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 15 * XLM);

    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(10 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 86_400),
    );

    // Settled via agent_pay -> propose_payment with same task_hash MUST fail with #11
    let settled_hash = task_hash(&f.env, 0x41);
    f.client
        .agent_pay(&v, &f.agent, &f.recipient, &XLM, &settled_hash);
    assert_eq!(
        f.client
            .try_propose_payment(&v, &f.agent, &f.recipient, &(4 * XLM), &settled_hash)
            .unwrap_err()
            .unwrap(),
        AegisError::TaskHashReplayed
    );

    // Pending proposal with task_hash -> duplicate propose_payment MUST fail with #11
    let pending_hash = task_hash(&f.env, 0x42);
    let p = f
        .client
        .propose_payment(&v, &f.agent, &f.recipient, &(4 * XLM), &pending_hash);
    assert_eq!(
        f.client
            .try_propose_payment(&v, &f.agent, &f.recipient, &(4 * XLM), &pending_hash)
            .unwrap_err()
            .unwrap(),
        AegisError::TaskHashReplayed
    );

    // Approve proposal -> subsequent agent_pay with same task_hash MUST fail with #11
    f.client.approve_payment(&v, &p.id);
    assert_eq!(
        f.client
            .try_agent_pay(&v, &f.agent, &f.recipient, &XLM, &pending_hash)
            .unwrap_err()
            .unwrap(),
        AegisError::TaskHashReplayed
    );
}

#[test]
fn test_max_pending_proposals_limit_and_recovery() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 50 * XLM);

    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 86_400),
    );

    let mut first_id = 0u64;
    for i in 0..5u8 {
        let p = f.client.propose_payment(
            &v,
            &f.agent,
            &f.recipient,
            &(4 * XLM),
            &task_hash(&f.env, 0x60 + i),
        );
        if i == 0 {
            first_id = p.id;
        }
    }
    assert_eq!(f.client.get_pending_proposal_count(&v, &f.agent), 5);

    // 6th pending proposal MUST fail with #13 TooManyPendingProposals
    assert_eq!(
        f.client
            .try_propose_payment(
                &v,
                &f.agent,
                &f.recipient,
                &(4 * XLM),
                &task_hash(&f.env, 0x70),
            )
            .unwrap_err()
            .unwrap(),
        AegisError::TooManyPendingProposals
    );

    // Rejecting one frees a slot
    f.client.reject_payment(&v, &first_id);
    assert_eq!(f.client.get_pending_proposal_count(&v, &f.agent), 4);
    let p6 = f.client.propose_payment(
        &v,
        &f.agent,
        &f.recipient,
        &(4 * XLM),
        &task_hash(&f.env, 0x70),
    );
    assert_eq!(p6.status, crate::ProposalStatus::Pending);
    assert_eq!(f.client.get_pending_proposal_count(&v, &f.agent), 5);
}

#[test]
fn test_proposal_auth_and_lookup_errors() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let v = init_funded_vault(&f, 10 * XLM);
    let v2 = init_funded_vault(&f, 10 * XLM);

    f.client.register_agent(
        &v,
        &f.agent,
        &(2 * XLM),
        &(5 * XLM),
        &3600,
        &vec![&f.env, f.recipient.clone()],
        &(now + 86_400),
    );

    // Nonexistent proposal -> #14 ProposalNotFound
    assert_eq!(
        f.client.try_approve_payment(&v, &999).unwrap_err().unwrap(),
        AegisError::ProposalNotFound
    );

    let p = f.client.propose_payment(
        &v,
        &f.agent,
        &f.recipient,
        &(45_000_000i128),
        &task_hash(&f.env, 0x81),
    );

    // Wrong vault_id -> #14 ProposalNotFound
    assert_eq!(
        f.client.try_approve_payment(&v2, &p.id).unwrap_err().unwrap(),
        AegisError::ProposalNotFound
    );

    // Non-owner cannot approve or reject
    let contract_addr = f.client.address.clone();
    let res = f
        .client
        .mock_auths(&[MockAuth {
            address: &f.outsider,
            invoke: &MockAuthInvoke {
                contract: &contract_addr,
                fn_name: "approve_payment",
                args: (v, p.id).into_val(&f.env),
                sub_invokes: &[],
            },
        }])
        .try_approve_payment(&v, &p.id);
    assert!(res.is_err());

    let res = f
        .client
        .mock_auths(&[MockAuth {
            address: &f.outsider,
            invoke: &MockAuthInvoke {
                contract: &contract_addr,
                fn_name: "reject_payment",
                args: (v, p.id).into_val(&f.env),
                sub_invokes: &[],
            },
        }])
        .try_reject_payment(&v, &p.id);
    assert!(res.is_err());

    assert_eq!(f.client.get_vault_proposals(&v), vec![&f.env, p.id]);
}
