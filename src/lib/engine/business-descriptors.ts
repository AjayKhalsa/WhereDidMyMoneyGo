// Whole words only. These signals describe a business, never its identity.
// Keep ambiguous words such as "hotel", "market", "store" and "services" out.
const descriptors: [string,RegExp][] = [
  ['health.dental', /\b(?:dental|dentists?|dentistry|orthodontists?)\b/],
  ['health.tests', /\b(?:diagnostics?|pathology|path labs?|pathlabs?|radiology|sonography|blood tests?|medical (?:labs?|laboratory|tests?))\b/],
  ['health.doctor', /\b(?:clinics?|poly ?clinic|dispensary|physiotherap(?:y|ist)|dermatologist|physician|medical consultation)\b/],
  ['health', /\b(?:hospitals?|hosp|nursing home|medicare|healthcare|medical (?:care|cent(?:re|er)|services|institute)|maternity home)\b/],
  ['health.medicine', /\b(?:medicals|medical (?:shops?|hall|mart|and general|general stores?)|medicine (?:shops?|stores?|cent(?:re|er))|drug ?stores?|druggists?|jan aushadhi)\b/],
  ['health.gym', /\b(?:gym|gymnasium|fitness (?:studio|club|cent(?:re|er))|health club)\b/],
  ['health.class', /\b(?:yoga|pilates|zumba|dance|swimming) (?:studio|class(?:es)?)\b/],
  ['dining.groceries', /\b(?:kirana|kiryana|grocer(?:y|ies)|provision stores?|super ?market|super ?mart|hypermarket|vegetable (?:mart|shop|store)|fruits? (?:and vegetables|shop|stall|market|mart)|sab[zj]i mandi|milk (?:cent(?:re|er)|booth|dairy|depot|shop)|dairy (?:farm|products|shop)|(?:paneer|meat|mutton|chicken|egg) shop|fish market|dry fruits|grain stores?|rice depot|atta chakki)\b/],
  ['dining.snacks', /\b(?:paa?n (?:shop|stall|bhandar|cent(?:re|er)|palace|house)|vada pa[vwo]|chaat|pani puri|snacks? (?:corner|cent(?:re|er))|farsan|namkeen|sweet (?:shop|mart|house)|sweets|mithai|halwai|cake shop|bakers|baker(?:y|ies)|patisserie|ice ?creams?|kulfi|gelato|desserts?|waffles?)\b/],
  ['dining.tea', /\b(?:(?:tea|chai|juice) (?:cent(?:re|er)|house|shop|corner|point|stall|bar|cafe)|chaiwala|amruttulya|fresh juice|lassi shop)\b/],
  ['dining.coffee', /\b(?:cafe|coffee (?:shop|house|bar|roasters)|kaapi|filter coffee)\b/],
  ['dining.restaurant', /\b(?:biri?yani|tandoor[i]?|k[ae]babs?|dosa (?:cent(?:re|er)|corner)|pav bhaji|bhojanalaya?|khanaval|lunch home|eating house|food (?:court|corner|cent(?:re|er)|joint|stall|truck)|fast ?foods?|canteen|cafeteria|tiffin services?|pizzeria|momos|shawarma|grill house)\b/],
  ['dining.drinks', /\b(?:wine (?:shop|mart|store)|wines|beer (?:shop|cafe)|liquor (?:shop|store)|microbrewery|brewpub|taproom)\b/],
  ['transport.auto', /\b(?:auto ?ri[ck]+shaw|rickshaw fare|auto fare)\b/],
  ['transport.cab', /\b(?:taxi|cab) (?:services?|fare)\b/],
  ['transport.metro', /\bmetro (?:rail|ticket|fare|card recharge)\b/],
  ['transport.train', /\b(?:local train|railway (?:pass|ticket)|train ticket|suburban railway)\b/],
  ['transport.bus', /\bbus (?:depot|fare|pass|ticket)\b/],
  ['transport.fuel', /\b(?:petrol (?:pump|bunk|station)|filling station|fuel station|(?:diesel|cng) pump|ev charging|charging station)\b/],
  ['transport.parking', /\b(?:car park(?:ing)?|parking (?:lot|fees?|charges)|valet parking|pay and park)\b/],
  ['transport.maintenance', /\b(?:tyre (?:shop|cent(?:re|er)|service)|wheel alignment|puncture repair|(?:car|motor|auto) garage|(?:bike|car) wash|auto spares|car detailing)\b/],
  ['shopping.personal', /\b(?:saloon|salon|beauty parlo[u]?r|hair (?:studio|stylist|dressers?|cutting|spa)|barber|nail studio|cosmetics|perfumes|beauty (?:store|products))\b/],
  ['shopping.clothing', /\b(?:garments|garment store|readymades|(?:mens|womens|kids|sports) ?wear|cloth(?:ing)? store|fashion (?:store|house|wear)|sarees|hosiery|tailors?|tailoring|boutique|footwear|shoe (?:store|mart|shop)|shoes)\b/],
  ['shopping.electronics', /\b(?:mobile (?:shop|store|world|gallery|zone|accessories)|electronics|(?:computer|laptop|camera) (?:store|shop))\b/],
  ['shopping.home', /\b(?:furniture|furnishings|home decor|mattress store|kitchenware|crockery|home appliances)\b/],
  ['shopping', /\b(?:jewell?ers|jewell?ry|watch store|luggage store|opticians|opticals|eyewear)\b/],
  ['essentials.household', /\b(?:laundry|laundromat|dry clean(?:ers|ing)|housekeeping|cleaning services|home cleaning|pest control)\b/],
  ['bills.professional', /\b(?:plumber|plumbing services|electrician|carpenter|(?:ac|appliance|fridge) repair|locksmith)\b/],
  ['bills.utilities', /\b(?:(?:electricity|power|water|gas) bill|piped gas|gas cylinder|lpg refill)\b/],
  ['bills.internet', /\b(?:broad ?band|internet bill|wi ?fi (?:recharge|bill)|fibernet)\b/],
  ['bills.mobile', /\b(?:(?:mobile|prepaid) recharge|(?:postpaid|mobile) bill)\b/],
  ['entertainment.movie', /\b(?:multiplex|cinemas?|movie tickets?|movie theatre|cineplex)\b/],
  ['entertainment.activity', /\b(?:bowling alley|go karting|amusement park|water park|escape room|gaming zone)\b/],
  ['education.books', /\b(?:book ?(?:shop|stall|store|depot)|booksellers|stationery (?:mart|shop)|stationers)\b/],
  ['education.courses', /\b(?:coaching classes|tuition (?:classes|fees)|course fees|online course)\b/],
  ['travel.flight', /\b(?:airlines|airways|flight ticket|air ticket)\b/],
  ['travel.hotel', /\b(?:resorts?|guest ?house|lodging|hostel stay|hotel (?:booking|stay))\b/],
];

export function businessCategory(value:string):string|undefined {
  if (/\b(?:supplier|supplies|equipment|wholesale|consultancy|school|academy|college|insurance|devices|software|training|distributors?|manufacturers?)\b/.test(value)) return;
  const matches = new Set(descriptors.filter(([,pattern])=>pattern.test(value)).map(([id])=>id));
  if (matches.has('health.dental')) matches.delete('health.doctor');
  if ([...matches].some(id=>id.startsWith('health.'))) matches.delete('health');
  if (matches.has('dining.tea') || matches.has('dining.drinks')) matches.delete('dining.coffee');
  if (matches.size === 1) return [...matches][0];
  if (matches.size > 1) return;
  // Local chemists commonly trade as "<name> Medical". Allow trailing
  // payment-rail text and amounts but never arbitrary medical businesses.
  if (/\bmedical(?: upi| an| pvt ltd| private limited)?(?: \d+){0,2}$/.test(value)) return 'health.medicine';
}
