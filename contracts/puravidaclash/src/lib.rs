#![no_std]

//! Pura Vida Clash match registry on Stellar.
//!
//! The game server (admin) opens every match on-chain when it starts and closes it with the
//! result when it ends: casual, ranked and matches against the bot alike. Each record keeps the
//! players, the score, the winner and the SHA-256 of the match transcript, so anyone can download
//! the transcript from the server, replay it with the open-source engine and check the result.
//! Ranked matches between two wallets are also reported to the Stellar Game Hub.

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, symbol_short, Address, BytesN, Env, String,
    Symbol,
};

// ── Cross-contract client ────────────────────────────────────────────────────

#[contractclient(name = "GameHubClient")]
pub trait GameHubInterface {
    fn start_game(
        env: Env,
        game_id: Address,
        session_id: u32,
        player1: Address,
        player2: Address,
        player1_points: i128,
        player2_points: i128,
    );
    fn end_game(env: Env, session_id: u32, player1_won: bool);
}

// ── Storage types ────────────────────────────────────────────────────────────

// ~30 days of ledgers (5 s per ledger)
const TTL_LEDGERS: u32 = 518_400;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    GameHub,
    MatchCount,
    Match(u32),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum MatchStatus {
    Started,
    Finished,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct MatchRecord {
    /// "casual" or "ranked"
    pub mode: Symbol,
    pub player1: String,
    pub player2: String,
    pub wallet1: Option<Address>,
    pub wallet2: Option<Address>,
    pub vs_bot: bool,
    /// Reported to the Game Hub (ranked, both players with a wallet)
    pub in_hub: bool,
    pub status: MatchStatus,
    pub started_ledger: u32,
    /// 0 = player 1, 1 = player 2, -1 while the match is running
    pub winner: i32,
    pub score1: u32,
    pub score2: u32,
    /// SHA-256 of the full match transcript (zero while the match is running)
    pub transcript_hash: BytesN<32>,
    pub finished_ledger: u32,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotInitialized = 1,
    AlreadyInitialized = 2,
    MatchNotFound = 4,
    MatchAlreadyFinished = 5,
    MatchAlreadyExists = 6,
    InvalidWinner = 9,
    InvalidMode = 11,
}

fn admin(env: &Env) -> Result<Address, Error> {
    env.storage()
        .instance()
        .get(&DataKey::Admin)
        .ok_or(Error::NotInitialized)
}

fn bump_instance(env: &Env) {
    env.storage().instance().extend_ttl(TTL_LEDGERS, TTL_LEDGERS);
}

fn save(env: &Env, session_id: u32, record: &MatchRecord) {
    let key = DataKey::Match(session_id);
    env.storage().persistent().set(&key, record);
    env.storage().persistent().extend_ttl(&key, TTL_LEDGERS, TTL_LEDGERS);
}

// ── Contract ─────────────────────────────────────────────────────────────────

#[contract]
pub struct PuraVidaClashContract;

#[contractimpl]
impl PuraVidaClashContract {
    /// One-time setup: the server's admin key and the Game Hub contract.
    pub fn initialize(env: Env, admin: Address, game_hub: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::GameHub, &game_hub);
        env.storage().instance().set(&DataKey::MatchCount, &0u32);
        bump_instance(&env);
        env.events().publish((symbol_short!("init"),), (&admin, &game_hub));
        Ok(())
    }

    /// Admin can rotate the admin key.
    pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        let admin = admin(&env)?;
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        env.events().publish((symbol_short!("set_adm"),), (&admin, &new_admin));
        Ok(())
    }

    /// Upgrade the contract WASM. Admin-gated.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        admin(&env)?.require_auth();
        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(())
    }

    /// Open a match when gameplay starts. Ranked matches between two wallets are also
    /// registered with the Game Hub.
    #[allow(clippy::too_many_arguments)]
    pub fn start_match(
        env: Env,
        session_id: u32,
        mode: Symbol,
        player1: String,
        player2: String,
        wallet1: Option<Address>,
        wallet2: Option<Address>,
        vs_bot: bool,
    ) -> Result<(), Error> {
        admin(&env)?.require_auth();
        let ranked = mode == symbol_short!("ranked");
        if !ranked && mode != symbol_short!("casual") {
            return Err(Error::InvalidMode);
        }
        let key = DataKey::Match(session_id);
        if env.storage().persistent().has(&key) {
            return Err(Error::MatchAlreadyExists);
        }

        let mut in_hub = false;
        if let (true, false, Some(w1), Some(w2)) = (ranked, vs_bot, &wallet1, &wallet2) {
            let hub_addr: Address = env
                .storage()
                .instance()
                .get(&DataKey::GameHub)
                .ok_or(Error::NotInitialized)?;
            GameHubClient::new(&env, &hub_addr).start_game(
                &env.current_contract_address(),
                &session_id,
                w1,
                w2,
                &3i128,
                &3i128,
            );
            in_hub = true;
        }

        let record = MatchRecord {
            mode: mode.clone(),
            player1: player1.clone(),
            player2: player2.clone(),
            wallet1,
            wallet2,
            vs_bot,
            in_hub,
            status: MatchStatus::Started,
            started_ledger: env.ledger().sequence(),
            winner: -1,
            score1: 0,
            score2: 0,
            transcript_hash: BytesN::from_array(&env, &[0u8; 32]),
            finished_ledger: 0,
        };
        save(&env, session_id, &record);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("start"), mode), (session_id, player1, player2));
        Ok(())
    }

    /// Close a match with its result and transcript hash.
    pub fn finish_match(
        env: Env,
        session_id: u32,
        winner: u32,
        score1: u32,
        score2: u32,
        transcript_hash: BytesN<32>,
    ) -> Result<(), Error> {
        admin(&env)?.require_auth();
        if winner > 1 {
            return Err(Error::InvalidWinner);
        }
        let key = DataKey::Match(session_id);
        let mut record: MatchRecord = env.storage().persistent().get(&key).ok_or(Error::MatchNotFound)?;
        if record.status == MatchStatus::Finished {
            return Err(Error::MatchAlreadyFinished);
        }

        if record.in_hub {
            let hub_addr: Address = env
                .storage()
                .instance()
                .get(&DataKey::GameHub)
                .ok_or(Error::NotInitialized)?;
            GameHubClient::new(&env, &hub_addr).end_game(&session_id, &(winner == 0));
        }

        record.status = MatchStatus::Finished;
        record.winner = winner as i32;
        record.score1 = score1;
        record.score2 = score2;
        record.transcript_hash = transcript_hash.clone();
        record.finished_ledger = env.ledger().sequence();
        save(&env, session_id, &record);

        let count: u32 = env.storage().instance().get(&DataKey::MatchCount).unwrap_or(0);
        env.storage().instance().set(&DataKey::MatchCount, &(count + 1));
        bump_instance(&env);
        env.events().publish(
            (symbol_short!("finish"), record.mode),
            (session_id, winner, score1, score2, transcript_hash),
        );
        Ok(())
    }

    /// Admin can remove a match that never finished (abandoned before any result).
    pub fn cancel_match(env: Env, session_id: u32) -> Result<(), Error> {
        admin(&env)?.require_auth();
        let key = DataKey::Match(session_id);
        let record: MatchRecord = env.storage().persistent().get(&key).ok_or(Error::MatchNotFound)?;
        if record.status == MatchStatus::Finished {
            return Err(Error::MatchAlreadyFinished);
        }
        env.storage().persistent().remove(&key);
        env.events().publish((symbol_short!("cancel"),), session_id);
        Ok(())
    }

    /// Read a match record.
    pub fn get_match(env: Env, session_id: u32) -> Result<MatchRecord, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Match(session_id))
            .ok_or(Error::MatchNotFound)
    }

    /// Number of finished matches recorded.
    pub fn match_count(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::MatchCount).unwrap_or(0)
    }
}

#[cfg(test)]
mod test;
