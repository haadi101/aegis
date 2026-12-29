use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum AegisError {
    VaultNotFound = 1,
    VaultFrozen = 2,
    AgentNotRegistered = 3,
    AgentRevoked = 4,
    SessionExpired = 5,
    InvalidAmount = 6,
    PerTxCapExceeded = 7,
    RecipientNotAllowed = 8,
    WindowCapExceeded = 9,
    InsufficientBalance = 10,
    TaskHashReplayed = 11,
    InvalidPolicy = 12,
    TooManyPendingProposals = 13,
    ProposalNotFound = 14,
    ProposalNotPending = 15,
}
