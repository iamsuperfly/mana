//! Mana factory: deploys one fresh escrow contract per deal.
//!
//! One contract per deal is the isolation guarantee. A clawback against
//! one escrow address cannot touch another escrow, and each escrow reads
//! only its own balance before release.
#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, BytesN, Env, Vec,
};

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RefundRule {
    Sender = 0,
    Arbiter = 1,
    Recipient = 2,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum TimeoutRule {
    Sender = 0,
    Recipient = 1,
    Split = 2,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    EscrowWasmHash,
    EscrowCount,
    Escrow(u32),
}

#[contract]
pub struct ManaFactory;

#[contractimpl]
impl ManaFactory {
    pub fn __constructor(env: Env, escrow_wasm_hash: BytesN<32>) {
        env.storage()
            .instance()
            .set(&DataKey::EscrowWasmHash, &escrow_wasm_hash);
        env.storage().instance().set(&DataKey::EscrowCount, &0u32);
        env.storage().instance().extend_ttl(50_000, 600_000);
    }

    /// Sender creates a new escrow deal. Terms are proposed here, the
    /// recipient still has to accept them on the escrow contract before
    /// any deposit can happen. Salt must be unique per deal.
    pub fn create_escrow(
        env: Env,
        sender: Address,
        recipient: Address,
        arbiter: Address,
        token: Address,
        amount: i128,
        cure_window_secs: u64,
        deadline: u64,
        refund_rule: RefundRule,
        dispute_window_secs: u64,
        timeout_rule: TimeoutRule,
        salt: BytesN<32>,
    ) -> Address {
        sender.require_auth();
        let wasm_hash: BytesN<32> = env
            .storage()
            .instance()
            .get(&DataKey::EscrowWasmHash)
            .unwrap();
        let escrow = env.deployer().with_current_contract(salt).deploy_v2(
            wasm_hash,
            (
                sender.clone(),
                recipient,
                arbiter,
                token,
                amount,
                cure_window_secs,
                deadline,
                refund_rule,
                dispute_window_secs,
                timeout_rule,
            ),
        );
        record_escrow(&env, &escrow);
        env.storage().instance().extend_ttl(50_000, 600_000);
        env.events()
            .publish((symbol_short!("created"),), (sender, escrow.clone(), amount));
        escrow
    }

    pub fn get_escrow_count(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::EscrowCount)
            .unwrap_or(0)
    }

    /// Page of escrow addresses. Each escrow has its own persistent
    /// entry, so factory instance storage never grows with deal count.
    pub fn get_escrows_page(env: Env, start: u32, limit: u32) -> Vec<Address> {
        let count = Self::get_escrow_count(env.clone());
        let limit = if limit > 100 { 100 } else { limit };
        let end = core::cmp::min(count, start.saturating_add(limit));
        let mut escrows = Vec::new(&env);
        let mut index = start;
        while index < end {
            let key = DataKey::Escrow(index);
            if let Some(escrow) = env.storage().persistent().get::<_, Address>(&key) {
                env.storage().persistent().extend_ttl(&key, 50_000, 600_000);
                escrows.push_back(escrow);
            }
            index += 1;
        }
        escrows
    }

    /// Compatibility for waiting-deal scans. Storage is per escrow;
    /// new clients should page with get_escrows_page.
    pub fn get_escrows(env: Env) -> Vec<Address> {
        let count = Self::get_escrow_count(env.clone());
        let mut escrows = Vec::new(&env);
        let mut start = 0;
        while start < count {
            let page = Self::get_escrows_page(env.clone(), start, 100);
            for escrow in page.iter() {
                escrows.push_back(escrow);
            }
            start += 100;
        }
        escrows
    }

    pub fn get_escrow_wasm_hash(env: Env) -> BytesN<32> {
        env.storage()
            .instance()
            .get(&DataKey::EscrowWasmHash)
            .unwrap()
    }
}


fn record_escrow(env: &Env, escrow: &Address) {
    let index: u32 = env
        .storage()
        .instance()
        .get(&DataKey::EscrowCount)
        .unwrap_or(0);
    let key = DataKey::Escrow(index);
    env.storage().persistent().set(&key, escrow);
    env.storage().persistent().extend_ttl(&key, 50_000, 600_000);
    env.storage()
        .instance()
        .set(&DataKey::EscrowCount, &(index + 1));
}

#[cfg(test)]
mod test;
