import type { Account } from './types';
export type BankIdentity='hdfc'|'icici'|'axis'|'hsbc'|'sbi'|'kotak'|'bank'|'cash'|'card';
/** Account-name identity only; a merchant's name never determines its bank. */
export function bankIdentity(account:Pick<Account,'name'|'type'>):BankIdentity{
  if(account.type==='CASH')return 'cash';
  for(const bank of ['hdfc','icici','axis','hsbc','sbi','kotak'] as const)if(new RegExp(`\\b${bank}\\b`,'i').test(account.name))return bank;
  return account.type==='CREDIT_CARD'?'card':'bank';
}
