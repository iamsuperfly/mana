//! Mana CCTP receptionist: cross chain escrow funding.
//!
//! A sender on another chain burns USDC through Circle CCTP with hook
//! data naming this contract as forwardRecipient and a Mana trailing
//! payload naming one escrow contract by strkey. This contract calls the Circle
//! CctpForwarder itself, so the mint lands here, reads the escrow
//! identifier from the trailing payload, forwards the minted USDC into
//! that escrow and calls sync_funding on it, all in one invocation.
//! Short arrival enters the same cure state as a clawback shortfall.
//!
//! Prior art, plainly: the receptionist pattern (a core contract that
//! finishes CCTP delivery itself and reads the instruction during the
//! mint) exists already, for example Skyhook hold and claim. Mana is
//! different in what the money lands in: escrow terms both sides
//! accepted before the burn, a referee panel, and a cure window.
//!
//! Message layout, Circle CCTP technical guide: header 148 bytes
//! (destinationDomain at 8, nonce at 12), burn body at 148 (amount at
//! body 68, feeExecuted at body 164, hookData at body 228). Hook data:
//! 24 zero magic bytes, uint32 version 0, uint32 length, forwardRecipient
//! strkey, then integrator payload. Mana payload: "MANA" plus the
//! 56 byte escrow strkey.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error,
    symbol_short, token::TokenClient, Address, Bytes, Env, String,
};

pub const STELLAR_DOMAIN: u32 = 27;
const HEADER_LEN: u32 = 148;
const BODY_HOOK_OFFSET: u32 = 228;
const HOOK_PREFIX_LEN: u32 = 32; // magic 24 + version 4 + length 4
const MANA_PAYLOAD_LEN: u32 = 60; // "MANA" + 56 byte escrow strkey

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    MessageTooShort = 1,
    WrongDestinationDomain = 2,
    BadHookData = 3,
    WrongForwardRecipient = 4,
    BadManaPayload = 5,
    NothingArrived = 6,
    AmountMismatch = 7,
    NotOwner = 8,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReceiveOutcome {
    pub escrow: Address,
    /// USDC that arrived here from the mint, 7 decimal subunits.
    pub arrived: i128,
    /// Escrow funding code: 0 full, 1 short in cure, 2 over.
    pub funding_code: u32,
    pub shortfall: i128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Forwarder,
    Usdc,
    OwnStrkey,
    Owner,
}

#[contractclient(name = "ForwarderClient")]
pub trait ForwarderInterface {
    fn mint_and_forward(env: Env, message: Bytes, attestation: Bytes);
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FundingOutcome {
    pub code: u32,
    pub balance: i128,
    pub shortfall: i128,
}

#[contractclient(name = "EscrowClient")]
pub trait EscrowInterface {
    fn sync_funding(env: Env) -> FundingOutcome;
}

fn read_u32(env: &Env, msg: &Bytes, offset: u32) -> u32 {
    let mut buf = [0u8; 4];
    for i in 0..4 {
        buf[i as usize] = msg.get(offset + i).unwrap_or_else(|| {
            panic_with_error!(env, Error::MessageTooShort);
        });
    }
    u32::from_be_bytes(buf)
}

/// Read a uint256 as i128, refusing values that do not fit.
fn read_amount(env: &Env, msg: &Bytes, offset: u32) -> i128 {
    let mut value: i128 = 0;
    for i in 0..32 {
        let b = msg.get(offset + i).unwrap_or_else(|| {
            panic_with_error!(env, Error::MessageTooShort);
        });
        if i < 16 && b != 0 {
            panic_with_error!(env, Error::AmountMismatch);
        }
        if i == 16 && b & 0x80 != 0 {
            // Top bit would make i128 negative. Amounts are unsigned.
            panic_with_error!(env, Error::AmountMismatch);
        }
        if i >= 16 {
            value = (value << 8) | b as i128;
        }
    }
    value
}

/// Parse and validate a CCTP message for Mana. Returns escrow address
/// and expected arrival in 7 decimal subunits: (amount - fee) * 10.
pub fn parse_message(
    env: &Env,
    message: &Bytes,
    own_strkey: &Bytes,
) -> (Address, i128) {
    if message.len() < HEADER_LEN + BODY_HOOK_OFFSET + HOOK_PREFIX_LEN {
        panic_with_error!(env, Error::MessageTooShort);
    }
    if read_u32(env, message, 8) != STELLAR_DOMAIN {
        panic_with_error!(env, Error::WrongDestinationDomain);
    }
    let body = HEADER_LEN;
    let amount6 = read_amount(env, message, body + 68);
    let fee6 = read_amount(env, message, body + 164);
    if fee6 > amount6 {
        panic_with_error!(env, Error::AmountMismatch);
    }
    if amount6 > i128::MAX / 10 {
        panic_with_error!(env, Error::AmountMismatch);
    }
    let expected7 = (amount6 - fee6) * 10;

    let hook = body + BODY_HOOK_OFFSET;
    // Magic: 24 zero bytes, version 0.
    for i in 0..28 {
        if message.get(hook + i).unwrap_or(1) != 0 {
            panic_with_error!(env, Error::BadHookData);
        }
    }
    let recipient_len = read_u32(env, message, hook + 28);
    let recipient_start = hook + HOOK_PREFIX_LEN;
    let payload_start = match recipient_start.checked_add(recipient_len) {
        Some(v) => v,
        None => panic_with_error!(env, Error::BadManaPayload),
    };
    let payload_end = match payload_start.checked_add(MANA_PAYLOAD_LEN) {
        Some(v) => v,
        None => panic_with_error!(env, Error::BadManaPayload),
    };
    if message.len() != payload_end {
        panic_with_error!(env, Error::BadManaPayload);
    }
    // forwardRecipient must be this receptionist.
    if recipient_len != own_strkey.len() {
        panic_with_error!(env, Error::WrongForwardRecipient);
    }
    for i in 0..recipient_len {
        if message.get(recipient_start + i) != own_strkey.get(i) {
            panic_with_error!(env, Error::WrongForwardRecipient);
        }
    }
    // Mana payload: "MANA" + escrow contract id.
    let magic = [b'M', b'A', b'N', b'A'];
    for i in 0..4u32 {
        if message.get(payload_start + i) != Some(magic[i as usize]) {
            panic_with_error!(env, Error::BadManaPayload);
        }
    }
    let mut raw = [0u8; 56];
    for i in 0..56u32 {
        raw[i as usize] = message.get(payload_start + 4 + i).unwrap_or_else(|| {
            panic_with_error!(env, Error::BadManaPayload);
        });
    }
    if !valid_contract_strkey(&raw) {
        panic_with_error!(env, Error::BadManaPayload);
    }
    let escrow_str = String::from_bytes(env, &raw);
    let escrow = Address::from_string(&escrow_str);
    (escrow, expected7)
}

/// Validate a Stellar contract strkey without letting Address parsing
/// panic on malformed payload bytes. Contract strkeys are base32 for
/// version byte 16, 32 contract id bytes, and a CRC16 XMODEM checksum.
fn valid_contract_strkey(raw: &[u8; 56]) -> bool {
    let mut decoded = [0u8; 35];
    let mut buffer: u32 = 0;
    let mut bits: u32 = 0;
    let mut out = 0usize;
    for &c in raw.iter() {
        let value = match c {
            b'A'..=b'Z' => c - b'A',
            b'2'..=b'7' => c - b'2' + 26,
            _ => return false,
        } as u32;
        buffer = (buffer << 5) | value;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            if out >= decoded.len() {
                return false;
            }
            decoded[out] = (buffer >> bits) as u8;
            out += 1;
            buffer &= if bits == 0 { 0 } else { (1u32 << bits) - 1 };
        }
    }
    if out != decoded.len() || decoded[0] != 16 {
        return false;
    }
    let mut crc: u16 = 0;
    for &byte in decoded[..33].iter() {
        crc ^= (byte as u16) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 {
                (crc << 1) ^ 0x1021
            } else {
                crc << 1
            };
        }
    }
    crc.to_le_bytes() == [decoded[33], decoded[34]]
}

#[contract]
pub struct ManaReceptionist;

#[contractimpl]
impl ManaReceptionist {
    /// forwarder: Circle CctpForwarder. usdc: Stellar USDC SAC.
    /// own_strkey: this contract address as strkey bytes, exactly as it
    /// must appear in hook data. It is known before deploy from the
    /// deployer and salt, and checked here on every receive.
    pub fn __constructor(
        env: Env,
        forwarder: Address,
        usdc: Address,
        own_strkey: String,
        owner: Address,
    ) {
        env.storage().instance().set(&DataKey::Forwarder, &forwarder);
        env.storage().instance().set(&DataKey::Usdc, &usdc);
        env.storage()
            .instance()
            .set(&DataKey::OwnStrkey, &own_strkey.to_bytes());
        env.storage().instance().set(&DataKey::Owner, &owner);
        env.storage().instance().extend_ttl(50_000, 600_000);
    }

    /// Finish a CCTP delivery into a Mana escrow. Anyone may submit the
    /// attested message; Circle attestation and nonce checks inside
    /// mint_and_forward stop forgery and replay. Any failure reverts
    /// the whole invocation, mint included, so the message stays
    /// usable until the escrow is ready.
    pub fn receive(env: Env, message: Bytes, attestation: Bytes) -> ReceiveOutcome {
        let forwarder: Address = env.storage().instance().get(&DataKey::Forwarder).unwrap();
        let usdc: Address = env.storage().instance().get(&DataKey::Usdc).unwrap();
        let own_strkey: Bytes = env.storage().instance().get(&DataKey::OwnStrkey).unwrap();

        let (escrow, expected) = parse_message(&env, &message, &own_strkey);

        let token = TokenClient::new(&env, &usdc);
        let before = token.balance(&env.current_contract_address());
        ForwarderClient::new(&env, &forwarder).mint_and_forward(&message, &attestation);
        let after = token.balance(&env.current_contract_address());
        let arrived = after - before;
        if arrived <= 0 {
            panic_with_error!(&env, Error::NothingArrived);
        }
        if arrived != expected {
            panic_with_error!(&env, Error::AmountMismatch);
        }

        token.transfer(&env.current_contract_address(), &escrow, &arrived);
        let funding = EscrowClient::new(&env, &escrow).sync_funding();

        env.storage().instance().extend_ttl(50_000, 600_000);
        env.events().publish(
            (symbol_short!("cctp_in"),),
            (escrow.clone(), arrived, funding.code, funding.shortfall),
        );
        ReceiveOutcome {
            escrow,
            arrived,
            funding_code: funding.code,
            shortfall: funding.shortfall,
        }
    }

    /// Sweep tokens sent directly here outside receive, back to owner.
    /// Receive is atomic, so direct sends are mistakes with no recorded
    /// escrow. Only owner can sweep and payout only goes to owner.
    pub fn sweep(env: Env, asset: Address) -> i128 {
        let owner: Address = env.storage().instance().get(&DataKey::Owner).unwrap();
        owner.require_auth();
        let token = TokenClient::new(&env, &asset);
        let amount = token.balance(&env.current_contract_address());
        if amount > 0 {
            token.transfer(&env.current_contract_address(), &owner, &amount);
            env.events()
                .publish((symbol_short!("swept"),), (owner, asset, amount));
        }
        env.storage().instance().extend_ttl(50_000, 600_000);
        amount
    }

    pub fn get_owner(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Owner).unwrap()
    }

    pub fn get_forwarder(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Forwarder).unwrap()
    }

    pub fn get_usdc(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Usdc).unwrap()
    }
}

#[cfg(test)]
mod test;
