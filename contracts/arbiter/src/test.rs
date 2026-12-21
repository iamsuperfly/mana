use super::*;
use soroban_sdk::{testutils::Address as _, Address, Env};

#[test]
fn panel_needs_three_distinct_referees() {
    let env = Env::default();
    env.mock_all_auths();
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    let c = Address::generate(&env);
    let addr = env.register(ManaArbiter, (a.clone(), b.clone(), c.clone()));
    let client = ManaArbiterClient::new(&env, &addr);
    assert_eq!(client.get_referees().len(), 3);
}

#[test]
fn vote_without_dispute_fails() {
    let env = Env::default();
    env.mock_all_auths();
    let refs = [
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    ];
    let addr = env.register(
        ManaArbiter,
        (refs[0].clone(), refs[1].clone(), refs[2].clone()),
    );
    let client = ManaArbiterClient::new(&env, &addr);
    let fake_escrow = Address::generate(&env);
    assert!(client.try_vote(&fake_escrow, &refs[0], &10_000).is_err());
    assert!(client.get_dispute(&fake_escrow).is_none());
}

#[test]
#[should_panic]
fn duplicate_referee_rejected() {
    let env = Env::default();
    env.mock_all_auths();
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    env.register(ManaArbiter, (a.clone(), a.clone(), b.clone()));
}

