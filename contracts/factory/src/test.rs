use super::*;
use soroban_sdk::{testutils::Address as _, Address, BytesN, Env};

#[test]
fn empty_factory_pages_cleanly() {
    let env = Env::default();
    env.mock_all_auths();
    let hash = BytesN::from_array(&env, &[7u8; 32]);
    let addr = env.register(ManaFactory, (hash.clone(),));
    let client = ManaFactoryClient::new(&env, &addr);
    assert_eq!(client.get_escrow_wasm_hash(), hash);
    assert_eq!(client.get_escrow_count(), 0);
    assert_eq!(client.get_escrows().len(), 0);
    assert_eq!(client.get_escrows_page(&0, &100).len(), 0);
    assert_eq!(client.get_escrows_page(&10, &100).len(), 0);
}

#[test]
fn escrows_stored_per_entry_and_paged() {
    let env = Env::default();
    env.mock_all_auths();
    let hash = BytesN::from_array(&env, &[7u8; 32]);
    let factory_addr = env.register(ManaFactory, (hash,));
    let first = Address::generate(&env);
    let second = Address::generate(&env);
    env.as_contract(&factory_addr, || {
        record_escrow(&env, &first);
        record_escrow(&env, &second);
    });
    let factory = ManaFactoryClient::new(&env, &factory_addr);
    assert_eq!(factory.get_escrow_count(), 2);
    let all = factory.get_escrows();
    assert_eq!(all.len(), 2);
    assert_eq!(all.get(0).unwrap(), first);
    assert_eq!(all.get(1).unwrap(), second);
    let page = factory.get_escrows_page(&1, &1);
    assert_eq!(page.len(), 1);
    assert_eq!(page.get(0).unwrap(), second);
    assert_eq!(factory.get_escrows_page(&0, &1000).len(), 2);
}
