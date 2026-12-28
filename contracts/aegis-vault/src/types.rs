use soroban_sdk::{contracttype, Address, BytesN, Vec};

pub const BUMP_THRESHOLD: u32 = 17_280;
pub const BUMP_AMOUNT: u32 = 518_400;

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
    pub allowed_recipients: Vec<Address>,
    pub expires_at: u64,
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

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    NextVaultId,
    Vault(u64),
    OwnerVaults(Address),
    AgentPolicy(u64, Address),
    Receipt(u64, BytesN<32>),
}
