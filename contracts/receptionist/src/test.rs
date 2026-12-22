extern crate std;
use super::*;
use mana_arbiter::ManaArbiter;
use mana_escrow::{ManaEscrow, ManaEscrowClient, RefundRule, State, TimeoutRule};
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, Env, String, Vec,
};

const AMOUNT7: i128 = 100_0000000; // 100 USDC, 7 decimals

/// Mock CctpForwarder: mints by transferring a preset amount to the
/// receptionist, and refuses a message it has seen before, like the
/// real MessageTransmitter nonce check.
#[contract]
pub struct MockForwarder;

#[contracttype]
#[derive(Clone)]
enum MockKey {
    Token,
    Recipient,
    Amount,
    Seen,
}

#[contractimpl]
impl MockForwarder {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&MockKey::Token, &token);
        env.storage()
            .instance()
            .set(&MockKey::Seen, &Vec::<Bytes>::new(&env));
    }
    pub fn set_recipient(env: Env, recipient: Address) {
        env.storage().instance().set(&MockKey::Recipient, &recipient);
    }
    pub fn set_amount(env: Env, amount: i128) {
        env.storage().instance().set(&MockKey::Amount, &amount);
    }
    pub fn mint_and_forward(env: Env, message: Bytes, _attestation: Bytes) {
        let mut seen: Vec<Bytes> = env.storage().instance().get(&MockKey::Seen).unwrap();
        if seen.contains(&message) {
            panic!("nonce already used");
        }
        seen.push_back(message);
        env.storage().instance().set(&MockKey::Seen, &seen);
        let token: Address = env.storage().instance().get(&MockKey::Token).unwrap();
        let recipient: Address = env.storage().instance().get(&MockKey::Recipient).unwrap();
        let amount: i128 = env.storage().instance().get(&MockKey::Amount).unwrap();
        TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &recipient, &amount);
    }
}

struct Setup {
    env: Env,
    token: Address,
    sender: Address,
    recipient: Address,
    arbiter: Address,
    forwarder: Address,
    receptionist: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_700_000_000);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token = sac.address();
    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    let referees = [
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    ];
    let arbiter = env.register(ManaArbiter, (referees[0].clone(), referees[1].clone(), referees[2].clone()));
    let forwarder = env.register(MockForwarder, (token.clone(),));
    let receptionist = Address::generate(&env);
    StellarAssetClient::new(&env, &token).mint(&forwarder, &(AMOUNT7 * 10));
    StellarAssetClient::new(&env, &token).mint(&sender, &(AMOUNT7 * 10));
    Setup {
        env,
        token,
        sender,
        recipient,
        arbiter,
        forwarder,
        receptionist,
    }
}

/// On testnet the deployer computes the receptionist address from
/// deployer plus salt before deploying, so the stored strkey is its
/// own. In tests env.register assigns the address, so we store the
/// strkey of a fixed named address and point hook data at that
/// string, while the mock forwards to the real receptionist address.
fn setup_with_strkey() -> (Setup, String) {
    let mut s = setup();
    let named = Address::generate(&s.env);
    let named_strkey = named.to_string();
    let receptionist = s.env.register(
        ManaReceptionist,
        (s.forwarder.clone(), s.token.clone(), named_strkey.clone(), s.sender.clone()),
    );
    s.receptionist = receptionist;
    MockForwarderClient::new(&s.env, &s.forwarder).set_recipient(&s.receptionist);
    (s, named_strkey)
}

fn new_escrow(s: &Setup) -> (Address, ManaEscrowClient<'_>) {
    let deadline = s.env.ledger().timestamp() + 7 * 24 * 3600;
    let addr = s.env.register(
        ManaEscrow,
        (
            s.sender.clone(),
            s.recipient.clone(),
            s.arbiter.clone(),
            s.token.clone(),
            AMOUNT7,
            3600u64,
            deadline,
            RefundRule::Sender,
            3600u64,
            TimeoutRule::Sender,
        ),
    );
    (addr.clone(), ManaEscrowClient::new(&s.env, &addr))
}

fn put_u32(buf: &mut std::vec::Vec<u8>, v: u32) {
    buf.extend_from_slice(&v.to_be_bytes());
}
fn put_u256(buf: &mut std::vec::Vec<u8>, v: i128) {
    let mut word = [0u8; 32];
    word[16..].copy_from_slice(&v.to_be_bytes());
    buf.extend_from_slice(&word);
}

/// Build a CCTP message: amount and fee in 6 decimals, hook naming
/// forward_recipient strkey plus MANA payload naming escrow strkey.
fn message(env: &Env, amount6: i128, fee6: i128, forward: &str, escrow: &str) -> Bytes {
    let mut buf: std::vec::Vec<u8> = std::vec::Vec::new();
    put_u32(&mut buf, 1); // version
    put_u32(&mut buf, 6); // source domain Base
    put_u32(&mut buf, 27); // destination Stellar
    buf.extend_from_slice(&[7u8; 32]); // nonce
    buf.extend_from_slice(&[1u8; 32]); // sender
    buf.extend_from_slice(&[2u8; 32]); // recipient
    buf.extend_from_slice(&[3u8; 32]); // destination caller
    put_u32(&mut buf, 2000);
    put_u32(&mut buf, 2000);
    assert_eq!(buf.len(), 148);
    put_u32(&mut buf, 1); // body version
    buf.extend_from_slice(&[4u8; 32]); // burn token
    buf.extend_from_slice(&[5u8; 32]); // mint recipient
    put_u256(&mut buf, amount6);
    buf.extend_from_slice(&[6u8; 32]); // message sender
    put_u256(&mut buf, fee6); // max fee
    put_u256(&mut buf, fee6); // fee executed
    put_u256(&mut buf, 0); // expiration
    // hook data
    buf.extend_from_slice(&[0u8; 24]);
    put_u32(&mut buf, 0);
    put_u32(&mut buf, forward.len() as u32);
    buf.extend_from_slice(forward.as_bytes());
    buf.extend_from_slice(b"MANA");
    buf.extend_from_slice(escrow.as_bytes());
    Bytes::from_slice(env, &buf)
}

fn str_of(s: &String) -> std::string::String {
    let bytes = s.to_bytes();
    let mut out = std::string::String::new();
    for i in 0..bytes.len() {
        out.push(bytes.get(i).unwrap() as char);
    }
    out
}

#[test]
fn cctp_arrival_funds_escrow_then_release() {
    let (s, named) = setup_with_strkey();
    let (escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    MockForwarderClient::new(&s.env, &s.forwarder).set_amount(&AMOUNT7);
    let msg = message(&s.env, 100_000000, 0, &str_of(&named), &str_of(&escrow_addr.to_string()));
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    let out = client.receive(&msg, &Bytes::new(&s.env));
    assert_eq!(out.arrived, AMOUNT7);
    assert_eq!(out.funding_code, 0);
    assert_eq!(escrow.get_state(), State::Funded);
    assert_eq!(escrow.get_balance(), AMOUNT7);
    let rel = escrow.release(&s.sender);
    assert_eq!(rel.code, 0);
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.recipient), AMOUNT7);
}

#[test]
fn short_arrival_enters_cure_then_second_arrival_cures() {
    let (s, named) = setup_with_strkey();
    let (escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    // 70 arrives of 100 agreed.
    MockForwarderClient::new(&s.env, &s.forwarder).set_amount(&(70_0000000));
    let msg = message(&s.env, 70_000000, 0, &str_of(&named), &str_of(&escrow_addr.to_string()));
    let out = client.receive(&msg, &Bytes::new(&s.env));
    assert_eq!(out.funding_code, 1);
    assert_eq!(out.shortfall, 30_0000000);
    assert_eq!(escrow.get_state(), State::Cure);
    // Second burn of 30 cures through the same door.
    MockForwarderClient::new(&s.env, &s.forwarder).set_amount(&(30_0000000));
    let mut msg2 = message(&s.env, 30_000000, 0, &str_of(&named), &str_of(&escrow_addr.to_string()));
    msg2.set(12, 9); // different nonce
    let out2 = client.receive(&msg2, &Bytes::new(&s.env));
    assert_eq!(out2.funding_code, 0);
    assert_eq!(escrow.get_state(), State::Funded);
}

#[test]
fn over_arrival_funds_with_cap() {
    let (s, named) = setup_with_strkey();
    let (escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    MockForwarderClient::new(&s.env, &s.forwarder).set_amount(&(110_0000000));
    let msg = message(&s.env, 110_000000, 0, &str_of(&named), &str_of(&escrow_addr.to_string()));
    let out = ManaReceptionistClient::new(&s.env, &s.receptionist).receive(&msg, &Bytes::new(&s.env));
    assert_eq!(out.funding_code, 2);
    assert_eq!(escrow.get_state(), State::Funded);
    let rel = escrow.release(&s.sender);
    assert_eq!(rel.paid, AMOUNT7);
}

#[test]
fn wrong_forward_recipient_refused_before_mint() {
    let (s, _named) = setup_with_strkey();
    let (escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    MockForwarderClient::new(&s.env, &s.forwarder).set_amount(&AMOUNT7);
    let other = Address::generate(&s.env).to_string();
    let msg = message(&s.env, 100_000000, 0, &str_of(&other), &str_of(&escrow_addr.to_string()));
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    assert!(client.try_receive(&msg, &Bytes::new(&s.env)).is_err());
    assert_eq!(escrow.get_balance(), 0);
}

#[test]
fn wrong_escrow_id_reverts_and_mint_not_consumed() {
    let (s, named) = setup_with_strkey();
    let (_escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    MockForwarderClient::new(&s.env, &s.forwarder).set_amount(&AMOUNT7);
    // Payload names a random address, not an escrow contract.
    let bogus = Address::generate(&s.env).to_string();
    let msg = message(&s.env, 100_000000, 0, &str_of(&named), &str_of(&bogus));
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    assert!(client.try_receive(&msg, &Bytes::new(&s.env)).is_err());
    // Whole invocation reverted: receptionist holds nothing.
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.receptionist), 0);
}

#[test]
fn replay_same_message_fails() {
    let (s, named) = setup_with_strkey();
    let (escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    MockForwarderClient::new(&s.env, &s.forwarder).set_amount(&AMOUNT7);
    let msg = message(&s.env, 100_000000, 0, &str_of(&named), &str_of(&escrow_addr.to_string()));
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    client.receive(&msg, &Bytes::new(&s.env));
    assert!(client.try_receive(&msg, &Bytes::new(&s.env)).is_err());
    assert_eq!(escrow.get_balance(), AMOUNT7);
}

#[test]
fn negative_amount_word_refused() {
    let (s, named) = setup_with_strkey();
    let (escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    let mut msg = message(&s.env, 100_000000, 0, &str_of(&named), &str_of(&escrow_addr.to_string()));
    // Amount word starts body 68: header 148 + 68 + byte 16.
    msg.set(148 + 68 + 16, 0x80);
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    assert!(client.try_receive(&msg, &Bytes::new(&s.env)).is_err());
}

#[test]
fn recipient_length_overflow_refused_cleanly() {
    let (s, named) = setup_with_strkey();
    let (escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    let mut msg = message(&s.env, 100_000000, 0, &str_of(&named), &str_of(&escrow_addr.to_string()));
    let hook_len_offset = 148 + 228 + 28;
    for i in 0..4 { msg.set(hook_len_offset + i, 0xff); }
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    assert!(client.try_receive(&msg, &Bytes::new(&s.env)).is_err());
}

#[test]
fn owner_sweeps_direct_send() {
    let (s, _named) = setup_with_strkey();
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    TokenClient::new(&s.env, &s.token).transfer(&s.sender, &s.receptionist, &(25_0000000));
    let before = TokenClient::new(&s.env, &s.token).balance(&s.sender);
    assert_eq!(client.get_owner(), s.sender);
    assert_eq!(client.sweep(&s.token), 25_0000000);
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.sender), before + 25_0000000);
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.receptionist), 0);
}


#[test]
fn trailing_bytes_refused() {
    let (s, named) = setup_with_strkey();
    let (escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    let mut msg = message(&s.env, 100_000000, 0, &str_of(&named), &str_of(&escrow_addr.to_string()));
    msg.push_back(1);
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    assert!(client.try_receive(&msg, &Bytes::new(&s.env)).is_err());
}

#[test]
fn invalid_escrow_strkey_refused_cleanly() {
    let (s, named) = setup_with_strkey();
    let (escrow_addr, escrow) = new_escrow(&s);
    escrow.accept();
    let mut bad = str_of(&escrow_addr.to_string());
    bad.replace_range(55..56, if bad.ends_with('A') { "B" } else { "A" });
    let msg = message(&s.env, 100_000000, 0, &str_of(&named), &bad);
    let client = ManaReceptionistClient::new(&s.env, &s.receptionist);
    assert!(client.try_receive(&msg, &Bytes::new(&s.env)).is_err());
    let mut invalid_char = str_of(&escrow_addr.to_string());
    invalid_char.replace_range(10..11, "!");
    let msg = message(&s.env, 100_000000, 0, &str_of(&named), &invalid_char);
    assert!(client.try_receive(&msg, &Bytes::new(&s.env)).is_err());
}
