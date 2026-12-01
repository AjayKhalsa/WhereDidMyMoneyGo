/** Search vocabulary only; never renames saved IDs or labels. */
export const CATEGORY_SEARCH_ALIASES:Record<string,string[]>={
  'health.medicine':['pharmacy','chemist','medicines'],
  'shopping.personal':['personal care','skincare','cosmetics','grooming'],
  'bills.software':['apps','software','chatgpt','openai','claude','anthropic','notion','dropbox','icloud','google one','microsoft 365','adobe','canva','copilot'],
  'bills.professional':['professional services','chartered accountant','ca fees','tax filing','legal fees','notary'],
  'bills.bank-fees':['bank charges','minimum balance','annual fee','late payment fee','atm fee','forex markup'],
  'bills.interest':['interest charges','finance charges','loan interest','overdraft interest'],
  'entertainment.ott':['streaming','netflix','spotify','apple music','youtube premium','music'],
  'bills.subscription':['subscriptions','netflix','spotify','apple music','youtube premium','icloud','google one','dropbox','microsoft 365','adobe','gaming subscriptions','news and media'],
};
export function categorySearchMatch(id:string,name:string,needle:string):boolean {
  return [name,...(CATEGORY_SEARCH_ALIASES[id]??[])].some(term=>term.toLocaleLowerCase().includes(needle));
}
