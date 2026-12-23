/**
 * The parser's built-in vocabulary.
 *
 * This is the cold-start knowledge that makes "450 uber to office" work on
 * day one, before the app has learned anything about you. Every entry here
 * is a *default* — a learned `ClassificationRule` always wins over it.
 *
 * Deliberately excludes words that are common in other contexts (e.g. "house",
 * "market", "order", "bought") even where a real-world merchant list would
 * include them — a single generic token deciding a category is how you get
 * silently wrong classifications. See `ClassificationRule` for how those gaps
 * get closed per-user instead: teach it once, it remembers.
 */

export interface MerchantEntry {
  /** Canonical display name, e.g. "Uber". */
  name: string;
  /** Lowercase tokens that identify it. */
  aliases: string[];
  categoryId: string;
  contexts?: string[];
}

export const MERCHANTS: MerchantEntry[] = [
  // Cabs / ride-hailing
  { name: "Uber", aliases: ["uber"], categoryId: "transport.cab" },
  { name: "Ola", aliases: ["ola"], categoryId: "transport.cab" },
  { name: "Rapido", aliases: ["rapido"], categoryId: "transport.cab" },
  { name: "BluSmart", aliases: ["blusmart"], categoryId: "transport.cab" },
  { name: "Namma Yatri", aliases: ["nammayatri"], categoryId: "transport.cab" },
  { name: "inDrive", aliases: ["indrive"], categoryId: "transport.cab" },
  { name: "Meru", aliases: ["meru"], categoryId: "transport.cab" },
  // Fuel
  { name: "HPCL", aliases: ["hpcl"], categoryId: "transport.fuel" },
  { name: "BPCL", aliases: ["bpcl"], categoryId: "transport.fuel" },
  { name: "Indian Oil", aliases: ["ioc", "indianoil"], categoryId: "transport.fuel" },
  // Food delivery
  { name: "Swiggy", aliases: ["swiggy"], categoryId: "dining" },
  { name: "Zomato", aliases: ["zomato"], categoryId: "dining" },
  // User preference: these platforms belong to Food & Dining.
  { name: "District", aliases: ["district"], categoryId: "dining" },
  // Groceries / quick-commerce
  { name: "Blinkit", aliases: ["blinkit", "grofers"], categoryId: "dining.quick-commerce" },
  { name: "Zepto", aliases: ["zepto", "zeptonow", "zepto now"], categoryId: "dining.quick-commerce" },
  { name: "Instamart", aliases: ["instamart"], categoryId: "dining.quick-commerce" },
  { name: "BigBasket", aliases: ["bigbasket", "big basket"], categoryId: "dining.groceries" },
  { name: "DMart", aliases: ["dmart", "d mart", "dmart ready", "dmartready"], categoryId: "dining.groceries" },
  { name: "Reliance Fresh", aliases: ["reliancefresh", "reliancesmart", "reliance smart", "smart bazaar"], categoryId: "dining.groceries" },
  { name: "Nature's Basket", aliases: ["naturesbasket"], categoryId: "dining.groceries" },
  { name: "Star Bazaar", aliases: ["starbazaar"], categoryId: "dining.groceries" },
  { name: "Spencer's", aliases: ["spencers"], categoryId: "dining.groceries" },
  { name: "JioMart", aliases: ["jiomart", "jio mart"], categoryId: "dining.quick-commerce" },
  { name: "Amazon Fresh", aliases: ["amazonfresh", "amazon fresh"], categoryId: "dining.groceries" },
  // Shopping — general / marketplaces
  { name: "Amazon", aliases: ["amazon"], categoryId: "shopping.marketplace" },
  { name: "Flipkart", aliases: ["flipkart"], categoryId: "shopping.marketplace" },
  { name: "Decathlon", aliases: ["decathlon"], categoryId: "shopping" },
  { name: "Ajio", aliases: ["ajio"], categoryId: "shopping.clothing" },
  { name: "Tata Cliq", aliases: ["tatacliq"], categoryId: "shopping" },
  { name: "Nykaa", aliases: ["nykaa"], categoryId: "shopping.beauty" },
  // Shopping — clothes
  { name: "Myntra", aliases: ["myntra"], categoryId: "shopping.clothing" },
  { name: "Zara", aliases: ["zara"], categoryId: "shopping.clothing" },
  { name: "Uniqlo", aliases: ["uniqlo"], categoryId: "shopping.clothing" },
  { name: "Levi's", aliases: ["levis"], categoryId: "shopping.clothing" },
  { name: "Westside", aliases: ["westside"], categoryId: "shopping.clothing" },
  { name: "Pantaloons", aliases: ["pantaloons"], categoryId: "shopping.clothing" },
  { name: "Allen Solly", aliases: ["allensolly"], categoryId: "shopping.clothing" },
  { name: "Van Heusen", aliases: ["vanheusen"], categoryId: "shopping.clothing" },
  { name: "Louis Philippe", aliases: ["louisphilippe"], categoryId: "shopping.clothing" },
  { name: "Peter England", aliases: ["peterengland"], categoryId: "shopping.clothing" },
  { name: "Rare Rabbit", aliases: ["rarerabbit"], categoryId: "shopping.clothing" },
  { name: "Snitch", aliases: ["snitch"], categoryId: "shopping.clothing" },
  { name: "Bewakoof", aliases: ["bewakoof"], categoryId: "shopping.clothing" },
  // Shopping — electronics
  { name: "Croma", aliases: ["croma"], categoryId: "shopping.electronics" },
  { name: "Reliance Digital", aliases: ["reliancedigital"], categoryId: "shopping.electronics" },
  { name: "Vijay Sales", aliases: ["vijaysales"], categoryId: "shopping.electronics" },
  { name: "Samsung", aliases: ["samsung"], categoryId: "shopping.electronics" },
  { name: "OnePlus", aliases: ["oneplus"], categoryId: "shopping.electronics" },
  // Home
  { name: "IKEA", aliases: ["ikea"], categoryId: "shopping.home" },
  { name: "Urban Company", aliases: ["urbancompany", "uc"], categoryId: "shopping.home" },
  { name: "Housejoy", aliases: ["housejoy"], categoryId: "shopping.home" },
  { name: "NoBroker", aliases: ["nobroker"], categoryId: "shopping.home" },
  // Subscriptions / OTT
  { name: "Netflix", aliases: ["netflix"], categoryId: "entertainment.ott" },
  { name: "Spotify", aliases: ["spotify"], categoryId: "entertainment.ott" },
  { name: "Hotstar", aliases: ["hotstar", "jiohotstar"], categoryId: "entertainment.ott" },
  { name: "Prime", aliases: ["primevideo", "prime video"], categoryId: "entertainment.ott" },
  { name: "YouTube Premium", aliases: ["youtube"], categoryId: "entertainment.ott" },
  { name: "Disney+", aliases: ["disneyplus"], categoryId: "entertainment.ott" },
  { name: "SonyLIV", aliases: ["sonyliv"], categoryId: "entertainment.ott" },
  { name: "ZEE5", aliases: ["zee5"], categoryId: "entertainment.ott" },
  { name: "JioCinema", aliases: ["jiocinema"], categoryId: "entertainment.ott" },
  { name: "Voot", aliases: ["voot"], categoryId: "entertainment.ott" },
  { name: "MX Player", aliases: ["mxplayer"], categoryId: "entertainment.ott" },
  { name: "Aha", aliases: ["ahavideo"], categoryId: "entertainment.ott" },
  { name: "ALTBalaji", aliases: ["altbalaji"], categoryId: "entertainment.ott" },
  { name: "Apple TV", aliases: ["appletv"], categoryId: "entertainment.ott" },
  { name: "Apple Music", aliases: ["applemusic"], categoryId: "entertainment.ott" },
  { name: "Audible", aliases: ["audible"], categoryId: "entertainment.ott" },
  { name: "Notion", aliases: ["notion"], categoryId: "bills.software" },
  { name: "Dropbox", aliases: ["dropbox"], categoryId: "bills.software" },
  { name: "Google One", aliases: ["googleone"], categoryId: "bills.software" },
  { name: "iCloud", aliases: ["icloud"], categoryId: "bills.software" },
  { name: "Microsoft 365", aliases: ["microsoft365"], categoryId: "bills.software" },
  { name: "Adobe", aliases: ["adobe"], categoryId: "bills.software" },
  { name: "Canva", aliases: ["canva"], categoryId: "bills.software" },
  { name: "ChatGPT", aliases: ["chatgpt", "openai"], categoryId: "bills.software" },
  { name: "Claude", aliases: ["claude", "anthropic"], categoryId: "bills.software" },
  { name: "Gemini", aliases: ["geminiapi"], categoryId: "bills.software" },
  { name: "Xbox Game Pass", aliases: ["xbox game pass", "xboxgamepass"], categoryId: "bills.subscription" },
  { name: "PlayStation Plus", aliases: ["playstation plus", "ps plus", "psplus"], categoryId: "bills.subscription" },
  { name: "Apple Arcade", aliases: ["apple arcade", "applearcade"], categoryId: "bills.subscription" },
  { name: "YouTube Music", aliases: ["youtube music", "youtubemusic"], categoryId: "entertainment.ott" },
  { name: "Amazon Prime", aliases: ["amazon prime", "amazon prime membership", "amazonprime"], categoryId: "bills.subscription" },
  { name: "Apple One", aliases: ["apple one","appleone"], categoryId: "bills.subscription" },
  { name: "LinkedIn Premium", aliases: ["linkedin premium","linkedinpremium"], categoryId: "bills.subscription" },
  { name: "Perplexity Pro", aliases: ["perplexity pro","perplexityai"], categoryId: "bills.software" },
  { name: "GitHub Copilot", aliases: ["github copilot","githubcopilot"], categoryId: "bills.software" },
  // Mobile / telecom
  { name: "Jio", aliases: ["jio"], categoryId: "bills.mobile" },
  { name: "Airtel", aliases: ["airtel"], categoryId: "bills.mobile" },
  { name: "Vodafone Idea", aliases: ["vodafone", "vi"], categoryId: "bills.mobile" },
  { name: "BSNL", aliases: ["bsnl"], categoryId: "bills.mobile" },
  // Cafes
  { name: "Starbucks", aliases: ["starbucks"], categoryId: "dining.coffee" },
  { name: "Blue Tokai", aliases: ["bluetokai"], categoryId: "dining.coffee" },
  { name: "Third Wave", aliases: ["thirdwave"], categoryId: "dining.coffee" },
  { name: "Tim Hortons", aliases: ["timhortons"], categoryId: "dining.coffee" },
  { name: "Costa Coffee", aliases: ["costa", "costacoffee"], categoryId: "dining.coffee" },
  { name: "Chaayos", aliases: ["chaayos"], categoryId: "dining.tea" },
  { name: "Chai Point", aliases: ["chaipoint"], categoryId: "dining.tea" },
  { name: "Cafe Coffee Day", aliases: ["ccd", "cafecoffeeday"], categoryId: "dining.coffee" },
  { name: "Barista", aliases: ["barista"], categoryId: "dining.coffee" },
  { name: "Dunkin'", aliases: ["dunkin"], categoryId: "dining.coffee" },
  { name: "Keventers", aliases: ["keventers"], categoryId: "dining.tea" },
  { name: "Subko", aliases: ["subko"], categoryId: "dining.coffee" },
  { name: "Pret", aliases: ["pret"], categoryId: "dining.coffee" },
  // Bakeries
  { name: "Magnolia Bakery", aliases: ["magnolia"], categoryId: "dining.bakery" },
  { name: "Theobroma", aliases: ["theobroma"], categoryId: "dining.bakery" },
  { name: "Monginis", aliases: ["monginis"], categoryId: "dining.bakery" },
  { name: "Mio Amore", aliases: ["mioamore"], categoryId: "dining.bakery" },
  { name: "Smoor", aliases: ["smoor"], categoryId: "dining.bakery" },
  { name: "Bakingo", aliases: ["bakingo"], categoryId: "dining.bakery" },
  { name: "Paris Baguette", aliases: ["parisbaguette"], categoryId: "dining.bakery" },
  // Fast food
  { name: "Domino's", aliases: ["dominos", "domino"], categoryId: "dining.restaurant" },
  { name: "McDonald's", aliases: ["mcdonalds", "mcd"], categoryId: "dining.restaurant" },
  { name: "KFC", aliases: ["kfc"], categoryId: "dining.restaurant" },
  { name: "Burger King", aliases: ["burgerking", "bk"], categoryId: "dining.restaurant" },
  { name: "Subway", aliases: ["subway"], categoryId: "dining.restaurant" },
  { name: "Pizza Hut", aliases: ["pizzahut"], categoryId: "dining.restaurant" },
  { name: "Wendy's", aliases: ["wendys"], categoryId: "dining.restaurant" },
  { name: "Taco Bell", aliases: ["tacobell"], categoryId: "dining.restaurant" },
  // Restaurants / bars known by name
  { name: "Toit", aliases: ["toit"], categoryId: "dining.drinks" },
  { name: "Doolally", aliases: ["doolally"], categoryId: "dining.drinks" },
  { name: "Farzi Cafe", aliases: ["farzicafe"], categoryId: "dining.restaurant" },
  { name: "Smoke House Deli", aliases: ["smokehousedeli"], categoryId: "dining.restaurant" },
  { name: "Haldiram's", aliases: ["haldirams"], categoryId: "dining.restaurant" },
  // Cinema
  { name: "BookMyShow", aliases: ["bookmyshow", "bms"], categoryId: "entertainment.movie" },
  { name: "PVR", aliases: ["pvr", "inox"], categoryId: "entertainment.movie" },
  { name: "Cinepolis", aliases: ["cinepolis"], categoryId: "entertainment.movie" },
  { name: "Carnival Cinemas", aliases: ["carnivalcinemas"], categoryId: "entertainment.movie" },
  { name: "MovieMax", aliases: ["moviemax"], categoryId: "entertainment.movie" },
  // Gaming
  { name: "Steam", aliases: ["steam"], categoryId: "entertainment.games" },
  { name: "Epic Games", aliases: ["epicgames"], categoryId: "entertainment.games" },
  { name: "Nintendo", aliases: ["nintendo"], categoryId: "entertainment.games" },
  // Fitness
  { name: "Cult.fit", aliases: ["cult", "cultfit"], categoryId: "health.gym" },
  // Pharmacy / health
  { name: "Apollo Pharmacy", aliases: ["apollopharmacy", "apollo pharmacy"], categoryId: "health.medicine" },
  { name: "PharmEasy", aliases: ["pharmeasy"], categoryId: "health.medicine" },
  { name: "Tata 1mg", aliases: ["1mg", "tata1mg"], categoryId: "health.medicine" },
  { name: "Netmeds", aliases: ["netmeds"], categoryId: "health.medicine" },
  { name: "MedPlus", aliases: ["medplus"], categoryId: "health.medicine" },
  { name: "Practo", aliases: ["practo"], categoryId: "health.doctor" },
  // Insurance
  { name: "LIC", aliases: ["lic"], categoryId: "bills.insurance" },
  { name: "HDFC Life", aliases: ["hdfclife"], categoryId: "bills.insurance" },
  { name: "ICICI Prudential", aliases: ["iciciprudential", "icicipru"], categoryId: "bills.insurance" },
  { name: "Star Health", aliases: ["starhealth"], categoryId: "bills.insurance" },
  { name: "Niva Bupa", aliases: ["nivabupa"], categoryId: "bills.insurance" },
  { name: "Bajaj Allianz", aliases: ["bajajallianz"], categoryId: "bills.insurance" },
  { name: "Tata AIG", aliases: ["tataaig"], categoryId: "bills.insurance" },
  { name: "ACKO", aliases: ["acko"], categoryId: "bills.insurance" },
  { name: "Digit Insurance", aliases: ["digitinsurance", "godigit"], categoryId: "bills.insurance" },
  // Education
  { name: "BYJU'S", aliases: ["byjus"], categoryId: "education" },
  { name: "Unacademy", aliases: ["unacademy"], categoryId: "education" },
  { name: "Vedantu", aliases: ["vedantu"], categoryId: "education" },
  { name: "PhysicsWallah", aliases: ["physicswallah", "pw"], categoryId: "education" },
  { name: "upGrad", aliases: ["upgrad"], categoryId: "education" },
  { name: "Coursera", aliases: ["coursera"], categoryId: "education" },
  { name: "Udemy", aliases: ["udemy"], categoryId: "education" },
  { name: "Scaler", aliases: ["scaler"], categoryId: "education" },
  { name: "GeeksforGeeks", aliases: ["geeksforgeeks", "gfg"], categoryId: "education" },
  // Protein / diet
  { name: "MuscleBlaze", aliases: ["muscleblaze", "optimumnutrition"], categoryId: "essentials" },
  { name: "MyProtein", aliases: ["myprotein"], categoryId: "essentials" },
  { name: "Avvatar", aliases: ["avvatar"], categoryId: "essentials" },
  { name: "The Whole Truth", aliases: ["wholetruth"], categoryId: "essentials" },
  { name: "Epigamia", aliases: ["epigamia"], categoryId: "essentials" },
  // Travel
  { name: "IndiGo", aliases: ["indigo"], categoryId: "travel.flight" },
  { name: "IRCTC", aliases: ["irctc"], categoryId: "travel" },
  { name: "MakeMyTrip", aliases: ["makemytrip", "mmt"], categoryId: "travel" },
  { name: "Goibibo", aliases: ["goibibo"], categoryId: "travel" },
  { name: "Booking.com", aliases: ["bookingcom"], categoryId: "travel.hotel" },
  { name: "Agoda", aliases: ["agoda"], categoryId: "travel.hotel" },
  { name: "Airbnb", aliases: ["airbnb"], categoryId: "travel.hotel" },
  { name: "Cleartrip", aliases: ["cleartrip"], categoryId: "travel" },
  { name: "Yatra", aliases: ["yatra"], categoryId: "travel" },
  { name: "Ixigo", aliases: ["ixigo"], categoryId: "travel" },
  { name: "EaseMyTrip", aliases: ["easemytrip"], categoryId: "travel" },
];

export interface ActivityEntry {
  /** Lowercase keywords that trigger this activity. */
  keywords: string[];
  categoryId: string;
  contexts?: string[];
  /**
   * Higher wins when a phrase mentions several activities.
   * A "dinner + drinks" is primarily a dinner.
   */
  weight: number;
}

export const ACTIVITIES: ActivityEntry[] = [
  // Dining — meal-time-specific, so the parser can hand back a Type leaf
  // directly ("lunch with friends" → dining.lunch) instead of just the
  // parent category, matching how confident a human would be from the word.
  { keywords: ["breakfast", "brunch"], categoryId: "dining.breakfast", weight: 8 },
  { keywords: ["lunch"], categoryId: "dining.lunch", weight: 8 },
  { keywords: ["dinner", "supper"], categoryId: "dining.dinner", weight: 8 },
  {
    keywords: ["coffee", "cafe", "cafes", "latte", "cappuccino", "chai", "tea", "espresso", "americano", "mocha", "macchiato", "frappe", "frappuccino", "matcha", "boba"],
    categoryId: "dining.coffee",
    weight: 7,
  },
  {
    keywords: [
      "bakery", "bakeries", "bakehouse", "bakes", "cake", "cakes", "cupcake", "cupcakes",
      "pastry", "pastries", "brownie", "brownies", "cookie", "cookies", "donut", "donuts",
      "doughnut", "doughnuts", "muffin", "muffins", "tart", "tarts", "cheesecake", "macaron",
      "macarons", "confectionery", "patisserie", "croissant", "dessert", "desserts",
    ],
    categoryId: "dining.snacks",
    weight: 7,
  },
  {
    keywords: [
      "drinks", "drink", "beer", "wine", "cocktail", "cocktails", "mocktail", "pub", "bar",
      "whisky", "whiskey", "vodka", "rum", "tequila", "booze", "alcohol", "pint", "pints",
      "shots", "brewery", "brewpub", "taproom", "liquor", "nightclub",
    ],
    categoryId: "dining.drinks",
    contexts: ["alcohol"],
    weight: 5,
  },
  // Dining — meal-time-agnostic: no way to tell breakfast from dinner from
  // "biryani" alone, so these stay at the parent category with no Type.
  {
    keywords: [
      "meal", "restaurant", "restaurants", "eatery", "diner", "bistro", "canteen", "dhaba",
      "ate", "eating", "food", "biryani", "pizza", "burger", "thali", "buffet", "tandoor",
      "tandoori", "kebab", "kabab", "paratha", "naan", "roti", "dosa", "idli", "vada",
      "uttapam", "chole", "bhature", "chaat", "golgappa", "bhel", "misal", "poha", "frankie",
      "momos", "chowmein", "manchurian", "bhaji",
    ],
    categoryId: "dining",
    weight: 8,
  },
  // Dining — fast food, folded into dining since it's the same money question
  {
    keywords: ["fries", "sandwich", "sandwiches", "wrap", "wraps", "taco", "tacos", "burrito", "burritos", "shawarma", "nuggets", "hotdog"],
    categoryId: "dining",
    weight: 6,
  },
  {
    keywords: ["delivery", "delivered", "ordered", "order", "takeaway", "takeout", "parcel"],
    categoryId: "dining",
    weight: 6,
  },
  // Transport
  {
    keywords: ["cab", "cabs", "taxi", "taxis", "ride", "auto", "autorickshaw", "rickshaw"],
    categoryId: "transport.cab",
    weight: 8,
  },
  { keywords: ["metro"], categoryId: "transport.metro", weight: 8 },
  { keywords: ["train", "railway"], categoryId: "transport.train", weight: 8 },
  { keywords: ["bus"], categoryId: "transport.bus", weight: 8 },
  { keywords: ["petrol", "diesel", "fuel", "cng"], categoryId: "transport.fuel", weight: 9 },
  { keywords: ["parking", "toll", "fastag"], categoryId: "transport.parking", weight: 9 },
  // Entertainment
  {
    keywords: ["movie", "movies", "cinema", "film", "films", "imax", "theatre", "theater"],
    categoryId: "entertainment.movie",
    weight: 8,
  },
  {
    keywords: ["concert", "concerts", "gig", "standup", "comedy", "show", "shows", "festival", "festivals", "exhibition", "karaoke", "bowling"],
    categoryId: "entertainment.event",
    weight: 8,
  },
  {
    keywords: ["game", "games", "gaming", "playstation", "xbox", "console", "arcade"],
    categoryId: "entertainment.games",
    weight: 8,
  },
  {
    keywords: ["party", "houseparty"],
    categoryId: "entertainment.event",
    weight: 8,
  },
  // Essentials
  {
    keywords: [
      "groceries", "grocery", "kirana", "provisions", "ration", "vegetables", "vegetable",
      "veggies", "milk", "fruits", "fruit", "supermarket", "rice", "atta", "flour", "dal",
      "lentils", "pulses", "oil", "ghee", "butter", "cheese", "curd", "yogurt", "paneer",
      "tofu", "spices", "masala", "sugar", "salt", "cereal", "cereals", "noodles", "pasta",
      "snacks", "chips", "biscuits", "biscuit", "juice",
    ],
    categoryId: "essentials",
    weight: 9,
  },
  {
    keywords: [
      "protein", "whey", "casein", "creatine", "supplement", "supplements", "oats", "diet",
      "eggs", "gainer", "bcaa", "electrolytes", "nutrition", "muesli",
    ],
    categoryId: "essentials",
    weight: 9,
  },
  {
    keywords: ["shampoo", "conditioner", "soap", "toiletries", "deodorant", "toothpaste", "toothbrush", "mouthwash", "razor", "razors", "shaving"],
    categoryId: "essentials",
    weight: 9,
  },
  {
    keywords: ["skincare", "moisturizer", "moisturiser", "sunscreen", "serum", "facewash", "toner", "cream", "lotion", "cleanser"],
    categoryId: "shopping.personal",
    weight: 9,
  },
  {
    keywords: ["medicine", "medicines", "pharmacy", "chemist", "tablet", "tablets", "capsule", "capsules", "syrup", "prescription", "meds"],
    categoryId: "health.medicine",
    weight: 9,
  },
  // Shopping
  {
    keywords: [
      "clothes", "clothing", "apparel", "fashion", "shirt", "tshirt", "jeans", "trousers",
      "pants", "suit", "blazer", "jacket", "coat", "kurta", "dress", "shoes", "sneakers",
      "boots", "sandals", "slippers", "belt", "socks",
    ],
    categoryId: "shopping.clothing",
    weight: 8,
  },
  {
    keywords: [
      "phone", "laptop", "headphones", "earbuds", "airpods", "charger", "monitor", "keyboard",
      "electronics", "gadget", "gadgets", "speaker", "router", "printer", "powerbank",
    ],
    categoryId: "shopping.electronics",
    weight: 8,
  },
  {
    keywords: [
      "furniture", "decor", "kitchen", "sofa", "mattress", "curtain", "utensils", "cookware",
      "plumber", "electrician", "carpenter", "repair", "repairs", "handyman",
    ],
    categoryId: "shopping.home",
    weight: 7,
  },
  // Gifts
  {
    keywords: ["gift", "gifts", "present", "presents", "voucher"],
    categoryId: "gifts",
    weight: 7,
  },
  // Bills
  { keywords: ["rent"], categoryId: "bills.rent", weight: 10 },
  { keywords: ["recharge", "mobile", "postpaid", "prepaid"], categoryId: "bills.mobile", weight: 9 },
  { keywords: ["internet", "wifi", "broadband", "fiber", "fibre"], categoryId: "bills.internet", weight: 9 },
  { keywords: ["electricity", "water", "utility", "utilities", "lpg", "cylinder", "maintenance"], categoryId: "bills.utilities", weight: 9 },
  { keywords: ["subscription", "subscriptions", "renewal"], categoryId: "bills.subscription", weight: 8 },
  { keywords: ["insurance", "premium", "policy", "mediclaim"], categoryId: "bills.insurance", weight: 9 },
  { keywords: ["fee", "fees", "penalty", "surcharge"], categoryId: "bills.fees", weight: 9 },
  // Health
  {
    keywords: ["gym", "workout", "workouts", "trainer", "training", "fitness", "membership", "boxing", "yoga", "pilates", "crossfit", "zumba", "swimming"],
    categoryId: "health.gym",
    weight: 9,
  },
  {
    keywords: ["dentist", "dental", "dentistry"],
    categoryId: "health.dental",
    weight: 9,
  },
  {
    keywords: ["doctor", "clinic", "hospital", "consultation", "checkup", "diagnostic", "scan", "lab"],
    categoryId: "health.doctor",
    weight: 9,
  },
  { keywords: ["massage", "spa", "therapy", "salon", "haircut", "facial", "grooming", "barber"], categoryId: "health", weight: 8 },
  // Travel
  { keywords: ["flight"], categoryId: "travel.flight", weight: 7 },
  { keywords: ["hotel", "airbnb"], categoryId: "travel.hotel", weight: 7 },
  { keywords: ["trip", "vacation", "holiday"], categoryId: "travel", weight: 6 },
  // Education
  {
    keywords: [
      "tuition", "course", "courses", "class", "classes", "workshop", "bootcamp",
      "certification", "textbook", "textbooks", "coaching",
    ],
    categoryId: "education",
    weight: 8,
  },
];

export interface ContextEntry {
  keywords: string[];
  context: string;
}

export const CONTEXT_KEYWORDS: ContextEntry[] = [
  // People
  {
    keywords: ["friend", "friends", "gang", "buddies", "squad", "mates", "guys", "boys", "girls", "crew"],
    context: "friends",
  },
  {
    keywords: ["date", "dating", "her", "him", "gf", "bf", "girlfriend", "boyfriend", "tinder", "bumble", "hinge", "crush"],
    context: "dating",
  },
  {
    keywords: ["office", "work", "client", "colleague", "colleagues", "team", "boss", "manager"],
    context: "work",
  },
  {
    keywords: ["family", "mom", "mum", "dad", "parents", "sister", "brother", "cousin", "wife", "husband"],
    context: "family",
  },
  { keywords: ["alone", "myself", "solo"], context: "solo" },
  // Purpose
  { keywords: ["commute", "commuting"], context: "commute" },
  { keywords: ["airport"], context: "airport" },
  { keywords: ["personal"], context: "personal" },
  // Occasion
  { keywords: ["birthday"], context: "birthday" },
  { keywords: ["wedding", "marriage"], context: "wedding" },
  { keywords: ["anniversary"], context: "anniversary" },
  { keywords: ["party", "houseparty"], context: "party" },
  { keywords: ["trip", "vacation", "holiday"], context: "vacation" },
  { keywords: ["celebration", "festival", "diwali", "holi"], context: "celebration" },
  // Attributes
  { keywords: ["shared", "split"], context: "shared" },
  { keywords: ["reimbursable", "reimburse", "reimbursed"], context: "reimbursable" },
  { keywords: ["impulse", "impulsive"], context: "impulse" },
];

/** Words that never carry meaning for classification. */
export const STOP_WORDS = new Set([
  "a", "an", "and", "at", "for", "from", "in", "of", "on", "the", "to", "with",
  "was", "were", "is", "it", "my", "me", "i", "we", "some", "few", "got",
  "paid", "spent", "bought", "rs", "rupees", "inr",
]);
