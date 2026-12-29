import type { Account, UserProfile } from "./types";

export function mutualFundBank(profile: Pick<UserProfile, "mutualFundAccountId"> | undefined, accounts: Account[]) {
  return accounts.find(account => account.isActive && account.type === "BANK" && account.id === profile?.mutualFundAccountId);
}
