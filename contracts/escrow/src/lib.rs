//! Mana escrow: one contract instance per deal.
//!
//! A sender proposes terms, the recipient accepts them onchain, then the
//! sender deposits a regulated Stellar asset (held through its Stellar
//! Asset Contract). Before any release the contract reads its real token
//! balance. If the issuer clawed part of the balance back, release refuses
//! with the exact shortfall and the escrow enters a cure state: the sender
//! can top up inside the cure window both sides agreed, or the remaining
//! money follows the refund rule agreed at creation. A separate arbiter
//! panel contract can decide disputes, but it can only divide money
//! between sender and recipient, and it cannot override a clawback
//! shortfall while a cure window is still open. Referees cannot hold
//! money hostage by silence either: every dispute carries a deadline
//! from the terms, and if the panel has not decided by then, the
//! default rule both sides agreed executes.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, symbol_short,
    token::{StellarAssetClient, TokenClient},
    Address, Env,
};

pub const MIN_CURE_WINDOW_SECS: u64 = 60;
pub const MAX_CURE_WINDOW_SECS: u64 = 30 * 24 * 60 * 60;
pub const MIN_DISPUTE_WINDOW_SECS: u64 = 60;
pub const MAX_DISPUTE_WINDOW_SECS: u64 = 30 * 24 * 60 * 60;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 2,
    InvalidParties = 3,
    InvalidCureWindow = 4,
    InvalidDeadline = 5,
    WrongState = 7,
    NotAuthorizedCaller = 8,
    CureWindowClosed = 9,
    CureWindowStillOpen = 10,
    InvalidSplit = 11,
    NothingToPay = 12,
    SameAsset = 13,
    InvalidDisputeWindow = 14,
    DisputeWindowStillOpen = 15,
    DisputeWindowClosed = 16,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum State {
    Proposed = 0,
    Accepted = 1,
    Funded = 2,
    Cure = 3,
    Disputed = 4,
    Released = 5,
    Refunded = 6,
    Settled = 7,
    Cancelled = 8,
}

/// What happens to the remaining money if a clawback shortfall is not cured
/// inside the cure window. Agreed at creation, before deposit.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RefundRule {
    /// Remaining money returns to the sender.
    Sender = 0,
    /// The arbiter panel decides on the money that is actually there.
    Arbiter = 1,
    /// Remaining money goes to the recipient.
    Recipient = 2,
}

/// What happens if the referee panel does not reach a decision inside
/// the dispute window. Chosen by the sender at creation and accepted by
/// the recipient in the terms, before deposit. Referees cannot hold
/// money hostage by silence: when the window closes with no decision,
/// this rule executes.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum TimeoutRule {
    /// All remaining money returns to the sender.
    Sender = 0,
    /// All remaining money goes to the recipient.
    Recipient = 1,
    /// Remaining money splits 50/50 between recipient and sender.
    Split = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub sender: Address,
    pub recipient: Address,
    pub arbiter: Address,
    pub token: Address,
    pub amount: i128,
    pub cure_window_secs: u64,
    pub deadline: u64,
    pub refund_rule: RefundRule,
    pub dispute_window_secs: u64,
    pub timeout_rule: TimeoutRule,
}

/// Result of a release attempt. Release never silently underpays: either
/// the full locked amount moves (code 0), or nothing moves and the exact
/// reason comes back.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReleaseOutcome {
    /// 0 released, 1 clawback shortfall, 2 recipient frozen,
    /// 3 escrow itself frozen.
    pub code: u32,
    /// Exact missing amount when code is 1, otherwise 0.
    pub shortfall: i128,
    /// Amount paid to the recipient when code is 0, otherwise 0.
    pub paid: i128,
}

/// Result of syncing funding from real balance (CCTP arrival path).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FundingOutcome {
    /// 0 fully funded, 1 short arrival in cure, 2 over arrival funded.
    pub code: u32,
    pub balance: i128,
    pub shortfall: i128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Terms,
    State,
    CureDeadline,
    DisputeDeadline,
    PendingRecipient,
    PendingSender,
}

fn terms(env: &Env) -> Terms {
    env.storage().instance().get(&DataKey::Terms).unwrap()
}

fn state(env: &Env) -> State {
    env.storage().instance().get(&DataKey::State).unwrap()
}

fn set_state(env: &Env, s: State) {
    env.storage().instance().set(&DataKey::State, &s);
}

fn extend_ttl(env: &Env) {
    env.storage().instance().extend_ttl(50_000, 600_000);
}

fn token_balance(env: &Env, t: &Terms) -> i128 {
    TokenClient::new(env, &t.token).balance(&env.current_contract_address())
}

/// Money this escrow may pay out: never more than the locked amount, even
/// if extra tokens were sent to the contract address by mistake.
fn payable(env: &Env, t: &Terms) -> i128 {
    let bal = token_balance(env, t);
    if bal > t.amount {
        t.amount
    } else {
        bal
    }
}

fn pay(env: &Env, t: &Terms, to: &Address, amount: i128) {
    if amount > 0 {
        TokenClient::new(env, &t.token).transfer(&env.current_contract_address(), to, &amount);
    }
}

/// Money that must stay in the escrow for the deal itself. While the deal
/// is live, in any state before a final payout, the full locked amount is
/// reserved: it is what the recipient is owed, what a cure top up is
/// measured against, and what a panel split divides. That includes the
/// proposed and accepted states, so a funding arrival that landed early
/// cannot be swept away before sync_funding records it. After a final
/// state (released, refunded, settled, cancelled) the deal owes nothing,
/// so nothing is reserved and every remaining token is surplus.
fn pending(env: &Env, recipient: bool) -> i128 {
    let key = if recipient { DataKey::PendingRecipient } else { DataKey::PendingSender };
    env.storage().instance().get(&key).unwrap_or(0)
}

fn set_pending(env: &Env, recipient: bool, amount: i128) {
    let key = if recipient { DataKey::PendingRecipient } else { DataKey::PendingSender };
    if amount > 0 {
        env.storage().instance().set(&key, &amount);
    } else {
        env.storage().instance().remove(&key);
    }
}

/// Pay one side if issuer authorization allows it. If that side or this
/// escrow is frozen, record the exact share as pending instead of
/// reverting the whole split. The other side still gets paid, and the
/// frozen share stays reserved until claim_pending can move it.
fn pay_or_pending(env: &Env, t: &Terms, recipient: bool, amount: i128) -> i128 {
    if amount <= 0 {
        return 0;
    }
    let to = if recipient { &t.recipient } else { &t.sender };
    let sac = StellarAssetClient::new(env, &t.token);
    if sac.authorized(to) && sac.authorized(&env.current_contract_address()) {
        pay(env, t, to, amount);
        amount
    } else {
        set_pending(env, recipient, pending(env, recipient) + amount);
        env.events().publish((symbol_short!("pending"),), (to.clone(), amount));
        0
    }
}

fn reserved(env: &Env, t: &Terms) -> i128 {
    match state(env) {
        State::Released | State::Refunded | State::Settled | State::Cancelled => {
            pending(env, true) + pending(env, false)
        }
        _ => t.amount,
    }
}

/// Surplus of the escrow asset: balance above the reserved amount. This
/// is money that is not part of the deal, from an over deposit, an over
/// arrival, or a mistaken extra send, and it must never stay stuck.
fn surplus(env: &Env, t: &Terms) -> i128 {
    let bal = token_balance(env, t);
    let keep = reserved(env, t);
    if bal > keep {
        bal - keep
    } else {
        0
    }
}

#[contract]
pub struct ManaEscrow;

#[contractimpl]
impl ManaEscrow {
    /// Create one escrow for one deal. The sender proposes the terms here;
    /// nothing moves until the recipient accepts and the sender deposits.
    pub fn __constructor(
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
    ) {
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        if sender == recipient || arbiter == sender || arbiter == recipient {
            panic_with_error!(&env, Error::InvalidParties);
        }
        if !(MIN_CURE_WINDOW_SECS..=MAX_CURE_WINDOW_SECS).contains(&cure_window_secs) {
            panic_with_error!(&env, Error::InvalidCureWindow);
        }
        if deadline <= env.ledger().timestamp() {
            panic_with_error!(&env, Error::InvalidDeadline);
        }
        if !(MIN_DISPUTE_WINDOW_SECS..=MAX_DISPUTE_WINDOW_SECS).contains(&dispute_window_secs) {
            panic_with_error!(&env, Error::InvalidDisputeWindow);
        }
        let t = Terms {
            sender,
            recipient,
            arbiter,
            token,
            amount,
            cure_window_secs,
            deadline,
            refund_rule,
            dispute_window_secs,
            timeout_rule,
        };
        env.storage().instance().set(&DataKey::Terms, &t);
        set_state(&env, State::Proposed);
        extend_ttl(&env);
        env.events().publish(
            (symbol_short!("proposed"),),
            (
                t.sender.clone(),
                t.recipient.clone(),
                t.amount,
                t.cure_window_secs,
                t.dispute_window_secs,
            ),
        );
    }

    /// Recipient accepts the exact terms, including the cure window and
    /// refund rule. Deposit is impossible before this.
    pub fn accept(env: Env) {
        let t = terms(&env);
        t.recipient.require_auth();
        if state(&env) != State::Proposed {
            panic_with_error!(&env, Error::WrongState);
        }
        set_state(&env, State::Accepted);
        extend_ttl(&env);
        env.events()
            .publish((symbol_short!("accepted"),), (t.recipient, t.amount));
    }

    /// Sender deposits the full locked amount after acceptance.
    pub fn deposit(env: Env) {
        let t = terms(&env);
        t.sender.require_auth();
        if state(&env) != State::Accepted {
            panic_with_error!(&env, Error::WrongState);
        }
        TokenClient::new(&env, &t.token).transfer(
            &t.sender,
            &env.current_contract_address(),
            &t.amount,
        );
        set_state(&env, State::Funded);
        extend_ttl(&env);
        env.events()
            .publish((symbol_short!("deposited"),), (t.sender, t.amount));
    }

    /// Mark funding from the real token balance. Used by the CCTP
    /// receptionist after it forwards minted USDC into this escrow in
    /// the same invocation, and safe for anyone to call: it only reads
    /// the balance and moves state to match it. Full arrival funds the
    /// deal, short arrival enters the same cure state as a clawback
    /// shortfall, over arrival funds with payout capped at the locked
    /// amount. A second arrival during cure can complete funding.
    pub fn sync_funding(env: Env) -> FundingOutcome {
        let t = terms(&env);
        let s = state(&env);
        if s != State::Accepted && s != State::Cure {
            panic_with_error!(&env, Error::WrongState);
        }
        let bal = token_balance(&env, &t);
        if bal <= 0 {
            panic_with_error!(&env, Error::NothingToPay);
        }
        let now = env.ledger().timestamp();
        if bal < t.amount {
            let shortfall = t.amount - bal;
            if s != State::Cure {
                set_state(&env, State::Cure);
                env.storage()
                    .instance()
                    .set(&DataKey::CureDeadline, &(now + t.cure_window_secs));
            }
            extend_ttl(&env);
            env.events()
                .publish((symbol_short!("shortfall"),), (shortfall, bal, t.amount));
            return FundingOutcome { code: 1, balance: bal, shortfall };
        }
        set_state(&env, State::Funded);
        env.storage().instance().remove(&DataKey::CureDeadline);
        extend_ttl(&env);
        let code = if bal > t.amount { 2 } else { 0 };
        env.events()
            .publish((symbol_short!("funded"),), (bal, t.amount, code));
        FundingOutcome { code, balance: bal, shortfall: 0 }
    }

    /// Recipient rejects the deal before accepting. No money has moved
    /// yet, deposit stays blocked forever after this.
    pub fn reject(env: Env) {
        let t = terms(&env);
        t.recipient.require_auth();
        if state(&env) != State::Proposed {
            panic_with_error!(&env, Error::WrongState);
        }
        set_state(&env, State::Cancelled);
        extend_ttl(&env);
        env.events().publish((symbol_short!("rejected"),), t.recipient);
    }

    /// Sender cancels before deposit. No money has moved yet.
    pub fn cancel(env: Env) {
        let t = terms(&env);
        t.sender.require_auth();
        let s = state(&env);
        if s != State::Proposed && s != State::Accepted {
            panic_with_error!(&env, Error::WrongState);
        }
        set_state(&env, State::Cancelled);
        extend_ttl(&env);
        env.events().publish((symbol_short!("cancelled"),), t.sender);
    }

    /// Attempt release to the recipient.
    ///
    /// Caller: the sender at any time after deposit, or the recipient
    /// after the deadline if the sender went silent.
    ///
    /// Checks, in order: real balance still covers the locked amount
    /// (clawback check), recipient is authorized to hold the asset,
    /// this escrow is authorized (not frozen). Any failure pays nothing
    /// and returns the exact reason. A shortfall moves the escrow into
    /// the cure state and starts the cure clock on first detection.
    pub fn release(env: Env, caller: Address) -> ReleaseOutcome {
        let t = terms(&env);
        caller.require_auth();
        let s = state(&env);
        if s != State::Funded && s != State::Cure {
            panic_with_error!(&env, Error::WrongState);
        }
        let now = env.ledger().timestamp();
        let allowed = caller == t.sender || (caller == t.recipient && now >= t.deadline);
        if !allowed {
            panic_with_error!(&env, Error::NotAuthorizedCaller);
        }

        let bal = token_balance(&env, &t);
        if bal < t.amount {
            let shortfall = t.amount - bal;
            if s != State::Cure {
                set_state(&env, State::Cure);
                env.storage()
                    .instance()
                    .set(&DataKey::CureDeadline, &(now + t.cure_window_secs));
            }
            extend_ttl(&env);
            env.events()
                .publish((symbol_short!("shortfall"),), (shortfall, bal, t.amount));
            return ReleaseOutcome {
                code: 1,
                shortfall,
                paid: 0,
            };
        }

        let sac = StellarAssetClient::new(&env, &t.token);
        if !sac.authorized(&t.recipient) {
            env.events()
                .publish((symbol_short!("frozen"),), (t.recipient.clone(),));
            return ReleaseOutcome {
                code: 2,
                shortfall: 0,
                paid: 0,
            };
        }
        if !sac.authorized(&env.current_contract_address()) {
            env.events()
                .publish((symbol_short!("frozen"),), (env.current_contract_address(),));
            return ReleaseOutcome {
                code: 3,
                shortfall: 0,
                paid: 0,
            };
        }

        pay(&env, &t, &t.recipient, t.amount);
        set_state(&env, State::Released);
        extend_ttl(&env);
        env.events()
            .publish((symbol_short!("released"),), (t.recipient, t.amount));
        ReleaseOutcome {
            code: 0,
            shortfall: 0,
            paid: t.amount,
        }
    }

    /// Sender tops up during the cure window to fix a clawback shortfall.
    /// Returns the remaining shortfall after the top up (0 when cured).
    pub fn top_up(env: Env, amount: i128) -> i128 {
        let t = terms(&env);
        t.sender.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        if state(&env) != State::Cure {
            panic_with_error!(&env, Error::WrongState);
        }
        let cure_deadline: u64 = env
            .storage()
            .instance()
            .get(&DataKey::CureDeadline)
            .unwrap_or(0);
        if env.ledger().timestamp() > cure_deadline {
            panic_with_error!(&env, Error::CureWindowClosed);
        }
        TokenClient::new(&env, &t.token).transfer(
            &t.sender,
            &env.current_contract_address(),
            &amount,
        );
        let bal = token_balance(&env, &t);
        let remaining = if bal >= t.amount { 0 } else { t.amount - bal };
        if remaining == 0 {
            set_state(&env, State::Funded);
            env.storage().instance().remove(&DataKey::CureDeadline);
            env.events()
                .publish((symbol_short!("cured"),), (t.sender, amount, bal));
        } else {
            env.events()
                .publish((symbol_short!("topup"),), (t.sender, amount, remaining));
        }
        extend_ttl(&env);
        remaining
    }

    /// Anyone can close an expired cure window. The remaining money then
    /// follows the refund rule agreed at creation. With the arbiter rule
    /// the escrow moves to Disputed and the panel decides on what is left.
    pub fn expire_cure(env: Env) {
        let t = terms(&env);
        if state(&env) != State::Cure {
            panic_with_error!(&env, Error::WrongState);
        }
        let cure_deadline: u64 = env
            .storage()
            .instance()
            .get(&DataKey::CureDeadline)
            .unwrap_or(0);
        if env.ledger().timestamp() <= cure_deadline {
            panic_with_error!(&env, Error::CureWindowStillOpen);
        }
        let remaining = payable(&env, &t);
        if remaining <= 0 {
            // 100 percent clawback: nothing left to decide or pay.
            // Finalize instead of opening a dispute that can never settle.
            set_state(&env, State::Refunded);
            env.events()
                .publish((symbol_short!("refunded"),), (t.sender.clone(), 0i128));
            extend_ttl(&env);
            return;
        }
        match t.refund_rule {
            RefundRule::Sender => {
                pay_or_pending(&env, &t, false, remaining);
                set_state(&env, State::Refunded);
                env.events()
                    .publish((symbol_short!("refunded"),), (t.sender, remaining));
            }
            RefundRule::Recipient => {
                pay_or_pending(&env, &t, true, remaining);
                set_state(&env, State::Released);
                env.events()
                    .publish((symbol_short!("released"),), (t.recipient, remaining));
            }
            RefundRule::Arbiter => {
                set_state(&env, State::Disputed);
                env.events()
                    .publish((symbol_short!("disputed"),), (remaining,));
                open_panel_dispute(&env, &t);
            }
        }
        extend_ttl(&env);
    }

    /// Sender or recipient opens a dispute. Blocked while a cure window
    /// is still open, so the panel can never override a clawback
    /// shortfall that the sender still has time to cure.
    /// Returns 0 when dispute opened, 1 when an undetected clawback
    /// shortfall was found and cure opened instead, 2 when expired cure
    /// was closed by the agreed refund rule.
    pub fn dispute(env: Env, caller: Address) -> u32 {
        let t = terms(&env);
        caller.require_auth();
        if caller != t.sender && caller != t.recipient {
            panic_with_error!(&env, Error::NotAuthorizedCaller);
        }
        let s = state(&env);
        if s == State::Cure {
            let cure_deadline: u64 = env
                .storage()
                .instance()
                .get(&DataKey::CureDeadline)
                .unwrap_or(0);
            if env.ledger().timestamp() <= cure_deadline {
                panic_with_error!(&env, Error::CureWindowStillOpen);
            }
            // Cure expired: close it by the agreed rule instead.
            drop(t);
            Self::expire_cure(env);
            return 2;
        }
        if s != State::Funded {
            panic_with_error!(&env, Error::WrongState);
        }
        let bal = token_balance(&env, &t);
        if bal < t.amount {
            // Undetected clawback: cure first. Panel cannot bypass the
            // cure window by disputing before release detects shortfall.
            let shortfall = t.amount - bal;
            set_state(&env, State::Cure);
            env.storage().instance().set(
                &DataKey::CureDeadline,
                &(env.ledger().timestamp() + t.cure_window_secs),
            );
            extend_ttl(&env);
            env.events()
                .publish((symbol_short!("shortfall"),), (shortfall, bal, t.amount));
            return 1;
        }
        set_state(&env, State::Disputed);
        extend_ttl(&env);
        env.events()
            .publish((symbol_short!("disputed"),), (payable(&env, &t),));
        open_panel_dispute(&env, &t);
        0
    }

    /// Panel decision, called only by the arbiter contract named in the
    /// terms. recipient_bps is the recipient share in basis points
    /// (10000 release all, 0 refund all, anything between is a split).
    /// Payouts go only to the stored sender and recipient addresses, so
    /// the arbiter can never pay itself.
    pub fn apply_decision(env: Env, recipient_bps: u32) {
        let t = terms(&env);
        t.arbiter.require_auth();
        if state(&env) != State::Disputed {
            panic_with_error!(&env, Error::WrongState);
        }
        if recipient_bps > 10_000 {
            panic_with_error!(&env, Error::InvalidSplit);
        }
        if env.ledger().timestamp() > dispute_deadline(&env) {
            // Panel had its window. After it closes only the timeout
            // rule both sides agreed can settle the dispute.
            panic_with_error!(&env, Error::DisputeWindowClosed);
        }
        let total = payable(&env, &t);
        let to_recipient = total * recipient_bps as i128 / 10_000;
        let to_sender = total - to_recipient;
        pay_or_pending(&env, &t, true, to_recipient);
        pay_or_pending(&env, &t, false, to_sender);
        let new_state = if recipient_bps == 10_000 {
            State::Released
        } else if recipient_bps == 0 {
            State::Refunded
        } else {
            State::Settled
        };
        set_state(&env, new_state);
        extend_ttl(&env);
        env.events().publish(
            (symbol_short!("decision"),),
            (recipient_bps, to_recipient, to_sender),
        );
    }

    /// Anyone can settle a dispute the panel left undecided past its
    /// deadline. Referees cannot hold money hostage by silence: the
    /// default rule chosen at creation and accepted by the recipient
    /// executes, refund to sender, release to recipient, or split
    /// 50/50. Partial votes do not block this, only a decision inside
    /// the window wins. Payouts go only to the stored sender and
    /// recipient addresses, never the caller and never the arbiter.
    /// Returns the amount paid to the recipient.
    pub fn expire_dispute(env: Env) -> i128 {
        let t = terms(&env);
        if state(&env) != State::Disputed {
            panic_with_error!(&env, Error::WrongState);
        }
        if env.ledger().timestamp() <= dispute_deadline(&env) {
            panic_with_error!(&env, Error::DisputeWindowStillOpen);
        }
        let total = payable(&env, &t);
        let (to_recipient, new_state) = match t.timeout_rule {
            TimeoutRule::Sender => (0, State::Refunded),
            TimeoutRule::Recipient => (total, State::Released),
            TimeoutRule::Split => (total / 2, State::Settled),
        };
        let to_sender = total - to_recipient;
        pay_or_pending(&env, &t, true, to_recipient);
        pay_or_pending(&env, &t, false, to_sender);
        set_state(&env, new_state);
        extend_ttl(&env);
        env.events().publish(
            (symbol_short!("timeout"),),
            (t.timeout_rule, to_recipient, to_sender),
        );
        to_recipient
    }

    /// Pay any frozen split shares that can move now. Anyone may call;
    /// money only goes to stored sender and recipient. Returns total
    /// paid by this call. Still frozen shares stay pending and reserved.
    pub fn claim_pending(env: Env) -> i128 {
        let t = terms(&env);
        let pending_recipient = pending(&env, true);
        let pending_sender = pending(&env, false);
        let total_pending = pending_recipient + pending_sender;
        if total_pending <= 0 {
            return 0;
        }
        // Post settlement clawback can leave balance below total pending.
        // Allocate what is actually there in the same ratio as the two
        // pending shares. Each share is handled independently: a frozen
        // share is left exactly as recorded, with no event, and never
        // blocks the other share. Any unpaid remainder stays pending
        // and reserved if money later returns to the escrow.
        let balance = token_balance(&env, &t);
        if balance <= 0 {
            return 0;
        }
        let sac = StellarAssetClient::new(&env, &t.token);
        let escrow_authorized = sac.authorized(&env.current_contract_address());
        let recipient_payable = escrow_authorized && sac.authorized(&t.recipient);
        let sender_payable = escrow_authorized && sac.authorized(&t.sender);
        // Floor allocations can leave one stroop unallocated when the
        // balance is below total pending. Give that stroop to the payable
        // share with the largest fractional remainder, recipient on a tie,
        // so a tiny balance does not sit in escrow forever. A frozen share
        // keeps its floor allocation reserved and untouched.
        let mut allocations = [pending_recipient, pending_sender];
        if balance < total_pending {
            allocations = [
                balance * pending_recipient / total_pending,
                balance * pending_sender / total_pending,
            ];
            let dust = balance - allocations[0] - allocations[1];
            if dust > 0 {
                let recipient_remainder = balance * pending_recipient % total_pending;
                let sender_remainder = balance * pending_sender % total_pending;
                let dust_to_recipient = if recipient_payable && sender_payable {
                    recipient_remainder >= sender_remainder
                } else {
                    recipient_payable
                };
                if dust_to_recipient && recipient_payable {
                    allocations[0] += dust;
                } else if sender_payable {
                    allocations[1] += dust;
                }
            }
        }
        let mut paid_total = 0i128;
        let mut balance_left = balance;
        for (index, (recipient, amount)) in
            [(true, pending_recipient), (false, pending_sender)].into_iter().enumerate()
        {
            if amount <= 0 || balance_left <= 0 {
                continue;
            }
            let to = if recipient { &t.recipient } else { &t.sender };
            if (recipient && !recipient_payable) || (!recipient && !sender_payable) {
                continue;
            }
            let allocation = allocations[index];
            let payable_now = core::cmp::min(amount, core::cmp::min(allocation, balance_left));
            if payable_now <= 0 {
                continue;
            }
            set_pending(&env, recipient, amount - payable_now);
            pay(&env, &t, to, payable_now);
            balance_left -= payable_now;
            paid_total += payable_now;
            env.events()
                .publish((symbol_short!("claimed"),), (to.clone(), payable_now));
        }
        extend_ttl(&env);
        paid_total
    }

    pub fn get_pending_recipient(env: Env) -> i128 {
        pending(&env, true)
    }

    pub fn get_pending_sender(env: Env) -> i128 {
        pending(&env, false)
    }

    /// Sweep surplus of the escrow asset back to the sender. Nothing
    /// stays stuck: while the deal is live, any balance above the full
    /// locked amount is surplus and comes back; after a final state,
    /// every remaining token is surplus and comes back. Anyone may call
    /// this, the payout only ever goes to the stored sender address,
    /// never the caller and never the arbiter. Sweep can never touch
    /// money owed to the recipient, cure top ups, or panel split
    /// amounts, because the full locked amount stays reserved until
    /// the deal reaches a final state. Returns the amount swept, 0
    /// when there is no surplus.
    pub fn sweep(env: Env) -> i128 {
        let t = terms(&env);
        let amount = surplus(&env, &t);
        if amount > 0 {
            pay(&env, &t, &t.sender, amount);
            env.events()
                .publish((symbol_short!("swept"),), (t.sender.clone(), amount));
        }
        extend_ttl(&env);
        amount
    }

    /// Sweep a different asset sent to this escrow by mistake, back to
    /// the sender. The escrow asset itself is refused here, it goes
    /// through sweep so the locked amount stays protected. A wrong
    /// asset is never part of the deal, so it can be swept at any time,
    /// by anyone, and the payout only ever goes to the stored sender
    /// address. Returns the amount swept, 0 when none is held.
    pub fn sweep_other(env: Env, asset: Address) -> i128 {
        let t = terms(&env);
        if asset == t.token {
            panic_with_error!(&env, Error::SameAsset);
        }
        let client = TokenClient::new(&env, &asset);
        let amount = client.balance(&env.current_contract_address());
        if amount > 0 {
            client.transfer(&env.current_contract_address(), &t.sender, &amount);
            env.events().publish(
                (symbol_short!("sweptoth"),),
                (t.sender.clone(), asset, amount),
            );
        }
        extend_ttl(&env);
        amount
    }

    /// Surplus of the escrow asset right now, the amount sweep would
    /// return to the sender if called now.
    pub fn get_surplus(env: Env) -> i128 {
        surplus(&env, &terms(&env))
    }

    pub fn get_terms(env: Env) -> Terms {
        terms(&env)
    }

    pub fn get_state(env: Env) -> State {
        state(&env)
    }

    pub fn get_dispute_deadline(env: Env) -> u64 {
        dispute_deadline(&env)
    }

    pub fn get_cure_deadline(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::CureDeadline)
            .unwrap_or(0)
    }

    /// Real token balance of this escrow right now.
    pub fn get_balance(env: Env) -> i128 {
        token_balance(&env, &terms(&env))
    }

    /// Exact clawback shortfall right now (0 when fully covered).
    pub fn get_shortfall(env: Env) -> i128 {
        match state(&env) {
            State::Funded | State::Cure | State::Disputed => {}
            _ => return 0,
        }
        let t = terms(&env);
        let bal = token_balance(&env, &t);
        if bal >= t.amount {
            0
        } else {
            t.amount - bal
        }
    }
}

/// Interface of the arbiter panel contract, used to register a dispute.
#[soroban_sdk::contractclient(name = "ArbiterClient")]
pub trait ArbiterInterface {
    fn open_dispute(env: Env, escrow: Address);
}

fn open_panel_dispute(env: &Env, t: &Terms) {
    // The dispute clock starts when the dispute opens. If the panel has
    // not decided by this deadline, the timeout rule in the terms runs.
    let dispute_deadline = env.ledger().timestamp() + t.dispute_window_secs;
    env.storage()
        .instance()
        .set(&DataKey::DisputeDeadline, &dispute_deadline);
    env.events()
        .publish((symbol_short!("dispclock"),), (dispute_deadline,));
    ArbiterClient::new(env, &t.arbiter).open_dispute(&env.current_contract_address());
}

fn dispute_deadline(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&DataKey::DisputeDeadline)
        .unwrap_or(0)
}

#[cfg(test)]
mod test;
