/** Search vocabulary only; never renames saved IDs or labels. */
export const CATEGORY_SEARCH_ALIASES:Record<string,string[]>={
  'health.medicine':['pharmacy','chemist','medicines'],
  'health.hospital':['medical','hospital','sushrut','chembur hospital project trust'],
  'shopping.personal':['personal care','skincare','cosmetics','grooming'],
  'shopping.beauty':['nykaa','tira','purplle','skincare','cosmetics','makeup','personal care'],
  'shopping.salon':['salon','spa','haircut','barber','grooming','lakme salon'],
  'shopping.marketplace':['amazon','flipkart','meesho','snapdeal','online shopping','ecommerce'],
  'shopping.clothing':['myntra','ajio','nykaa fashion','footwear'],
  'dining.quick-commerce':['blinkit','zepto','instamart','bb now','flipkart minutes','amazon now','jiomart','instant delivery','q commerce'],
  'dining.groceries':['bigbasket','amazon fresh','dmart','grocery','supermarket'],
  'dining.coffee':['cafes','cafés','coffee shop','starbucks','blue tokai','third wave'],
  'dining.bakery':['bakery','dessert','chocolate','theobroma','bakingo','cakes','ice cream'],
  'dining.tea':['tea post','chai','juice','coconut water','nariyal pani'],
  'gifts.personal':['present','birthday gift','wedding gift','anniversary gift','gift for friends','gift for family'],
  'gifts.cash':['shagun','cash gift','gift money'],
  'gifts.flowers':['bouquet','hamper','floweraura','fnp','igp'],
  'gifts.cards':['gift card','gift voucher','gyftr'],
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
