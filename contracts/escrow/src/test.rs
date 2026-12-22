use super::*;
use mana_arbiter::{ManaArbiter, ManaArbiterClient};
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, Env,
};

const AMOUNT: i128 = 100_0000000;

struct Setup {
    env: Env,
    token: Address,
    sender: Address,
    recipient: Address,
    arbiter: Address,
    referees: [Address; 3],
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_700_000_000);
    let issuer_admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer_admin.clone());
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    sac.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
    let token = sac.address();
    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    let referees = [
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    ];
    let arbiter = env.register(
        ManaArbiter,
        (referees[0].clone(), referees[1].clone(), referees[2].clone()),
    );
    StellarAssetClient::new(&env, &token).mint(&sender, &(AMOUNT * 10));
    Setup { env, token, sender, recipient, arbiter, referees }
}

fn new_escrow(s: &Setup, refund_rule: RefundRule) -> (Address, ManaEscrowClient<'_>) {
    new_escrow_timeout(s, refund_rule, TimeoutRule::Sender)
}

fn new_escrow_timeout(
    s: &Setup,
    refund_rule: RefundRule,
    timeout_rule: TimeoutRule,
) -> (Address, ManaEscrowClient<'_>) {
    let deadline = s.env.ledger().timestamp() + 7 * 24 * 3600;
    let addr = s.env.register(
        ManaEscrow,
        (
            s.sender.clone(),
            s.recipient.clone(),
            s.arbiter.clone(),
            s.token.clone(),
            AMOUNT,
            3600u64,
            deadline,
            refund_rule,
            3600u64,
            timeout_rule,
        ),
    );
    let client = ManaEscrowClient::new(&s.env, &addr);
    (addr, client)
}

fn funded_timeout(
    s: &Setup,
    refund_rule: RefundRule,
    timeout_rule: TimeoutRule,
) -> (Address, ManaEscrowClient<'_>) {
    let (addr, client) = new_escrow_timeout(s, refund_rule, timeout_rule);
    client.accept();
    client.deposit();
    (addr, client)
}

fn funded(s: &Setup, refund_rule: RefundRule) -> (Address, ManaEscrowClient<'_>) {
    let (addr, client) = new_escrow(s, refund_rule);
    client.accept();
    client.deposit();
    (addr, client)
}

fn balance(s: &Setup, who: &Address) -> i128 {
    TokenClient::new(&s.env, &s.token).balance(who)
}

#[test]
fn happy_path_propose_accept_deposit_release() {
    let s = setup();
    let (addr, escrow) = new_escrow(&s, RefundRule::Sender);
    assert_eq!(escrow.get_state(), State::Proposed);
    assert!(escrow.try_deposit().is_err());
    escrow.accept();
    assert_eq!(escrow.get_state(), State::Accepted);
    escrow.deposit();
    assert_eq!(escrow.get_state(), State::Funded);
    assert_eq!(balance(&s, &addr), AMOUNT);
    let outcome = escrow.release(&s.sender);
    assert_eq!(outcome.code, 0);
    assert_eq!(outcome.paid, AMOUNT);
    assert_eq!(balance(&s, &s.recipient), AMOUNT);
    assert_eq!(escrow.get_state(), State::Released);
}

#[test]
fn clawback_shortfall_refuses_then_cure_then_release() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Sender);
    StellarAssetClient::new(&s.env, &s.token).clawback(&addr, &(30_0000000));
    assert_eq!(escrow.get_balance(), 70_0000000);
    assert_eq!(escrow.get_shortfall(), 30_0000000);
    let outcome = escrow.release(&s.sender);
    assert_eq!(outcome.code, 1);
    assert_eq!(outcome.shortfall, 30_0000000);
    assert_eq!(outcome.paid, 0);
    assert_eq!(balance(&s, &s.recipient), 0);
    assert_eq!(escrow.get_state(), State::Cure);
    assert!(escrow.get_cure_deadline() > s.env.ledger().timestamp());
    assert_eq!(escrow.top_up(&(10_0000000)), 20_0000000);
    assert_eq!(escrow.get_state(), State::Cure);
    assert_eq!(escrow.top_up(&(20_0000000)), 0);
    assert_eq!(escrow.get_state(), State::Funded);
    let outcome = escrow.release(&s.sender);
    assert_eq!(outcome.code, 0);
    assert_eq!(balance(&s, &s.recipient), AMOUNT);
}

#[test]
fn cure_expiry_refunds_remaining_to_sender() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Sender);
    StellarAssetClient::new(&s.env, &s.token).clawback(&addr, &(30_0000000));
    assert_eq!(escrow.release(&s.sender).code, 1);
    assert!(escrow.try_expire_cure().is_err());
    let sender_before = balance(&s, &s.sender);
    s.env.ledger().set_timestamp(escrow.get_cure_deadline() + 1);
    escrow.expire_cure();
    assert_eq!(escrow.get_state(), State::Refunded);
    assert_eq!(balance(&s, &s.sender), sender_before + 70_0000000);
    assert_eq!(balance(&s, &s.recipient), 0);
}

#[test]
fn dispute_panel_split_two_of_three() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Arbiter);
    escrow.dispute(&s.recipient);
    assert_eq!(escrow.get_state(), State::Disputed);
    let panel = ManaArbiterClient::new(&s.env, &s.arbiter);
    assert!(!panel.vote(&addr, &s.referees[0], &10_000));
    assert!(!panel.vote(&addr, &s.referees[1], &6_000));
    let sender_before = balance(&s, &s.sender);
    assert!(panel.vote(&addr, &s.referees[2], &6_000));
    assert_eq!(escrow.get_state(), State::Settled);
    assert_eq!(balance(&s, &s.recipient), 60_0000000);
    assert_eq!(balance(&s, &s.sender), sender_before + 40_0000000);
    assert_eq!(balance(&s, &s.arbiter), 0);
    for r in &s.referees {
        assert_eq!(balance(&s, r), 0);
    }
}

#[test]
fn arbiter_cannot_pay_itself_and_non_referee_cannot_vote() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Arbiter);
    escrow.dispute(&s.sender);
    let panel = ManaArbiterClient::new(&s.env, &s.arbiter);
    let outsider = Address::generate(&s.env);
    assert!(panel.try_vote(&addr, &outsider, &10_000).is_err());
    assert!(panel.try_vote(&addr, &s.referees[0], &10_001).is_err());
    assert!(!panel.vote(&addr, &s.referees[0], &0));
    assert!(panel.vote(&addr, &s.referees[1], &0));
    assert_eq!(escrow.get_state(), State::Refunded);
    assert_eq!(balance(&s, &s.arbiter), 0);
    for r in &s.referees {
        assert_eq!(balance(&s, r), 0);
    }
}

#[test]
fn isolation_clawback_on_one_escrow_leaves_other_whole() {
    let s = setup();
    let (addr_a, escrow_a) = funded(&s, RefundRule::Sender);
    let (addr_b, escrow_b) = funded(&s, RefundRule::Sender);
    assert_ne!(addr_a, addr_b);
    StellarAssetClient::new(&s.env, &s.token).clawback(&addr_a, &(30_0000000));
    assert_eq!(escrow_b.get_shortfall(), 0);
    let outcome_b = escrow_b.release(&s.sender);
    assert_eq!(outcome_b.code, 0);
    assert_eq!(outcome_b.paid, AMOUNT);
    let outcome_a = escrow_a.release(&s.sender);
    assert_eq!(outcome_a.code, 1);
    assert_eq!(outcome_a.shortfall, 30_0000000);
}

#[test]
fn frozen_recipient_refuses_release_without_paying() {
    let s = setup();
    let (_addr, escrow) = funded(&s, RefundRule::Sender);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.recipient, &false);
    let outcome = escrow.release(&s.sender);
    assert_eq!(outcome.code, 2);
    assert_eq!(outcome.paid, 0);
    assert_eq!(escrow.get_state(), State::Funded);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.recipient, &true);
    assert_eq!(escrow.release(&s.sender).code, 0);
    assert_eq!(balance(&s, &s.recipient), AMOUNT);
}

#[test]
fn dispute_blocked_while_cure_window_open() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Arbiter);
    StellarAssetClient::new(&s.env, &s.token).clawback(&addr, &(30_0000000));
    assert_eq!(escrow.release(&s.sender).code, 1);
    assert!(escrow.try_dispute(&s.recipient).is_err());
    s.env.ledger().set_timestamp(escrow.get_cure_deadline() + 1);
    escrow.expire_cure();
    assert_eq!(escrow.get_state(), State::Disputed);
    let panel = ManaArbiterClient::new(&s.env, &s.arbiter);
    assert!(!panel.vote(&addr, &s.referees[0], &10_000));
    assert!(panel.vote(&addr, &s.referees[1], &10_000));
    assert_eq!(balance(&s, &s.recipient), 70_0000000);
}

#[test]
fn recipient_can_claim_after_deadline_sender_silent() {
    let s = setup();
    let (_addr, escrow) = funded(&s, RefundRule::Sender);
    assert!(escrow.try_release(&s.recipient).is_err());
    let deadline = escrow.get_terms().deadline;
    s.env.ledger().set_timestamp(deadline + 1);
    let outcome = escrow.release(&s.recipient);
    assert_eq!(outcome.code, 0);
    assert_eq!(balance(&s, &s.recipient), AMOUNT);
}

#[test]
#[should_panic]
fn invalid_cure_window_rejected() {
    let s = setup();
    let deadline = s.env.ledger().timestamp() + 3600;
    s.env.register(
        ManaEscrow,
        (
            s.sender.clone(),
            s.recipient.clone(),
            s.arbiter.clone(),
            s.token.clone(),
            AMOUNT,
            10u64,
            deadline,
            RefundRule::Sender,
            3600u64,
            TimeoutRule::Sender,
        ),
    );
}

#[test]
#[should_panic]
fn arbiter_equal_to_sender_rejected() {
    let s = setup();
    let deadline = s.env.ledger().timestamp() + 3600;
    s.env.register(
        ManaEscrow,
        (
            s.sender.clone(),
            s.recipient.clone(),
            s.sender.clone(),
            s.token.clone(),
            AMOUNT,
            3600u64,
            deadline,
            RefundRule::Sender,
            3600u64,
            TimeoutRule::Sender,
        ),
    );
}

#[test]
fn works_with_other_asset_without_clawback() {
    // A second, unrelated asset with no clawback flag. Judges can use any
    // Stellar asset through its SAC; MANAUSD is only the regulated demo asset.
    let s = setup();
    let other_admin = Address::generate(&s.env);
    let other_sac = s.env.register_stellar_asset_contract_v2(other_admin);
    let other_token = other_sac.address();
    StellarAssetClient::new(&s.env, &other_token).mint(&s.sender, &(AMOUNT * 3));
    let deadline = s.env.ledger().timestamp() + 7 * 24 * 3600;
    let addr = s.env.register(
        ManaEscrow,
        (
            s.sender.clone(),
            s.recipient.clone(),
            s.arbiter.clone(),
            other_token.clone(),
            AMOUNT,
            3600u64,
            deadline,
            RefundRule::Arbiter,
            3600u64,
            TimeoutRule::Split,
        ),
    );
    let escrow = ManaEscrowClient::new(&s.env, &addr);
    escrow.accept();
    escrow.deposit();
    // Dispute split works the same with this asset.
    escrow.dispute(&s.sender);
    let panel = ManaArbiterClient::new(&s.env, &s.arbiter);
    assert!(!panel.vote(&addr, &s.referees[0], &5_000));
    assert!(panel.vote(&addr, &s.referees[1], &5_000));
    assert_eq!(
        TokenClient::new(&s.env, &other_token).balance(&s.recipient),
        50_0000000
    );
    // And a plain release escrow with the same other asset.
    let addr2 = s.env.register(
        ManaEscrow,
        (
            s.sender.clone(),
            s.recipient.clone(),
            s.arbiter.clone(),
            other_token.clone(),
            AMOUNT,
            3600u64,
            deadline,
            RefundRule::Sender,
            3600u64,
            TimeoutRule::Sender,
        ),
    );
    let escrow2 = ManaEscrowClient::new(&s.env, &addr2);
    escrow2.accept();
    escrow2.deposit();
    assert_eq!(escrow2.release(&s.sender).code, 0);
    assert_eq!(
        TokenClient::new(&s.env, &other_token).balance(&s.recipient),
        150_0000000
    );
}

#[test]
fn sweep_over_deposit_excess_while_active() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Sender);
    // Extra 25 sent to the escrow by mistake on top of the locked 100.
    TokenClient::new(&s.env, &s.token).transfer(&s.sender, &addr, &(25_0000000));
    assert_eq!(escrow.get_balance(), 125_0000000);
    assert_eq!(escrow.get_surplus(), 25_0000000);
    let sender_before = balance(&s, &s.sender);
    assert_eq!(escrow.sweep(), 25_0000000);
    assert_eq!(balance(&s, &s.sender), sender_before + 25_0000000);
    assert_eq!(escrow.get_balance(), AMOUNT);
    assert_eq!(escrow.get_state(), State::Funded);
    // Deal still releases in full after the sweep.
    assert_eq!(escrow.release(&s.sender).paid, AMOUNT);
    assert_eq!(balance(&s, &s.recipient), AMOUNT);
}

#[test]
fn sweep_mistaken_second_asset_anytime() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Sender);
    let other_admin = Address::generate(&s.env);
    let other_sac = s.env.register_stellar_asset_contract_v2(other_admin);
    let other_token = other_sac.address();
    StellarAssetClient::new(&s.env, &other_token).mint(&s.sender, &(40_0000000));
    // Wrong asset sent to the escrow while the deal is live.
    TokenClient::new(&s.env, &other_token).transfer(&s.sender, &addr, &(40_0000000));
    assert_eq!(escrow.sweep_other(&other_token), 40_0000000);
    assert_eq!(TokenClient::new(&s.env, &other_token).balance(&s.sender), 40_0000000);
    assert_eq!(TokenClient::new(&s.env, &other_token).balance(&addr), 0);
    // Escrow asset is refused here, it must go through sweep.
    assert!(escrow.try_sweep_other(&s.token).is_err());
    // Locked money untouched, release still pays in full.
    assert_eq!(escrow.get_balance(), AMOUNT);
    assert_eq!(escrow.release(&s.sender).paid, AMOUNT);
}

#[test]
fn sweep_post_release_remainder() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Sender);
    TokenClient::new(&s.env, &s.token).transfer(&s.sender, &addr, &(25_0000000));
    assert_eq!(escrow.release(&s.sender).paid, AMOUNT);
    assert_eq!(escrow.get_state(), State::Released);
    assert_eq!(escrow.get_balance(), 25_0000000);
    assert_eq!(escrow.get_surplus(), 25_0000000);
    let sender_before = balance(&s, &s.sender);
    assert_eq!(escrow.sweep(), 25_0000000);
    assert_eq!(balance(&s, &s.sender), sender_before + 25_0000000);
    assert_eq!(escrow.get_balance(), 0);
    // Second sweep finds nothing and pays nothing.
    assert_eq!(escrow.sweep(), 0);
}

#[test]
fn sweep_cannot_drain_locked_amount() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Sender);
    // Exactly the locked amount: no surplus, sweep pays nothing.
    assert_eq!(escrow.get_surplus(), 0);
    assert_eq!(escrow.sweep(), 0);
    assert_eq!(escrow.get_balance(), AMOUNT);
    // In cure after a clawback, balance below locked: still no surplus,
    // and a cure top up above the shortfall only frees the excess.
    StellarAssetClient::new(&s.env, &s.token).clawback(&addr, &(30_0000000));
    assert_eq!(escrow.release(&s.sender).code, 1);
    assert_eq!(escrow.get_state(), State::Cure);
    assert_eq!(escrow.sweep(), 0);
    assert_eq!(escrow.get_balance(), 70_0000000);
    assert_eq!(escrow.top_up(&(50_0000000)), 0);
    assert_eq!(escrow.get_balance(), 120_0000000);
    assert_eq!(escrow.sweep(), 20_0000000);
    assert_eq!(escrow.get_balance(), AMOUNT);
    assert_eq!(escrow.release(&s.sender).paid, AMOUNT);
}

#[test]
fn sweep_caller_cannot_redirect_to_self() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Sender);
    TokenClient::new(&s.env, &s.token).transfer(&s.sender, &addr, &(25_0000000));
    // A stranger triggers the sweep. Money goes to the stored sender
    // only: not the caller, not the recipient, not the arbiter panel.
    let stranger = Address::generate(&s.env);
    let sender_before = balance(&s, &s.sender);
    s.env.mock_auths(&[]);
    assert_eq!(escrow.sweep(), 25_0000000);
    assert_eq!(balance(&s, &s.sender), sender_before + 25_0000000);
    assert_eq!(balance(&s, &stranger), 0);
    assert_eq!(balance(&s, &s.recipient), 0);
    assert_eq!(balance(&s, &s.arbiter), 0);
    for r in &s.referees {
        assert_eq!(balance(&s, r), 0);
    }
}

#[test]
fn panel_silent_timeout_refunds_sender() {
    let s = setup();
    let (addr, escrow) = funded_timeout(&s, RefundRule::Arbiter, TimeoutRule::Sender);
    escrow.dispute(&s.recipient);
    assert_eq!(escrow.get_state(), State::Disputed);
    assert!(escrow.get_dispute_deadline() > s.env.ledger().timestamp());
    // No referee votes at all. After the deadline anyone settles.
    s.env.ledger().set_timestamp(escrow.get_dispute_deadline() + 1);
    let sender_before = balance(&s, &s.sender);
    let stranger = Address::generate(&s.env);
    s.env.mock_auths(&[]);
    assert_eq!(escrow.expire_dispute(), 0);
    assert_eq!(escrow.get_state(), State::Refunded);
    assert_eq!(balance(&s, &s.sender), sender_before + AMOUNT);
    assert_eq!(balance(&s, &s.recipient), 0);
    assert_eq!(balance(&s, &stranger), 0);
    assert_eq!(balance(&s, &addr), 0);
    assert_eq!(balance(&s, &s.arbiter), 0);
}

#[test]
fn panel_silent_timeout_releases_recipient() {
    let s = setup();
    let (addr, escrow) = funded_timeout(&s, RefundRule::Arbiter, TimeoutRule::Recipient);
    escrow.dispute(&s.sender);
    s.env.ledger().set_timestamp(escrow.get_dispute_deadline() + 1);
    assert_eq!(escrow.expire_dispute(), AMOUNT);
    assert_eq!(escrow.get_state(), State::Released);
    assert_eq!(balance(&s, &s.recipient), AMOUNT);
    assert_eq!(balance(&s, &addr), 0);
}

#[test]
fn panel_silent_timeout_splits_half() {
    let s = setup();
    let (addr, escrow) = funded_timeout(&s, RefundRule::Arbiter, TimeoutRule::Split);
    escrow.dispute(&s.recipient);
    s.env.ledger().set_timestamp(escrow.get_dispute_deadline() + 1);
    let sender_before = balance(&s, &s.sender);
    assert_eq!(escrow.expire_dispute(), 50_0000000);
    assert_eq!(escrow.get_state(), State::Settled);
    assert_eq!(balance(&s, &s.recipient), 50_0000000);
    assert_eq!(balance(&s, &s.sender), sender_before + 50_0000000);
    assert_eq!(balance(&s, &addr), 0);
}

#[test]
fn timeout_before_deadline_refused() {
    let s = setup();
    let (_addr, escrow) = funded_timeout(&s, RefundRule::Arbiter, TimeoutRule::Sender);
    escrow.dispute(&s.sender);
    assert!(escrow.try_expire_dispute().is_err());
    s.env.ledger().set_timestamp(escrow.get_dispute_deadline());
    assert!(escrow.try_expire_dispute().is_err());
    assert_eq!(escrow.get_state(), State::Disputed);
    assert_eq!(escrow.get_balance(), AMOUNT);
}

#[test]
fn one_vote_then_silence_timeout_still_settles() {
    let s = setup();
    let (addr, escrow) = funded_timeout(&s, RefundRule::Arbiter, TimeoutRule::Split);
    escrow.dispute(&s.recipient);
    let panel = ManaArbiterClient::new(&s.env, &s.arbiter);
    // One referee votes release all, then the panel goes silent.
    assert!(!panel.vote(&addr, &s.referees[0], &10_000));
    s.env.ledger().set_timestamp(escrow.get_dispute_deadline() + 1);
    // Late second vote cannot decide after the window closed.
    assert!(panel.try_vote(&addr, &s.referees[1], &10_000).is_err());
    // Timeout rule from the terms settles instead: split 50/50.
    assert_eq!(escrow.expire_dispute(), 50_0000000);
    assert_eq!(escrow.get_state(), State::Settled);
    assert_eq!(balance(&s, &s.recipient), 50_0000000);
    assert_eq!(balance(&s, &addr), 0);
}

#[test]
fn decision_before_deadline_still_wins() {
    let s = setup();
    let (addr, escrow) = funded_timeout(&s, RefundRule::Arbiter, TimeoutRule::Sender);
    escrow.dispute(&s.recipient);
    let panel = ManaArbiterClient::new(&s.env, &s.arbiter);
    assert!(!panel.vote(&addr, &s.referees[0], &6_000));
    assert!(panel.vote(&addr, &s.referees[1], &6_000));
    assert_eq!(escrow.get_state(), State::Settled);
    assert_eq!(balance(&s, &s.recipient), 60_0000000);
    // Timeout after a decision is refused, money already settled.
    s.env.ledger().set_timestamp(escrow.get_dispute_deadline() + 1);
    assert!(escrow.try_expire_dispute().is_err());
    assert_eq!(balance(&s, &addr), 0);
}

#[test]
#[should_panic]
fn invalid_dispute_window_rejected() {
    let s = setup();
    let deadline = s.env.ledger().timestamp() + 3600;
    s.env.register(
        ManaEscrow,
        (
            s.sender.clone(),
            s.recipient.clone(),
            s.arbiter.clone(),
            s.token.clone(),
            AMOUNT,
            3600u64,
            deadline,
            RefundRule::Sender,
            10u64,
            TimeoutRule::Sender,
        ),
    );
}

#[test]
fn recipient_rejects_proposed_deal_deposit_blocked() {
    let s = setup();
    let (_addr, escrow) = new_escrow(&s, RefundRule::Sender);
    escrow.reject();
    assert_eq!(escrow.get_state(), State::Cancelled);
    assert!(escrow.try_deposit().is_err());
    assert!(escrow.try_accept().is_err());
}

#[test]
fn recipient_cannot_reject_after_accept() {
    let s = setup();
    let (_addr, escrow) = new_escrow(&s, RefundRule::Sender);
    escrow.accept();
    assert!(escrow.try_reject().is_err());
    assert_eq!(escrow.get_state(), State::Accepted);
}

#[test]
fn dispute_detects_undetected_clawback_and_opens_cure() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Arbiter);
    StellarAssetClient::new(&s.env, &s.token).clawback(&addr, &(30_0000000));
    assert_eq!(escrow.dispute(&s.recipient), 1);
    assert_eq!(escrow.get_state(), State::Cure);
    assert_eq!(escrow.get_shortfall(), 30_0000000);
    assert!(escrow.get_cure_deadline() > s.env.ledger().timestamp());
}

#[test]
fn full_clawback_expire_cure_finalizes_zero() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Arbiter);
    StellarAssetClient::new(&s.env, &s.token).clawback(&addr, &AMOUNT);
    assert_eq!(escrow.release(&s.sender).code, 1);
    s.env.ledger().set_timestamp(escrow.get_cure_deadline() + 1);
    escrow.expire_cure();
    assert_eq!(escrow.get_state(), State::Refunded);
    assert_eq!(escrow.get_balance(), 0);
}

#[test]
fn frozen_recipient_split_pays_sender_and_pending_claims_later() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Arbiter);
    escrow.dispute(&s.sender);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.recipient, &false);
    let panel = ManaArbiterClient::new(&s.env, &s.arbiter);
    let sender_before = balance(&s, &s.sender);
    assert!(!panel.vote(&addr, &s.referees[0], &6_000));
    assert!(panel.vote(&addr, &s.referees[1], &6_000));
    assert_eq!(escrow.get_state(), State::Settled);
    assert_eq!(balance(&s, &s.sender), sender_before + 40_0000000);
    assert_eq!(balance(&s, &s.recipient), 0);
    assert_eq!(escrow.get_pending_recipient(), 60_0000000);
    assert_eq!(escrow.get_surplus(), 0);
    assert_eq!(escrow.sweep(), 0);
    assert_eq!(escrow.claim_pending(), 0);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.recipient, &true);
    assert_eq!(escrow.claim_pending(), 60_0000000);
    assert_eq!(balance(&s, &s.recipient), 60_0000000);
    assert_eq!(escrow.get_pending_recipient(), 0);
    assert_eq!(escrow.get_balance(), 0);
}


#[test]
fn claim_pending_after_post_settlement_clawback_pays_both_shares_partially() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Arbiter);
    escrow.dispute(&s.sender);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.recipient, &false);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.sender, &false);
    let panel = ManaArbiterClient::new(&s.env, &s.arbiter);
    assert!(!panel.vote(&addr, &s.referees[0], &6_000));
    assert!(panel.vote(&addr, &s.referees[1], &6_000));
    assert_eq!(escrow.get_pending_recipient(), 60_0000000);
    assert_eq!(escrow.get_pending_sender(), 40_0000000);
    // Frozen claim is a no op and leaves both records untouched.
    assert_eq!(escrow.claim_pending(), 0);
    assert_eq!(escrow.get_pending_recipient(), 60_0000000);
    assert_eq!(escrow.get_pending_sender(), 40_0000000);
    // Issuer claws back 30 after settlement, leaving 70 against 100 pending.
    StellarAssetClient::new(&s.env, &s.token).clawback(&addr, &(30_0000000));
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.recipient, &true);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.sender, &true);
    let sender_before = balance(&s, &s.sender);
    assert_eq!(escrow.claim_pending(), 70_0000000);
    assert_eq!(balance(&s, &s.recipient), 42_0000000);
    assert_eq!(balance(&s, &s.sender), sender_before + 28_0000000);
    assert_eq!(escrow.get_pending_recipient(), 18_0000000);
    assert_eq!(escrow.get_pending_sender(), 12_0000000);
    assert_eq!(escrow.get_balance(), 0);
    assert_eq!(escrow.claim_pending(), 0);
}

#[test]
fn claim_pending_one_stroop_balance_uses_largest_remainder() {
    let s = setup();
    let (addr, escrow) = funded(&s, RefundRule::Arbiter);
    escrow.dispute(&s.sender);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.recipient, &false);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.sender, &false);
    let panel = ManaArbiterClient::new(&s.env, &s.arbiter);
    assert!(!panel.vote(&addr, &s.referees[0], &5_000));
    assert!(panel.vote(&addr, &s.referees[1], &5_000));
    StellarAssetClient::new(&s.env, &s.token).clawback(&addr, &(AMOUNT - 1));
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.recipient, &true);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.sender, &true);
    assert_eq!(escrow.get_balance(), 1);
    assert_eq!(escrow.claim_pending(), 1);
    assert_eq!(balance(&s, &s.recipient), 1);
    assert_eq!(escrow.get_pending_recipient(), 50_0000000 - 1);
    assert_eq!(escrow.get_pending_sender(), 50_0000000);
    assert_eq!(escrow.get_balance(), 0);
}
