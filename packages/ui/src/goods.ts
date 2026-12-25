/** Which example photo suits a product, going by its name. Only files in `assets/goods` are named here. */
export type Good =
  | 'avocado'
  | 'bananas'
  | 'beans'
  | 'beef'
  | 'beer'
  | 'biryani'
  | 'bread'
  | 'cabbage'
  | 'cake'
  | 'carrots'
  | 'chapati'
  | 'chicken'
  | 'coffee'
  | 'eggs'
  | 'fish'
  | 'flour'
  | 'greens'
  | 'juice'
  | 'mandazi'
  | 'mangoes'
  | 'milk'
  | 'oil'
  | 'onions'
  | 'passion'
  | 'pharmacy'
  | 'pilau'
  | 'plasters'
  | 'potatoes'
  | 'rice'
  | 'samosa'
  | 'soap'
  | 'spice'
  | 'stove'
  | 'sugar'
  | 'tea'
  | 'tissue'
  | 'tomatoes'
  | 'toothpaste'
  | 'water'
  | 'wine';

/**
 * Whole words, English and Swahili. The first line that fits wins, so what a thing is comes before what is in it.
 * A `null` line names things that have no photo here, and would otherwise be given a wrong one: chocolate milk,
 * banana crisps, goat meat. No picture is better than the wrong picture.
 */
const NAMES: readonly (readonly [Good | null, RegExp])[] = (
  [
    [
      null,
      'chocolate|biscuits?|cookies?|crisps|chips|fries|sweets?|candy|ice cream|yogh?urt|mala|butter|cheese|cream|powder|formula|baby|pets?|dogs?|cats?|feeds?|seeds?|seedlings?|fertili[sz]er',
    ],
    [
      null,
      'lotion|shampoo|conditioner|perfume|make-?up|lipstick|hair|body|detergent|bleach|cleaner|machine|maker|cooker|jiko|heater|kettle|flask|bottles?|holder|dispenser|dish|cup|mug|glass|tray|pan|pot|knife|engine|motor|brake',
    ],
    [
      null,
      'burgers?|pizza|soup|stew|sandwich(es)?|sausages?|smokies|salad|sauce|ketchup|noodles|pasta|spaghetti|coconut|peanut|soda|vinegar',
    ],
    [null, 'shirts?|dress(es)?|shoes?|bags?|cloth|fabric|toys?|books?|phones?|cables?'],
    ['toothpaste', 'toothpaste|dawa ya meno'],
    ['soap', '(bar|bathing|hand|toilet) soap|soap|sabuni'],
    ['tissue', 'tissues?|toilet (paper|rolls?)'],
    ['plasters', 'plasters?|band-?aids?'],
    ['pharmacy', 'panadol|paracetamol'],
    ['pilau', 'pilau|pilaf'],
    ['biryani', 'bir[iy]+ani'],
    ['samosa', 'samosas?|sambusa'],
    ['chapati', 'chapatis?|chapos?'],
    ['mandazi', 'mandazi|mahamri|mahambri'],
    ['cake', '(birthday |vanilla |sponge |fruit )?cakes?|keki'],
    ['flour', 'flour|unga'],
    ['oil', '(cooking|vegetable|sunflower|soya|frying|salad) oil|mafuta ya kupikia'],
    [null, 'oil|mafuta'],
    ['juice', 'juices?|juisi|sharubati'],
    ['spice', 'spices?|masala|mchuzi mix|viungo'],
    ['coffee', 'coffee|cappuccino|latte|kahawa'],
    ['tea', 'tea|chai'],
    ['milk', 'milk|maziwa'],
    ['bread', 'bread|mkate|loaf'],
    ['eggs', 'eggs?|mayai|yai'],
    ['sugar', 'sugar|sukari'],
    ['rice', 'rice|mchele|wali'],
    [null, 'green beans|french beans'],
    ['beans', 'beans?|maharagwe'],
    [null, 'goats?|mbuzi|lamb|mutton|kondoo|pork|camel|liver|maini|matumbo|minced?'],
    ['chicken', '(roast|grilled|whole|broiler) chicken|chicken|kuku'],
    ['beef', 'beef|nyama ya ng.?ombe|steak'],
    ['fish', 'fish|samaki|tilapia'],
    ['wine', 'wine|mvinyo'],
    ['beer', 'beer|lager|bia'],
    ['water', '(drinking|mineral|bottled) water|maji|water'],
    ['cabbage', 'cabbages?|kabichi'],
    ['greens', 'spinach|mchicha'],
    ['carrots', 'carrots?|karoti'],
    ['tomatoes', 'tomato(es)?|nyanya'],
    ['onions', 'onions?|vitunguu|kitunguu'],
    [null, 'sweet potato(es)?|viazi vitamu'],
    ['potatoes', 'potato(es)?|viazi|waru'],
    ['bananas', 'bananas?|ndizi'],
    ['mangoes', 'mango(e?s)?|maembe|embe'],
    ['avocado', 'avocados?|parachichi'],
    ['passion', 'passion( fruits?)?'],
  ] as const
).map(([good, words]) => [good, new RegExp(`(^|[^\\p{L}])(${words})(?![\\p{L}])`, 'iu')] as const);

export const goodOf = (name: string): Good | null => NAMES.find(([, words]) => words.test(name))?.[0] ?? null;
