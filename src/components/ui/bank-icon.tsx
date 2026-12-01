import { Banknote, CreditCard, Landmark } from 'lucide-react';
import type { Account } from '@/lib/domain/types';
import { bankIdentity } from '@/lib/domain/bank-identity';
import { cn } from '@/lib/utils';

/** Locally rendered bank badges: no external image requests or tracking. */
export function BankIcon({account,className}:{account:Pick<Account,'name'|'type'>;className?:string}){
  const bank=bankIdentity(account);
  const fallback=bank==='cash'?Banknote:bank==='card'?CreditCard:Landmark;
  const Fallback=fallback;
  return <span title={account.name} aria-label={account.name} className={cn('inline-flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-white',className)}>
    {bank==='hdfc'?<svg aria-hidden="true" viewBox="0 0 24 24" className="h-[75%] w-[75%]"><path fill="#ed1c24" d="M2 2h8v4H6v4H2zm12 0h8v8h-4V6h-4zM2 14h4v4h4v4H2zm16 0h4v8h-8v-4h4z"/><path fill="#004c8f" d="M8 8h8v8H8z"/></svg>:
    bank==='axis'?<svg aria-hidden="true" viewBox="0 0 24 24" className="h-[75%] w-[75%]"><path fill="#97144d" d="M12 2 2 21h8l6-11zM17 12l5 9H12z"/></svg>:
    bank==='hsbc'?<svg aria-hidden="true" viewBox="0 0 28 20" className="h-[75%] w-[75%]"><path fill="#db0011" d="M0 10 7 0v20zm7-10h14l-7 10zm0 20h14l-7-10zm14-20 7 10-7 10z"/></svg>:
    bank==='icici'?<span aria-hidden="true" className="flex h-[75%] w-[75%] items-center justify-center rounded-full bg-[#ed6b24] font-serif text-lg font-bold italic leading-none text-white">i</span>:
    bank==='sbi'?<svg aria-hidden="true" viewBox="0 0 24 24" className="h-[75%] w-[75%]"><path fill="#00a8e0" d="M11 22a10 10 0 1 1 2 0v-7a3 3 0 1 0-2 0z"/></svg>:
    bank==='kotak'?<span aria-hidden="true" className="text-[10px] font-bold text-[#ed1c24]">K</span>:<Fallback aria-hidden="true" className="h-[60%] w-[60%] text-ink-secondary"/>}
  </span>;
}
