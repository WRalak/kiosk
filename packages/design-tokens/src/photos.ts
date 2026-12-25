/**
 * Real photos shown for a product or a kind of shop until the shop adds its own. All are CC BY 2.0, found through Open
 * Images, and were cropped and made smaller. The licence asks that each photographer is named: the site's /photo-credits does.
 */
export interface PhotoCredit {
  /** The file's name in packages/ui/assets/goods. */
  photo: string;
  title: string;
  by: string;
  link: string;
}
export const PHOTO_LICENCE = {
  name: 'CC BY 2.0',
  link: 'https://creativecommons.org/licenses/by/2.0/',
} as const;
export const PHOTO_CREDITS: readonly PhotoCredit[] = [
  {
    photo: 'milk',
    title: 'Got Cookies?',
    by: '~Pawsitive~Candie_N',
    link: 'https://www.flickr.com/photos/scjn/3533592997',
  },
  {
    photo: 'bread',
    title: 'P1080094.jpg',
    by: 'Scott Rubin',
    link: 'https://www.flickr.com/photos/apreche/12738874245',
  },
  {
    photo: 'eggs',
    title: 'Ovos, Huevos, Eggs',
    by: 'Victoria Rachitzky Hoch',
    link: 'https://www.flickr.com/photos/viclic/272759452',
  },
  {
    photo: 'flour',
    title:
      '300ml de água morna + 100ml de óleo + o tablete de fermento + 1 colher de sobremesa de açúcar + a mesma qtdd em sal, misture até dissover o fermento',
    by: 'Veg Lanches Each',
    link: 'https://www.flickr.com/photos/veglanches/2883098341',
  },
  {
    photo: 'sugar',
    title: 'Sugar',
    by: 'Melissa Wiese',
    link: 'https://www.flickr.com/photos/42dreams/2452033439',
  },
  {
    photo: 'rice',
    title: 'rice bowl',
    by: 'georgereyes',
    link: 'https://www.flickr.com/photos/george_reyes/391843903',
  },
  {
    photo: 'oil',
    title: 'Soybean Oil, Meal and Beans',
    by: 'United Soybean Board',
    link: 'https://www.flickr.com/photos/unitedsoybean/10059732523',
  },
  {
    photo: 'spice',
    title: 'masala dabi',
    by: 'Madhav Pai',
    link: 'https://www.flickr.com/photos/madpai/321092130',
  },
  {
    photo: 'beans',
    title: 'Black and White Beans',
    by: 'cookbookman17',
    link: 'https://www.flickr.com/photos/cookbookman/5683907585',
  },
  {
    photo: 'pharmacy',
    title: 'Pills / Pillen II',
    by: 'Christian Schnettelker',
    link: 'https://www.flickr.com/photos/manoftaste-de/17783209085',
  },
  {
    photo: 'plasters',
    title: 'Pleister(werk)',
    by: 'Jim_K-Town',
    link: 'https://www.flickr.com/photos/innovaticlab/5714091328',
  },
  {
    photo: 'mandazi',
    title: 'Kenyan tea time',
    by: 'Maureen Didde',
    link: 'https://www.flickr.com/photos/maureendidde/3189394642',
  },
  {
    photo: 'cake',
    title: 'charlotte de fresas',
    by: 'franzconde',
    link: 'https://www.flickr.com/photos/79928508@N00/5691299996',
  },
  {
    photo: 'coffee',
    title: 'Lovely, lovely cappuccino',
    by: 'Ingrid Richter',
    link: 'https://www.flickr.com/photos/ikrichter/6055518807/',
  },
  {
    photo: 'tea',
    title: 'Bunshop',
    by: 'MonkeyMyshkin',
    link: 'https://www.flickr.com/photos/monkeymyshkin/42816272',
  },
  {
    photo: 'beef',
    title: 'steak for lunch',
    by: 'Steven Damron',
    link: 'https://www.flickr.com/photos/sadsnaps/4642865533',
  },
  {
    photo: 'chicken',
    title: 'The Elusive Roast Chicken',
    by: 'Callie Reed',
    link: 'https://www.flickr.com/photos/machineisorganic/3279755521',
  },
  {
    photo: 'fish',
    title: 'Freshly caught tilapia',
    by: 'Jeremy Weate',
    link: 'https://www.flickr.com/photos/73542590@N00/4878741694',
  },
  {
    photo: 'soap',
    title: 'Color soap bars on fluffy white towel',
    by: 'Horia Varlan',
    link: 'https://www.flickr.com/photos/horiavarlan/4263233765',
  },
  {
    photo: 'tissue',
    title: 'Wipe out',
    by: 'Kyknoord',
    link: 'https://www.flickr.com/photos/kyknoord/390035987',
  },
  {
    photo: 'toothpaste',
    title: 'Toothbrush (71/365)',
    by: 'Lars P.',
    link: 'https://www.flickr.com/photos/lars_p/4468022966',
  },
  {
    photo: 'tomatoes',
    title: 'vine ripened tomatoes',
    by: 'www.bluewaikiki.com',
    link: 'https://www.flickr.com/photos/lfl/3606304866',
  },
  {
    photo: 'onions',
    title: 'Red Onions',
    by: 'Market Manager',
    link: 'https://www.flickr.com/photos/37884983@N03/3535982781',
  },
  {
    photo: 'potatoes',
    title: 'Potatoes',
    by: 'Bart Everson',
    link: 'https://www.flickr.com/photos/editor/3549887095',
  },
  {
    photo: 'bananas',
    title: 'everyone misses you, lou reed :  bananas, ferry building, san francisco (2012)',
    by: 'torbakhopper',
    link: 'https://www.flickr.com/photos/gazeronly/7849659582',
  },
  {
    photo: 'mangoes',
    title:
      '#mango #basket #wicker #rustic #greenwich #green #greengrocers #autumn #market #fruit #yum - @lucysheepie',
    by: 'Wicker Paradise',
    link: 'https://www.flickr.com/photos/wicker-furniture/11475851684',
  },
  {
    photo: 'avocado',
    title: 'avocado',
    by: 'olle svensson',
    link: 'https://www.flickr.com/photos/ollesvensson/3114503026',
  },
  {
    photo: 'greens',
    title: 'White Chicken Alfredo Lasagna',
    by: 'Anna B',
    link: 'https://www.flickr.com/photos/annas_bananas/8039953648',
  },
  {
    photo: 'cabbage',
    title: 'DSC_4192.jpg',
    by: 'acazorzi',
    link: 'https://www.flickr.com/photos/13347661@N02/12566043443',
  },
  {
    photo: 'carrots',
    title: 'Carrots',
    by: 'Tim Parkinson',
    link: 'https://www.flickr.com/photos/timparkinson/2909536818',
  },
  {
    photo: 'juice',
    title: 'orange juice',
    by: 'Geoff Peters',
    link: 'https://www.flickr.com/photos/gpeters/3249410157',
  },
  {
    photo: 'water',
    title: 'Water',
    by: 'Brian Smithson',
    link: 'https://www.flickr.com/photos/smithser/7239957418',
  },
  {
    photo: 'beer',
    title: 'Cerveja',
    by: 'Isabel Cruz',
    link: 'https://www.flickr.com/photos/windisab/228626557/',
  },
  {
    photo: 'wine',
    title: '"La copa inclinada color"',
    by: 'hey Frank!',
    link: 'https://www.flickr.com/photos/heyfrank/5119090433/',
  },
  {
    photo: 'pilau',
    title: 'Kitchiri',
    by: 'Francis Bijl',
    link: 'https://www.flickr.com/photos/frenkieb/270045748',
  },
  {
    photo: 'biryani',
    title: "shyam shyam's malay biryani",
    by: 'Shehal Joseph',
    link: 'https://www.flickr.com/photos/shehal/2212318488',
  },
  {
    photo: 'chapati',
    title: 'Homemade Chinese pancakes for Peking duck',
    by: 'Joy',
    link: 'https://www.flickr.com/photos/joyosity/3331024379',
  },
  {
    photo: 'passion',
    title: 'Passion fruit',
    by: 'THOR',
    link: 'https://www.flickr.com/photos/geishaboy500/4274653500',
  },
  {
    photo: 'stove',
    title: 'Both Options',
    by: 'Lauren',
    link: 'https://www.flickr.com/photos/laurgasms/6939826084/',
  },
  {
    photo: 'samosa',
    title: 'samosa di  verdure',
    by: 'nociveglia',
    link: 'https://www.flickr.com/photos/40385177@N07/9316387431',
  },
];
