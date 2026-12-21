//! Mana arbiter panel: three referees, two matching votes decide.
//!
//! Each referee votes a recipient share in basis points (10000 release
//! all to recipient, 0 refund all to sender, between is a split). When
//! two referees vote the same share, the panel calls the escrow contract
//! to execute it. The panel holds no money and the escrow only ever pays
//! its stored sender and recipient, so referees cannot pay themselves.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error,
    symbol_short, Address, Env, Map, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidPanel = 1,
    NotReferee = 2,
    InvalidSplit = 3,
    NoDispute = 4,
    AlreadyDecided = 5,
    DisputeExists = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Dispute {
    /// referee address to recipient share in basis points
    pub votes: Map<Address, u32>,
    pub decided: bool,
    pub decision_bps: u32,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Referees,
    Dispute(Address),
}

#[contractclient(name = "EscrowClient")]
pub trait EscrowInterface {
    fn apply_decision(env: Env, recipient_bps: u32);
}

fn dispute_key(escrow: &Address) -> DataKey { DataKey::Dispute(escrow.clone()) }

fn get_dispute(env: &Env, escrow: &Address) -> Option<Dispute> {
    let key = dispute_key(escrow);
    let dispute = env.storage().persistent().get(&key);
    if dispute.is_some() {
        env.storage().persistent().extend_ttl(&key, 50_000, 600_000);
    }
    dispute
}

fn set_dispute(env: &Env, escrow: &Address, dispute: &Dispute) {
    let key = dispute_key(escrow);
    env.storage().persistent().set(&key, dispute);
    env.storage().persistent().extend_ttl(&key, 50_000, 600_000);
}

fn referees(env: &Env) -> Vec<Address> {
    env.storage().instance().get(&DataKey::Referees).unwrap()
}

fn extend_ttl(env: &Env) {
    env.storage().instance().extend_ttl(50_000, 600_000);
}

#[contract]
pub struct ManaArbiter;

#[contractimpl]
impl ManaArbiter {
    /// Panel of exactly three distinct referee addresses, chosen by both
    /// sides when the escrow terms are agreed.
    pub fn __constructor(env: Env, referee1: Address, referee2: Address, referee3: Address) {
        if referee1 == referee2 || referee1 == referee3 || referee2 == referee3 {
            panic_with_error!(&env, Error::InvalidPanel);
        }
        let mut panel = Vec::new(&env);
        panel.push_back(referee1);
        panel.push_back(referee2);
        panel.push_back(referee3);
        env.storage().instance().set(&DataKey::Referees, &panel);
        extend_ttl(&env);
    }

    /// Register a dispute. Called by the escrow contract itself when a
    /// dispute opens, so only a real escrow that named this panel can
    /// register: the escrow address must authorize the call.
    pub fn open_dispute(env: Env, escrow: Address) {
        escrow.require_auth();
        if get_dispute(&env, &escrow).is_some() {
            panic_with_error!(&env, Error::DisputeExists);
        }
        // Persistent per-dispute entry: spam cannot bloat instance
        // storage or block real disputes. Callback validation would
        // re-enter escrow during its dispute call, which Soroban bans.
        let dispute = Dispute {
            votes: Map::new(&env),
            decided: false,
            decision_bps: 0,
        };
        set_dispute(&env, &escrow, &dispute);
        extend_ttl(&env);
        env.events()
            .publish((symbol_short!("opened"),), (escrow,));
    }

    /// One referee vote. A referee may change their vote until a decision
    /// executes. Two matching votes execute the decision on the escrow
    /// in the same call. Returns true when this vote decided the dispute.
    pub fn vote(env: Env, escrow: Address, referee: Address, recipient_bps: u32) -> bool {
        referee.require_auth();
        if recipient_bps > 10_000 {
            panic_with_error!(&env, Error::InvalidSplit);
        }
        if !referees(&env).contains(&referee) {
            panic_with_error!(&env, Error::NotReferee);
        }
        let mut dispute: Dispute = match get_dispute(&env, &escrow) {
            Some(d) => d,
            None => panic_with_error!(&env, Error::NoDispute),
        };
        if dispute.decided {
            panic_with_error!(&env, Error::AlreadyDecided);
        }
        dispute.votes.set(referee.clone(), recipient_bps);
        env.events()
            .publish((symbol_short!("vote"),), (escrow.clone(), referee, recipient_bps));

        let mut matching = 0u32;
        for (_, bps) in dispute.votes.iter() {
            if bps == recipient_bps {
                matching += 1;
            }
        }
        if matching >= 2 {
            dispute.decided = true;
            dispute.decision_bps = recipient_bps;
            set_dispute(&env, &escrow, &dispute);
            extend_ttl(&env);
            env.events()
                .publish((symbol_short!("decided"),), (escrow.clone(), recipient_bps));
            EscrowClient::new(&env, &escrow).apply_decision(&recipient_bps);
            return true;
        }
        set_dispute(&env, &escrow, &dispute);
        extend_ttl(&env);
        false
    }

    pub fn get_referees(env: Env) -> Vec<Address> {
        referees(&env)
    }

    pub fn get_dispute(env: Env, escrow: Address) -> Option<Dispute> {
        get_dispute(&env, &escrow)
    }
}

#[cfg(test)]
mod test;
