#![cfg(test)]

use super::*;
use soroban_sdk::testutils::{Address as _, Events};
use soroban_sdk::{contract, contractimpl, contracttype, Address, BytesN, Env, String};

// ── Mock Game Hub (counts calls) ───────────────────────────────

#[contracttype]
enum HubKey {
    Started,
    Ended,
}

#[contract]
pub struct MockGameHub;

#[contractimpl]
impl MockGameHub {
    pub fn start_game(
        env: Env,
        _game_id: Address,
        _session_id: u32,
        _player1: Address,
        _player2: Address,
        _player1_points: i128,
        _player2_points: i128,
    ) {
        let n: u32 = env.storage().instance().get(&HubKey::Started).unwrap_or(0);
        env.storage().instance().set(&HubKey::Started, &(n + 1));
    }
    pub fn end_game(env: Env, _session_id: u32, _player1_won: bool) {
        let n: u32 = env.storage().instance().get(&HubKey::Ended).unwrap_or(0);
        env.storage().instance().set(&HubKey::Ended, &(n + 1));
    }
    pub fn counts(env: Env) -> (u32, u32) {
        (
            env.storage().instance().get(&HubKey::Started).unwrap_or(0),
            env.storage().instance().get(&HubKey::Ended).unwrap_or(0),
        )
    }
}

// ── Helpers ────────────────────────────────────────────────────

fn init(env: &Env) -> (PuraVidaClashContractClient<'_>, MockGameHubClient<'_>, Address) {
    env.mock_all_auths();
    let contract_id = env.register(PuraVidaClashContract, ());
    let hub_id = env.register(MockGameHub, ());
    let admin = Address::generate(env);
    let client = PuraVidaClashContractClient::new(env, &contract_id);
    client.initialize(&admin, &hub_id);
    (client, MockGameHubClient::new(env, &hub_id), admin)
}

fn s(env: &Env, v: &str) -> String {
    String::from_str(env, v)
}

fn hash(env: &Env, b: u8) -> BytesN<32> {
    BytesN::from_array(env, &[b; 32])
}

// ── Tests ──────────────────────────────────────────────────────

#[test]
fn casual_match_is_recorded_without_wallets() {
    let env = Env::default();
    let (client, hub, _) = init(&env);
    client.start_match(
        &7,
        &symbol_short!("casual"),
        &s(&env, "Tester"),
        &s(&env, "V3x"),
        &None,
        &None,
        &true,
    );

    let started = client.get_match(&7);
    assert_eq!(started.status, MatchStatus::Started);
    assert_eq!(started.winner, -1);
    assert!(started.vs_bot);
    assert!(!started.in_hub);

    client.finish_match(&7, &1, &1, &3, &hash(&env, 0xAB));
    let done = client.get_match(&7);
    assert_eq!(done.status, MatchStatus::Finished);
    assert_eq!(done.winner, 1);
    assert_eq!((done.score1, done.score2), (1, 3));
    assert_eq!(done.transcript_hash, hash(&env, 0xAB));
    assert_eq!(client.match_count(), 1);
    // Casual matches never touch the Game Hub
    assert_eq!(hub.counts(), (0, 0));
}

#[test]
fn ranked_match_with_wallets_reports_to_game_hub() {
    let env = Env::default();
    let (client, hub, _) = init(&env);
    let w1 = Some(Address::generate(&env));
    let w2 = Some(Address::generate(&env));
    client.start_match(
        &9,
        &symbol_short!("ranked"),
        &s(&env, "Ana"),
        &s(&env, "Beto"),
        &w1,
        &w2,
        &false,
    );
    assert!(client.get_match(&9).in_hub);
    assert_eq!(hub.counts(), (1, 0));

    client.finish_match(&9, &0, &2, &1, &hash(&env, 1));
    assert_eq!(hub.counts(), (1, 1));
}

#[test]
fn ranked_without_both_wallets_skips_game_hub() {
    let env = Env::default();
    let (client, hub, _) = init(&env);
    let w1 = Some(Address::generate(&env));
    client.start_match(
        &3,
        &symbol_short!("ranked"),
        &s(&env, "Ana"),
        &s(&env, "Beto"),
        &w1,
        &None,
        &false,
    );
    client.finish_match(&3, &0, &2, &0, &hash(&env, 2));
    assert_eq!(hub.counts(), (0, 0));
}

#[test]
fn finish_twice_fails() {
    let env = Env::default();
    let (client, _, _) = init(&env);
    client.start_match(
        &1,
        &symbol_short!("casual"),
        &s(&env, "A"),
        &s(&env, "B"),
        &None,
        &None,
        &false,
    );
    client.finish_match(&1, &0, &3, &0, &hash(&env, 3));
    let again = client.try_finish_match(&1, &0, &3, &0, &hash(&env, 3));
    assert_eq!(again, Err(Ok(Error::MatchAlreadyFinished)));
    assert_eq!(client.match_count(), 1);
}

#[test]
fn duplicate_start_and_unknown_match_fail() {
    let env = Env::default();
    let (client, _, _) = init(&env);
    client.start_match(
        &5,
        &symbol_short!("casual"),
        &s(&env, "A"),
        &s(&env, "B"),
        &None,
        &None,
        &false,
    );
    let dup = client.try_start_match(
        &5,
        &symbol_short!("casual"),
        &s(&env, "A"),
        &s(&env, "B"),
        &None,
        &None,
        &false,
    );
    assert_eq!(dup, Err(Ok(Error::MatchAlreadyExists)));
    let missing = client.try_finish_match(&99, &0, &1, &0, &hash(&env, 0));
    assert_eq!(missing, Err(Ok(Error::MatchNotFound)));
}

#[test]
fn rejects_bad_mode_and_winner() {
    let env = Env::default();
    let (client, _, _) = init(&env);
    let bad = client.try_start_match(
        &2,
        &symbol_short!("party"),
        &s(&env, "A"),
        &s(&env, "B"),
        &None,
        &None,
        &false,
    );
    assert_eq!(bad, Err(Ok(Error::InvalidMode)));
    client.start_match(
        &2,
        &symbol_short!("casual"),
        &s(&env, "A"),
        &s(&env, "B"),
        &None,
        &None,
        &false,
    );
    let bad_winner = client.try_finish_match(&2, &2, &1, &0, &hash(&env, 0));
    assert_eq!(bad_winner, Err(Ok(Error::InvalidWinner)));
}

#[test]
fn cancel_only_open_matches() {
    let env = Env::default();
    let (client, _, _) = init(&env);
    client.start_match(
        &4,
        &symbol_short!("casual"),
        &s(&env, "A"),
        &s(&env, "B"),
        &None,
        &None,
        &false,
    );
    client.cancel_match(&4);
    assert!(matches!(client.try_get_match(&4), Err(Ok(Error::MatchNotFound))));

    client.start_match(
        &6,
        &symbol_short!("casual"),
        &s(&env, "A"),
        &s(&env, "B"),
        &None,
        &None,
        &false,
    );
    client.finish_match(&6, &0, &3, &1, &hash(&env, 4));
    assert_eq!(client.try_cancel_match(&6), Err(Ok(Error::MatchAlreadyFinished)));
}

#[test]
fn initialize_once() {
    let env = Env::default();
    let (client, hub, admin) = init(&env);
    assert_eq!(
        client.try_initialize(&admin, &hub.address),
        Err(Ok(Error::AlreadyInitialized))
    );
}

#[test]
fn start_and_finish_emit_events() {
    let env = Env::default();
    let (client, _, _) = init(&env);
    client.start_match(
        &8,
        &symbol_short!("casual"),
        &s(&env, "A"),
        &s(&env, "B"),
        &None,
        &None,
        &false,
    );
    client.finish_match(&8, &0, &3, &2, &hash(&env, 5));
    assert!(!env.events().all().is_empty());
}

#[test]
fn admin_auth_is_required() {
    let env = Env::default();
    let contract_id = env.register(PuraVidaClashContract, ());
    let hub_id = env.register(MockGameHub, ());
    let admin = Address::generate(&env);
    let client = PuraVidaClashContractClient::new(&env, &contract_id);
    env.mock_all_auths();
    client.initialize(&admin, &hub_id);
    // Drop the mocked auths: an unsigned call must fail
    env.set_auths(&[]);
    let r = client.try_start_match(
        &1,
        &symbol_short!("casual"),
        &s(&env, "A"),
        &s(&env, "B"),
        &None,
        &None,
        &false,
    );
    assert!(r.is_err());
}
