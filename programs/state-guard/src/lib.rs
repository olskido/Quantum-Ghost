//! Experimental, uncompiled state assertion prototype. No custody or CPI.
use solana_program::{
    account_info::AccountInfo,
    entrypoint::ProgramResult,
    hash::hashv,
    program_error::ProgramError,
    pubkey::Pubkey,
    sysvar::instructions::{load_current_index_checked, load_instruction_at_checked},
};
#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process_instruction);

const CPMM: Pubkey = solana_program::pubkey!("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");
const TOKEN: Pubkey = solana_program::pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const COMPUTE: Pubkey = solana_program::pubkey!("ComputeBudget111111111111111111111111111111");
const STALE_STATE: u32 = 1;

pub fn process_instruction(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if accounts.len() != 5 || data.len() != 32 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let sysvar = &accounts[4];
    if load_current_index_checked(sysvar)? != 2 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let instruction_count = {
        let bytes = sysvar.try_borrow_data()?;
        if bytes.len() < 2 { return Err(ProgramError::InvalidAccountData); }
        u16::from_le_bytes([bytes[0], bytes[1]])
    };
    if instruction_count != 4 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let first = load_instruction_at_checked(0, sysvar)?;
    let second = load_instruction_at_checked(1, sysvar)?;
    let current = load_instruction_at_checked(2, sysvar)?;
    let swap = load_instruction_at_checked(3, sysvar)?;
    if first.program_id != COMPUTE || first.data.len() != 5 || first.data[0] != 2
        || second.program_id != COMPUTE || second.data.len() != 9 || second.data[0] != 3
        || current.program_id != *program_id || current.data.as_slice() != data
        || current.accounts.len() != 5
        || swap.program_id != CPMM || swap.accounts.len() != 13 || swap.data.len() != 24
        || swap.data[..8] != hashv(&[b"global:swap_base_input"]).to_bytes()[..8]
        || swap.accounts[8].pubkey != TOKEN || swap.accounts[9].pubkey != TOKEN
        || !swap.accounts[0].is_signer
    {
        return Err(ProgramError::InvalidInstructionData);
    }
    for (i, account) in accounts.iter().enumerate() {
        if current.accounts[i].pubkey != *account.key {
            return Err(ProgramError::InvalidAccountData);
        }
    }
    let positions = [2usize, 3, 6, 7];
    let mut leaves = [[0u8; 32]; 4];
    for i in 0..4 {
        let account = &accounts[i];
        let expected_owner = if i < 2 { &CPMM } else { &TOKEN };
        if *account.key != swap.accounts[positions[i]].pubkey || account.owner != expected_owner
            || account.executable || (i > 0 && !account.is_writable)
            || (0..i).any(|j| accounts[j].key == account.key)
        {
            return Err(ProgramError::InvalidAccountData);
        }
        let bytes = account.try_borrow_data()?;
        if bytes.is_empty() || bytes.len() > 65536 {
            return Err(ProgramError::InvalidAccountData);
        }
        let lamports = account.try_lamports()?.to_le_bytes();
        let len = (bytes.len() as u32).to_le_bytes();
        leaves[i] = hashv(&[b"QG/STATE/ACCOUNT/1", account.key.as_ref(),
            account.owner.as_ref(), &lamports, &len, &bytes]).to_bytes();
    }
    let root = hashv(&[b"QG/STATE/ROOT/1", &leaves[0], &leaves[1], &leaves[2], &leaves[3]]);
    if root.as_ref() != data {
        return Err(ProgramError::Custom(STALE_STATE));
    }
    Ok(())
}
