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
    Escrows,
}

#[contract]
pub struct ManaFactory;

#[contractimpl]
impl ManaFactory {
    pub fn __constructor(env: Env, escrow_wasm_hash: BytesN<32>) {
        env.storage()
            .instance()
            .set(&DataKey::EscrowWasmHash, &escrow_wasm_hash);
        env.storage()
            .instance()
            .set(&DataKey::Escrows, &Vec::<Address>::new(&env));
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
        let mut escrows: Vec<Address> = env
            .storage()
            .instance()
            .get(&DataKey::Escrows)
            .unwrap_or(Vec::new(&env));
        escrows.push_back(escrow.clone());
        env.storage().instance().set(&DataKey::Escrows, &escrows);
        env.storage().instance().extend_ttl(50_000, 600_000);
        env.events()
            .publish((symbol_short!("created"),), (sender, escrow.clone(), amount));
        escrow
    }

    pub fn get_escrows(env: Env) -> Vec<Address> {
        env.storage()
            .instance()
            .get(&DataKey::Escrows)
            .unwrap_or(Vec::new(&env))
    }

    pub fn get_escrow_wasm_hash(env: Env) -> BytesN<32> {
        env.storage()
            .instance()
            .get(&DataKey::EscrowWasmHash)
            .unwrap()
    }
}
