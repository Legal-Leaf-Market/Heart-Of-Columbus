// Shared pieces for the directory pages: header, footer, cards, photos.
import { esc, t, json } from './layout.mjs';
import { breadcrumbLd } from './jsonld.mjs';
import { UI as ES, CATEGORY as ES_CAT } from './i18n/es.mjs';
import { CATEGORIES, AREAS, catBySlug, subBySlug, areaBySlug, directory } from './data/directory.mjs';
import { LANDMARKS } from './data/landmarks.mjs';
import { SPOTLIGHT_SLUGS } from './data/spotlight.mjs';
import { NEWS_LIVE } from './data/paper.mjs';
import { businessMedia } from './data/media.mjs';
import { attrCodes } from './attrs.mjs';
import { helpDock } from './help-dock.mjs';
import { FAMILY, familyHref, FAMILY_TIE } from './data/family.mjs';

// The field-guide sticker family (art-source/stickers/, cut by
// scripts/cut-stickers.py into public/art/sticker-<id>.webp, 320 px square).
// Decorative: alt is empty unless the caller says what it shows. They are
// drawings, never a business's or the city's logo, and never stand in for a
// photo of a real place.
export const CAT_STICKER = {
  restaurants: 'restaurants', 'coffee-sweets': 'coffee-pastry', bars: 'beer-hops', beauty: 'barber',
  shopping: 'shopping', smoke: 'storefront', health: 'health', fitness: 'fitness', pets: 'pets', 'home-services': 'home-services',
  auto: 'auto', pros: 'professional-services', events: 'weddings', kids: 'kids-art',
  'things-to-do': 'things-to-do', makers: 'makers',
};
export const STICKERS = [
  'heart-storefront', 'modernist-skyline', 'coffee-pastry', 'restaurants', 'beer-hops', 'barber',
  'shopping', 'health', 'fitness', 'pets', 'home-services', 'auto',
  'professional-services', 'weddings', 'kids-art', 'things-to-do', 'makers', 'map-heart',
  'taco', 'donut', 'sandwich', 'takeaway', 'breakfast', 'ice-cream',
  'indiana-heart', 'modernist-tower', 'glass-pavilion', 'arch-books', 'covered-bridge', 'storefront',
  'music', 'calendar', 'bicycle', 'park', 'community-heart', 'sun-heart',
];
export const sticker = (id, { size = 96, cls = '', alt = '', lazy = true } = {}) =>
  `<img class="stk${cls ? ' ' + cls : ''}" src="/art/sticker-${id}.webp" width="${size}" height="${size}" alt="${esc(alt)}"${alt ? '' : ' aria-hidden="true"'} decoding="async"${lazy ? ' loading="lazy"' : ''}>`;
export const catSticker = (slug, opts) => sticker(CAT_STICKER[slug] || 'storefront', opts);
import { BUSINESS_ART_SHARDS } from './data/business-art.mjs';
const ILLUSTRATED_BUSINESSES = new Set([
  // Creative services.
  '812signz',
  'advantage-one-graphics',
  'ali-elizabeth-photography',
  'amy-kristen-photography',
  'ant-blair-marketing',
  'apollo-digital-design',
  'arshem-web-solutions',
  'bridge-fm-wygs',
  'jill-linn-photography-llc',

  // Hair salons.
  'a-cut-above',
  'anok-hair-braiding',
  'beauty-room',
  'benedetto-salon',
  'cameo-room-salon',
  'color-me-happy',
  'comb-together',
  'the-alley-mobile-salon',
  'the-artisan-salon',

  // Contractors and home improvement.
  'accurate-home-inspections',
  'ali-vollmer-design',
  'am-home-inspection-services',
  'artisan-roofing-llc',
  'benchmark-construction-llc',
  'bender-lumber',
  'black-line-construction-llc',
  'carpet-mania',
  'cdc-lopez-construction',

  // HVAC and plumbing.
  'advantage-heating-and-air-conditioning-inc',
  'andy-rager-plumbing',
  'axsom-franke-plumbing',
  'b-and-b-plumbing',
  'barker-brothers-plumbing',
  'barr-plumbing-service-inc',
  'call-joe',
  'drain-master',
  'dugan-air-heating-and-cooling',
  'fitzsimmons-plumbing-llc',
  'greenwell-plumbing-heating-and-air',
  'hoppy-heating-and-ac-repair',
  'ireland-hvac-columbus',
  'kc-plumbing',
  'loesch-heating-and-air-conditioning',
  'lohmeyer-plumbing-llc',
  'matlock-plumbing-inc',
  'mdc-plumbing',
  'michael-hayes-plumbing',
  'peters-heating-and-air-conditioning',
  'plumbtech',
  'quality-first-mechanical',
  'reliable-comfort-heating-air-conditioning-and-plumbing',
  'reliable-plumbing-and-heating',
  'star-heating-and-air',
  'summers-plumbing-heating-and-cooling',
  'total-comfort-heating-and-air-llc',

  // Spas and skin care.
  'aesthetic-centre-of-indiana',
  'balance-massage-and-wellness-studio',
  'dragon-maiden-spa',
  'hush-aesthetics-and-wellness',
  'massage-by-morgan',
  'massage-works-studio',
  'sassafras-salon-and-spa',
  'skin-by-nicoleta',

  // Nail salons.
  'amazing-nail-spa-one',
  'buns-and-beards-beauty-lounge',
  'columbus-nails-and-pro-dip',
  'gossip-nails-columbus',
  'hair-and-nails-by-phyllis',
  'jennifer-nails',
  'kellys-nails',
  'king-nails-and-pro-dip-llc',
  'lynns-nails',
  'nail-world-llc',
  'nails-by-liane',
  'nails-station-and-spa-columbus',
  'pink-and-white-nails',
  'pro-nails',
  'sophea-nails',
  'tinas-nails',
  'top-nails',
  'venus-nails',
  'vip-nail-spa',

  // Dental offices.
  '24-7-dental-emergency-dental-care',
  'affordable-columbus-dentistry',
  'bardonner-dentistry',
  'columbus-advanced-family-dentistry',
  'columbus-dental-group',
  'columbus-dental-smile',
  'columbus-endodontics',
  'columbus-family-dental-center',
  'columbus-pediatric-dentistry',

  // Business services.
  'administrative-resources-association',
  'circle-city-signings',
  'focal-point-coaching',
  'inspire-motives-llc',
  'mcbride-cosaint-solutions-llc',
  'partin-sales-and-associates',
  'real-time-consulting',
  'silent3partners-llc',
  'taktika-consulting-llc',

  // Hair salons.
  'c-4-school-of-cosmetology',
  'cozy-cauldron-hair-studio',
  'creative-hair-design',
  'divine-hair-studio',
  'divine-hands',
  'elan-aveda-concept-shop',
  'genesis-salon',
  'hair-by-alkat',
  'the-finishing-touch',

  // Contractors and home improvement.
  'columbus-carpet-llc',
  'creech-excavation-and-contracting',
  'd-and-j-constructions',
  'dcre-llc',
  'donos-handyman-and-home-repair-llc',
  'fine-line-painting-and-remodeling-inc',
  'gehring-underground-inc',
  'iler-and-associates',
  'in-style-kitchen-and-bath',

  // Creative services.
  'columbus-signs',
  'creative-concepts-planning-and-design-inc',
  'digitalaim-media',
  'gaines-creative-expressions',
  'golden-duo-studio',
  'good-creatives',
  'illuminate-photo-and-design-llc',
  'innova-marketing-solutions-llc',
  'kat-dunn-photography',

  // Law offices.
  'agresta-storms-and-oleary-llc',
  'andrews-law-office-llc',
  'ann-coriden-law-llc',
  'bankruptcy-law-office-of-mark-s-zuckerberg',
  'barkes-weaver-and-glick',
  'beck-rocker-llc',
  'benjamin-loheide-attorney-at-law',
  'broadwing-legal',
  'bushhorn-law-office',
  'cline-king-and-king-p-c',
  'coriden-and-coriden-llc',
  'findley-law-llc',
  'gamso-law',
  'glover-deweese-llc',
  'jewell-crump-angermeier-and-prall',
  'jones-patterson-and-tucker-pc',
  'joyce-thayer-sword-law-office',
  'law-office-of-gregory-e-long-llc',
  'law-offices-of-steven-k-deig',
  'mendoza-personal-injury-lawyers',
  'millie-corbin-beverly',
  'peter-king-law',
  'reichel-stohry-dean-llp',
  'sharpnack-bigley',
  'thomasson-thomasson-long-and-guthrie',
  'timothy-j-vrana-llc',
  'voelz-law-llc',
  'voelz-reed-and-mount-llc',
  'walton-legal-services',
  'west-sixth-law-llp',
  'whitted-law',

  // Clinics and care.
  'alivio-medical-center-columbus',
  'clinic-martha-grace-family-health',
  'cove-direct-primary-care-llc',
  'dr-kathleen-inman',
  'family-allergy-and-asthma',
  'lovin-my-health-dpc-llc',
  'northside-pediatrics',
  'rooted-health-and-wellness',
  'southern-indiana-ent',

  // Insurance offices.
  'anderson-insurance',
  'beckemeyer-insurance-inc',
  'creative-benefits',
  'dunn-and-associates-benefit-administrators-inc',
  'finance-specialists-inc',
  'great-plains-sr22-insurance',
  'holbrook-and-west-insurance-llc',
  'indiana-insurance-solutions-inc',
  'infinite-insurance-multiservices',
  'integrated-benefit-partners',
  'integrated-insurance-and-financial-services-llc',
  'integrity-life-and-health',
  'joe-doggett-and-co',
  'johnson-witkemper-insurance',
  'marvin-johnson-and-associates',
  'priority-risk-management',
  'rawlings-insurance',
  'richard-hawes-insurance',
  'rick-colglazier-and-associates',
  'robert-hendershot-agency-inc',
  'shepherd-insurance',
  'siho-insurance-services',
  'voldico',
  'zeller-insurance-llc',

  // Spas and skin care.
  'blondies-salon-and-spa',
  'breathe-halotherapy-wellness-center',
  'columbus-massage-center-and-salon',
  'creative-eyes-eyebrow-threading',
  'energy-balancing-holistic-wellness-center',
  'm-and-y-massage-and-foot-massage',
  'michaels-signature-massage-llc',
  'monarch-massage-and-yoga',
  'next-step-massage',
  'posh-sloth-massage',
  'radiance-by-rhianna-spa',
  'skin-solutions-dermatology-and-aesthetics',
  'skin-trendz-day-spa',
  'sophias-massage',
  'tweak-medical-beauty-bar',
  'wax-that-cat',
  'y-and-s-massage',

  // Dental offices.
  'daniel-s-martin-orthodontics',
  'dee-family-dental',
  'dental-care-at-columbus-crossing',
  'dental-solutions-of-columbus',
  'dr-george-collins-dentistry',
  'endodontic-specialists-of-columbus',
  'family-dental-care-of-indiana',
  'gausmann-family-dental',
  'steinmetz-pediatric-dentistry',

  // Hair salons.
  'elite-wellness-and-beauty',
  'hair-by-chelisy',
  'hair-by-savanna',
  'hair-in-motion',
  'hex-beauty-collective',
  'laurels-hair-studio',
  'maricity-by-storm',
  'michelles-renaissance',
  'miracles-hair-salon',

  // Business services.
  'first-call-staffing',
  'garland-brook-cemetery',
  'jewell-rittman-funeral-service-and-crematory',
  'leveragelingo',
  'malone-workforce-solutions',
  'myers-funeral-services',
  'one-of-a-kind-hr-consulting-llc',
  'rust-unger-monuments',
  'wellbeing-workshops-co',

  // Contractors and home improvement.
  'indiana-precast',
  'integrity-garage-doors',
  'jhj-handyman',
  'jimenez-mr-discount-3-floor-and-more',
  'joslins-cabinet-co',
  'kenny-glass-inc',
  'legacy-excavating-llc',
  'lewis-concrete-contracting-llc',
  'luxe-designs-by-jess-llc',

  // Creative services.
  'krystle-mitchell-photography-llc',
  'lead-supply-co',
  'lees-glam-cam-360-photo-booth',
  'love-me-wildly-photography',
  'luminosity-studio',
  'mlt-technologies-inc',
  'mohs-photography',
  'nerdsy-solutions-llc',
  'photolicious-keepsakes-studios',

  // Clinics and care.
  'american-nursing-care',
  'angels-of-mercy-homecare',
  'caring-heart-home-health',
  'clarity-of-central-indiana',
  'elders-journey-home-care',
  'four-seasons-retirement-center',
  'heritage-woods',
  'keepsake-village-of-columbus',
  'my-mobility-llc',
  'our-personal-care',
  'southern-indiana-aesthetic-and-plastic-surgery',
  'southern-indiana-orthopedics',
  'team-select-home-care',

  // Creative services.
  'boudoir-by-naomi',
  'pip-marketing-signs-print',
  'prestige-printing-inc',
  'process-practice-studio',
  'qmix-107-3',
  'rebel-muse-pinstriping-llc',
  'ryan-furr-creative',
  'sids-studios-llc',
  'signature-signs',
  'signs-by-ron',
  'simply-you-photo-booth-co',
  'swell-design-llc',
  'td-advertising',
  'tony-london-co',
  'triflix-llc',
  'uwba-design-llc',
  'valiant-designs-and-apparel',
  'vasquez-photography-llc',
  'visible-gap-llc',
  'white-oak-creations',
  'wonderwrks-it-services',

  // Hair salons.
  'columbus-hair-removal-clinic',
  'la-mode-permanent-makeup-and-cosmetology-studio',
  'pokies-beauty-salon',
  'polished-brows',
  'raging-hair-by-brandie',
  'reason-and-co-beauty-lounge',
  'ronas-creative-cutz',
  'room-with-a-do',
  'salon-1750',
  'salon-aura-hair-color-studio',
  'salon-independence',
  'shear-perfection',
  'studio-shag-salon-and-boutique',
  'suite-d-hair-salon',
  'sultry-salon-and-spa',
  'tangled-waves-hair-salon',
  'twisted-scizzors',
  'vaneszko-hair-house',
  'vivian-lou-paul-mitchell-focus-salon',

  // Dental offices.
  'columbus-oral-and-maxillofacial-surgery',
  'columbus-periodontics-and-implants',
  'j-clayton-callaway-dds',
  'jerry-l-rinehart-dds',
  'joseph-e-golding-dds',
  'kessler-orthodontics',
  'mark-a-barr-dds',
  'mccabe-orthodontics',
  'olive-branch-dental',
  'pawlus-dental',
  'renaissance-dental-group-of-columbus',
  'richard-t-newton-ii-dds',
  'sandcrest-dental-health',
  'sonrisas-family-dental',
  'tipton-lakes-family-dentistry',
  'tipton-park-dentistry-of-columbus',
  'veronica-j-turner-dds-llc',
  'watts-family-dentistry',
  'white-river-dental',

  // Contractors and home improvement.
  'm-and-m-residential-maintenance',
  'mac-general-contractor',
  'made-rite-fence',
  'mike-richardson-home-repair',
  'miller-roofing',
  'moores-roofing-inc',
  'my-house',
  'newland-and-white-decorators-inc',
  'precision-contractors',
  'r-p-handyman-co-llc',
  'rh-and-sons-contracting-llc',
  'rhino-flooring-solutions',
  'riverside-carpet-warehouse-inc',
  'rs-warren-construction',
  'siteco-excavation-llc',
  'snyders-construction-llc',
  'south-central-company',
  'south-central-roofing',
  'southern-indiana-epoxy-flooring',
  'southern-indiana-home-construction',
  'southern-roofing-inc',
  'sterling-garage-doors-inc',
  'superior-drywall-and-painting',
  'thomas-concrete-services-llc',
  'tipton-home-services-llc',
  'tom-smith-glass-co',
  'tovey-perry-co',
  'walls-excavating-llc',
  'wright-excavating-and-trucking-inc',

  // Barbershops and independent barbers.
  'bad-boys-barbershop',
  'bob-condons-barber-shop',
  'central-avenue-barber-stylist',
  'ciscos-barber-shop',
  'coachs-cutz',
  'columbus-uppercuts',
  'daniel-shanti-barber',
  'ejblends',
  'esquire-hair-design',
  'gills-barber-shop',
  'lhs-and-barbershop',
  'nomad-barber-shop',
  'ofelias-fades',
  'really-the-barbers',
  'saner-barbershop',
  'studio-55',
  'stylez-by-nette',
  'tjs-chopshop',
  'turners-barber-styling',
  'tyler-thompson-barber',

  // Tattoo & Piercing and Tech & IT.
  'advanced-business-computing',
  'advanced-computer-solutions',
  'bankai-tattoo-collective',
  'columbus-computer',
  'ers-wireless',
  'expressions-ink-tattoo',
  'ginger-ink-boutique',
  'imechanic',
  'kamp-technologies-llc',
  'midwest-computer-solutions-inc',
  'noble-network-solutions-llc',
  'nordic-ink-tattoo',
  'ovation-technology-group',
  'ritual-adornment-tattoo-and-piercing',
  'shaggy-inks',
  'skeleton-crew-tattoo',
  'williams-electronics',

  '124-smoke-shop',
  'adaptive-nursing-and-healthcare-services',
  'cloud-13-vape-and-smoke-shop',
  'day-chiropractic-clinic',
  'doobys-smoke-and-vape',
  'empowering-kids-speech-therapy',
  'family-chiropractic-and-wellness',
  'flourish-columbus',
  'frasier-chiropractic-and-sports',
  'h-and-h-vape-and-smoke',
  'henry-chiropractic-center',
  'imprint-pediatric-therapy-llc',
  'karma-46',
  'karma-records',
  'keystone-chiropractic-and-performance',
  'legal-leaf-market-cafe',
  'midwest-sports-and-spine-rehab',
  'secrest-health-and-wellness',
  'shieldsmith-chiropractic',
  'smoke-collection',
  'taulman-chiropractic',
  'the-vibe-smoke-shop',
  'therapy-on-wheels-columbus',
  'white-river-clinic-of-chiropractic',
  '1083-powersports',
  '31-diesel-truck-and-wrecker-service-inc-hercamp-crane',
  '3d-detailing',
  '411-gallery',
  '4th-street-bar-and-grill',
  'ac-electrical-solutions',
  'arts-cleaners',
  'caribbean-clean-laundry',
  'clarke-electrical-services-llc',
  'cmr-electric-inc',
  'cooper-electric-llc',
  'extreme-clean-laundry',
  'forster-electrical-services',
  'hnf-electric',
  'speedy-clean-laundromat',
  'summit-cleaners',
  'wayne-meyer-electric-llc',
  'a-touch-of-class-auto-detailing',
  'aanartana-arts',
  'acme-sports-and-classics',
  'advanced-auto-care-of-columbus',
  'aei-fitness-center',
  'ahlmeyer-bakery',
  'ajs-daycare-llc',
  'all-pro-driving-academy-llc',
  'amari-arrangements-and-gifts-llc',
  'amazing-joes-grill',
  'amys-closet',
  'analytical-engineering-inc',
  'angottis-italian-restaurant',
  'antojitos-yeyes',
  'ap-tuning',
  'apna-kitchen',
  'at-home-with-heartland',
  'athens-animal-clinic',
  'aubrie-yeh-music-studio',
  'audio-magic-entertainment',
  'audio-source-inc',
  'auto-glass-depot',
  'auto-mobile-diagnostics',
  'auto-shine-detailing',
  'automotive-color-and-supply',
  'b-rite-autoglass-and-calibration',
  'bakers-fine-gifts-and-accessories',
  'bankin-baby-bbq',
  'bark-avenue',
  'bartholomew-county-beverage',
  'bei-bambini',
  'bespoke-events-experiences',
  'best-friends-animal-healthcare',
  'best-one-tire-and-service',
  'beths-dancenter',
  'bettner-wire-coating-dies-inc',
  'bips-bites',
  'black-jewell-popcorn',
  'black-sheep-craft-pizza-and-cocktails',
  'blackerbys-hangar-5-restaurant',
  'bonafide-bites',
  'bored-games-llc',
  'boss-tires-llc',
  'bougielicious',
  'boutique-elise',
  'boyer-machine-and-tool-co-inc',
  'bright-start-child-care',
  'brittnys-bobbins',
  'browns-antiques-and-furniture',
  'browns-brazilian-jiu-jitsu',
  'bruncheria-espinoza',
  'bushs-market',
  'busy-bees-academy',
  'c-and-m-diesel-solutions',
  'camila-auto-services',
  'camilas-mexican-restaurant',
  'capco-llc',
  'carlos-pizza',
  'ce-systems',
  'center-studio',
  'ceraland-park',
  'champion-body-shop-and-auto-repair',
  'chicagos-pizza',
  'china-buffet',
  'chumleys-doghouse',
  'cinlee-services-llc',
  'circle-math-club',
  'classic-auto-body',
  'coconut-cuties-child-care-llc',
  'collision-center-of-columbus',
  'columbus-animal-hospital',
  'columbus-auto-salvage-llc',
  'columbus-bar',
  'columbus-bowling-center',
  'columbus-cycling-and-fitness',
  'columbus-engines-and-transmission',
  'columbus-fit',
  'columbus-food-mart',
  'columbus-gold-and-diamond',
  'columbus-greeks-pizzeria',
  'columbus-gymnastics-center',
  'columbus-healthy-zone',
  'columbus-home-supply',
  'columbus-import-auto-parts',
  'columbus-industrial-electric',
  'columbus-limousine',
  'columbus-nutrition',
  'columbus-oriental-market',
  'columbus-outdoor-power',
  'columbus-pawn',
  'columbus-pet-salon',
  'columbus-towing-and-recovery',
  'columbus-veterinary-services',
  'columbus-visitors-center-gift-shop',
  'columbus-warehouse-and-cartage',
  'conrads-garage',
  'cookie-paradise-llc',
  'copper-creek-coatings-and-farm-toys',
  'cork-liquors',
  'country-paws-grooming',
  'cozy-lounge',
  'craft-and-bounce-with-us',
  'cranks-dent-solutions',
  'creative-tool-and-machining-inc',
  'crossfit-ripcord',
  'crossroads-wedding-co',
  'crowder-and-darnall-inc',
  'crump-center-for-the-performing-arts',
  'cunningham-pattern-and-engineering-inc',
  'd-j-smooth-g',
  'daileys-cnc-machining-llc',
  'dance-by-design',
  'dance-street',
  'dancers-studio-inc',
  'davids-812-detailing',
  'davids-inc',
  'days-of-old-antique-shoppe',
  'detailed-by-dismore',
  'diamond-auto-center',
  'dirty-dogs',
  'district-six-event-space',
  'divine-family-bbq',
  'docs-detailing',
  'dog-world-daycare-and-behavior-center',
  'don-r-scheidt-and-co-inc',
  'donut-central',
  'donuts-n-coffee',
  'dorothys-playhouse',
  'downs-automotive-work',
  'driftwood-builders-inc',
  'dubbs-backyard-bbq',
  'dunlap-and-co-inc',
  'e-sushi-japanese-restaurant',
  'el-guacalito-restaurante-nicaraguense',
  'el-mexicano',
  'el-nopal-mexican-cuisine',
  'el-nopal-mexican-cuisine-north',
  'el-popocatepetl-mexican-restaurant-and-grill',
  'empire-tea-services',
  'eurowerks-automotive-repair',
  'factory-12-event-loft',
  'faithprep-academy-of-indiana',
  'fantastic-finds-resale',
  'farmhouse-favorites',
  'firefly-shirt-co',
  'first-class-catering',
  'fishers-flower-basket',
  'fix-all-automotive-services',
  'flex-auto-sales',
  'flora-and-fauna-flowers',
  'florist-mk-llc',
  'flowers-from-the-woods',
  'footworks',
  'for-the-love-of-brunch',
  'force-construction-co-inc',
  'fresh-take-kitchen',
  'garb2art-cosmetics',
  'garden-city-iron-and-metal',
  'gather-columbus',
  'gaylor-inc',
  'genes-automotive-services',
  'girlee-boutique',
  'gmg-motors',
  'good-used-furniture',
  'gracie-mae-events-llc',
  'grammer-logistics',
  'gramz-bakery-and-cafe',
  'granny-beas',
  'great-wall-chinese-restaurant',
  'green-light-auto',
  'greenes-truck-auto-service',
  'griegers-tint-and-restoration',
  'grillerz-bar-and-grill-2',
  'grizzleepretty-thrift-store',
  'growbys-rto-home-furnishings',
  'grunt-n-gobble',
  'guardian-k9-llc',
  'guardian-kung-fu',
  'guatemex-restaurant',
  'h-and-m-gunsmith',
  'harrison-lake-country-club',
  'henry-social-club',
  'blue-and-co-llc',
  'dornfeld-cpa-llc',
  'ernie-stone-tax-accounting',
  'etc-service-inc',
  'hamilton-accounting-services-llc',
  'jackson-tax-service',
  'jones-and-anderson-cpa-group',
  'mayer-and-co-cpa',
  'r-steven-perry-cpa-pc',
  'rbsk-partners-pc',
  'stephen-c-haworth-cpa',
  'steven-m-mahoney-cpa-pc',
  'tax-consultants-inc',
  'united-accounting-group',
  'yeagers-accounting-and-tax-service',
  'heritage-automotive',
  'hidden-treasures-finders-keepers',
  'hiker-trailers',
  'hk-auto-repair-center-inc',
  'hog-molly-brewing-company',
  'homeboyz-fried-chicken-and-fish',
  'honcura',
  'hoosier-auto-detailing',
  'hoosier-sporting-goods',
  'hotbox-pizza',
  'icing-on-the-cake-by-kristina',
  'ickle-pickle-magic-inc',
  'imagination-and-dreams',
  'indiana-conservatory-of-music',
  'indiana-road-ready-llc',
  'indiana-sentinels-hockey',
  'indiana-usssa-utrippin-sports-academy',
  'inn-at-irwin-gardens',
  'j-and-s-outfitters',
  'jacks-place-two-inc',
  'jills-diner',
  'john-staples-custom-pipes-and-mufflers',
  'johnson-tire-co',
  'jokr-automotive',
  'kelleys-auto-interiors',
  'kg-precision-detail',
  'kidz-first-daycare-and-preschool',
  'kind-car-wash',
  'kings-window-tint-and-clear-bra',
  'kinney-paper-and-chemical-co',
  'klm-car-and-truck',
  'kos-martial-arts-academy',
  'koveners-korner-ice-cream',
  'la-guanajuato-grocery-and-restaurant',
  'la-patrona-cantina-and-grill',
  'la-prima-sewing-service',
  'lanning-automotive-and-tire',
  'larrys-auto-detailing',
  'las-delicias-food-truck',
  'lear-machining-and-waterjet-inc',
  'learning-tree-preschool',
  'legends-alley',
  'lhp-engineering-solutions',
  'little-lambs-child-care',
  'little-seeds-preschool',
  'lucabe-coffee-co-4th-street',
  'lucabe-coffee-co-eastbrook',
  'lucas-brothers-sandwich-shop',
  'lucianas-mexican-restaurant',
  'luxury-auto-boutique',
  'm-and-w-tactical-solutions',
  'mancinos-pizza-and-grinders',
  'maple-lisa',
  'mariah-retail-store',
  'masala-magic',
  'master-power-transmission',
  // Real Estate & Title.
  'breeden-commercial',
  'bullet-property-management',
  'carpenter-realtors',
  'dean-wagner-llc-realtors',
  'f-c-tucker-real-estate-experts',
  'hoosier-brokers-real-estate',
  'meridian-title-corp',
  'near-north-title-group',
  'perr-investments-vantage-property-solutions',
  'rdc-commercial-real-estate',
  'security-title-services',
  'spoon-real-estate',
  'stith-commercial-brokers-co',
  'title-center-of-indiana',
  'turnkey-home-solutions-inc',
  'the-wischmeier-group',
  // Home Help.
  'appliance-mart-sales-and-services',
  'atons-self-storage',
  'burts-termite-and-pest-control-inc',
  'college-movers-and-junk-hauling',
  'columbus-chem-dry',
  'high-def-appliance-llc',
  'honeymoon-hauling',
  'lovins-select-pool-and-spa',
  'neal-paint-and-wallpaper-store',
  'shalom-professional-cleaning-services',
  'sherris-pro-clean-llc',
  'steves-lock-and-safe',
  'tha-crew-cleaning-solutions-llc',
  'tla-cleaning-llc',
  'tops-soft-wash',
  'veteran-hauling-llc',
  'matty-o-entertainment',
  'meeks-and-company-professional-surveying-inc',
  'meli-market',
  'melissa-reardon-art',
  'mi-tierra',
  'micdrop-dj',
  'midwest-malibu-boutique',
  'milestone-design-group-inc',
  'minash-boutique',
  'mine-yours-and-theirs',
  'misora',
  'miss-pollys-music-class',
  'miss-rachels-neat-treats',
  'modern-detail-solutions',
  'mojica-auto-repair',
  'monroe-stable-boutique',
  'mother-bears-pizza',
  'mr-auto-repair-garage-llc',
  'mutt-tubbs-n-stylin-dogs',
  'mvm-detailing-studio-llc',
  'my-mobile-mechanic-llc',
  'my-motorsports',
  'my-whole-kitchen',
  'nancys-creative-cakes-n-bakes',
  'nanos-car-detailing-and-cleaning',
  'natural-choices-for-healthful-living-inc',
  'neal-tire-and-auto-service',
  'nichols-body-company-inc',
  'noblitt-fabricating',
  'nutri-bee',
  'ogles-tool-and-party-rentals',
  'olesyas-kitchen',
  'ono-brothers-general-contractors-inc',
  'optimize-u-columbus',
  'ortiz-auto-shop-inc',
  'otter-creek-bar-and-grill',
  'out-of-the-blue-finds',
  'ozols-construction-corp',
  'p-a-l-boxing',
  'panaderia-la-azteca',
  'papas-grill',
  'paqd-meats',
  'party-on-rentals',
  'party-rental-vazquez-llc',
  'payton-place-auto',
  'payton-place-powersports',
  'percifield-inc',
  'petros-auto-repair',
  'phegleys-motorsports-inc',
  'phils-garage-inc',
  'pho-shiki',
  'phoenix-guns',
  'pickers-paradise',
  'piepers-gourmet-catering',
  'pig-and-tasty-bbq-food-truck',
  'play-and-learn-childcare',
  'pollert-design-associates-inc',
  'pomp-and-bloom',
  'positive-performance-llc',
  'precision-tools-service-inc',
  'psi-iota-xi-sorority-thrift-shop',
  'pyramid',
  'quick-way',
  'rabbits-balloons',
  'rainbow-recovery-yoga',
  'raining-acorns-outdoors',
  'ramen-alley',
  'rays-automotive-center',
  'real-world-testing-inc',
  'recon-center-of-columbus',
  'red-barn-events-of-columbus',
  'redefined',
  'reeds-car-care-specialists',
  'refreshable-flavors-llc',
  'riviera-maya',
  'riviera-maya-west',
  'rk-auto-electric',
  'rlc-truck-and-auto-accessories',
  'rnr-tire-express',
  'road-rescue-mobile-mechanic',
  'rodriguez-automotive',
  'rohdes-family-diner',
  'ru-yi-asian-cuisine',
  'ryoshi-karate-columbus',
  'sabor-de-la-vida',
  'sak-enterprises',
  'sanctuary-kidscare',
  'sans-souci',
  'savage-distilling',
  'savings-bodega',
  'scheidler-glass',
  'selah-cars-llc',
  'sew-crazy',
  'sew-vivid-designs',
  'shabby-sheep-and-ewe',
  'shaddai-auto-shop',
  'shoppers-mart',
  'showcase-detailing',
  'simmons-winery-450-north-brewery',
  'sky-sport-fitness',
  'smallz-ice-cream',
  'sno-biz',
  'sojourn-coffee-company',
  'sonyas-dance-zone',
  'sophea-asian-restaurant',
  'sophias-bridal-and-tux',
  'st-paul-lutheran-preschool',
  'stillframes-art-and-design',
  'strand-associates',
  'studiofit-by-nancy',
  'stunnas',
  'stylish-bundles-and-more',
  'sugar-bayers-cookie-co',
  'supermercado-morales-2',
  'sweet-tooth-bakes-by-janet',
  'tacolumbus',
  'tail-twisters-dog-spaw',
  'tailwaggers-grooming-salon',
  'taku-japanese-steakhouse',
  'taqueria-j-and-c',
  'tasty-express',
  'taylor-bros-construction-co-inc',
  'thai-connection',
  'the-annex',
  'the-bicycle-station',
  'the-big-cheese',
  'the-castle-games',
  'the-church',
  'the-forge-english-pub',
  'the-gallery-kitchen-and-bar',
  'the-garage-pub-and-grill',
  'the-kroot-corporation',
  'the-landing-at-ceraland',
  'the-nifty-beet',
  'the-nutrition-lounge',
  'the-parts-house-llc',
  'the-phillips-company-inc',
  'the-st-denis-wine-books-and-wonders',
  'the-zen-wellness-company',
  'thompson-furniture-and-mattress',
  'tipton-lakes-athletic-club',
  'tobar-inc',
  'tom-picketts-music-center',
  'total-fitness-of-columbus',
  'total-taekwondo',
  'travel-wonderland-by-alice',
  'tribal-blend-cat-cafe',
  'turtles-flowers',
  'twins-furniture-and-more',
  'upland-columbus-pump-house',
  'utc-auto-services',
  'victory-gymnastics-academy',
  'viewpoint-books',
  'viewpoint-books-chapter-two',
  'voelz-body-shop-inc',
  'voyles-auto-and-small-engine-repair',
  'webbs-auto-center',
  'west-towing-and-recovery',
  'whipkers-market-and-greenhouses',
  'white-river-running-company',
  'white-star-meat-market-and-deli',
  'whs-mobile-mechanic',
  'wild-bramble-catering',
  'wild-wisdom',
  'wilsons-kennel',
  'winnie-mochi-donut',
  'winnie-tea-bar-at-nexuspark',
  'winnie-tea-bar-at-the-commons',
  'xo-by-sophias',
  'yats',
  'ye-olde-fish-house',
  'yee-kee-restaurant',
  'yes-cinema',
  'yoyo-boba-teahouse',
  'yummy-bowl',
  'zaharakos-ice-cream-parlor',
  'ziggies-bar-and-grill',
  'zwanzigz-pizza-and-brewing',
  'zwanzigz-tap-room',
  'rad-play',
  'bailey-and-wood-mortgage-lender',
  'brown-hill-nursery-and-landscape-design-llc',
  'centra-credit-union',
  'columbus-garden-center',
  'columbus-wealth',
  'donaldson-capital-management',
  'engelstad-wealth-advisors',
  'forman-investment-services-inc',
  'goode-tree-care-llc',
  'hanner-financial-services-inc',
  'hawcreek-landscaping',
  'jcbank-central-avenue',
  'jeffs-lawn-care-service',
  'kirr-marbach-and-company-llc',
  'new-legacy-financial-inc',
  'prime-capital-financial-the-murphy-group',
  'small-engines-unlimited',
  'soils-plus-llc',
  'the-gardeners-landscape',
  'wolf-creek-market-and-botanicals',
  'wolf-creek-nursery-and-landscaping',
  'wwa-planning-and-investments',
  'best-in-sight-eye-care',
  'coers-family-eyecare',
  'columbus-audiology-and-hearing-aid-center',
  'columbus-optical-service-inc',
  'dr-tavel-family-eyecare',
  'elevated-eye-care',
  'help-u-hear',
  'optical-sports-analysis',
  'pankratz-eye-institute',
  'precision-eye-group',
  'anderson-therapy-group',
  'angie-nielsen-llc',
  'ascend-counseling-llc',
  'cecile-beavin-counseling-services',
  'columbus-counseling-partners-llc',
  'inclusive-options-llc',
  'journey-north-care-management',
  'lori-ellegood-therapy-and-consulting',
  'neuroversity',
  'options-case-management-llc',
  'ripple-counseling-llc',
  'therafi',
  'bartholomew-county-4-h-fairgrounds',
  'gypsy-rose-events',
  'a-step-ahead-pediatric-therapy',
  'active-physical-therapy',
  'align-columbus-chiropractic',
  'clear-choice-chiropractic',
  // Not ours: Kawaii Katz's own sticker of its mascots in a shipping box
  // (public/decora/st-box.webp in its repository), shown with permission like
  // its media.mjs entry. An online shop has no storefront to draw.
  'kawaii-katz',
]);
export const businessIllustration = (slug, { size = 82, profile = false } = {}) => {
  if (ILLUSTRATED_BUSINESSES.has(slug)) {
    const edge = profile ? 184 : Math.round(size * 1.25);
    const loading = profile
      ? 'fetchpriority="high" sizes="(max-width: 380px) 104px, (max-width: 600px) 124px, 184px"'
      : `loading="lazy" sizes="${edge}px"`;
    return `<img class="business-illustration" src="/art/business-scenes/${slug}.webp" width="${edge}" height="${edge}" style="object-fit:contain;max-width:100%" alt="" ${loading} decoding="async">`;
  }
  const shard = BUSINESS_ART_SHARDS[slug];
  if (!shard) return '';
  const file = String(shard).padStart(2, '0');
  return `<svg class="business-illustration" viewBox="0 0 280 360" width="${size}" height="${Math.round(size * 1.286)}" role="img" aria-label="Heart of Columbus field guide illustration"><use href="/art/business-stickers-${file}.svg#biz-${esc(slug)}"></use></svg>`;
};


// Architecture photography from Wikimedia Commons, hotlinked with credit.
// Every photo is public domain or Creative Commons; see /credits/. The
// landmark photos live with their landmark in data/landmarks.mjs; PHOTOS is
// the flat view the pages use, plus two scenes that are not landmarks.
const C = 'https://upload.wikimedia.org/wikipedia/commons/thumb/';
export const PHOTOS = {
  ...Object.fromEntries(LANDMARKS.map((l) => [l.slug, { ...l.photo, title: l.name, note: l.note || `${l.architect}, ${l.year}`, landmark: l.slug }])),
  aerial: { src: C + 'c/c5/Columbus%2C_Indiana_-_Aerial.jpg/1280px-Columbus%2C_Indiana_-_Aerial.jpg',
    title: 'Columbus from the air', note: 'Downtown and the river', credit: 'formulanone', license: 'CC BY-SA 2.0',
    page: 'https://commons.wikimedia.org/wiki/File:Columbus,_Indiana_-_Aerial.jpg', pos: '50% 50%' },
  zaharakos: { src: C + '8/85/Zaharakos_-_July_2011_-_Jellaluna_02.jpg/1280px-Zaharakos_-_July_2011_-_Jellaluna_02.jpg',
    title: 'Zaharakos on Washington Street', note: 'The soda fountain', credit: 'Jellaluna', license: 'CC BY 2.0',
    page: 'https://commons.wikimedia.org/wiki/File:Zaharakos_-_July_2011_-_Jellaluna_02.jpg', pos: '50% 50%' },
};

export const photoCredit = (p) => `${esc(p.title)}. Photo: ${esc(p.credit)}, ${esc(p.license)}`;

const icon = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  heart: '<path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.6 3.9 4.5 7.3 4.5c2 0 3.5 1.1 4.7 2.7 1.2-1.6 2.7-2.7 4.7-2.7 3.4 0 5.7 3.1 4.5 6.6-1.7 4.8-9.2 9.4-9.2 9.4z"/>',
  phone: '<path d="M6.6 3.5h2.8l1.5 4.2-2.1 1.5a12.5 12.5 0 0 0 6 6l1.5-2.1 4.2 1.5v2.8a2 2 0 0 1-2.2 2A16.8 16.8 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  share: '<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  store: '<path d="M4 6h16l-1.5 9H5.5zM4 6 3 3H1M8 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm9 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 14.8h18M9 9.5V20"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
};
export const svg = (k, cls = 'ic') =>
  `<svg viewBox="0 0 24 24" class="${cls}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon[k]}</svg>`;

const heartLogo = `<svg viewBox="0 0 32 32" class="logo-mark" aria-hidden="true"><path fill="var(--brand)" fill-rule="evenodd" d="M16 29C13 26 3 19 3 11C3 3 12 1 16 8C20 1 29 3 29 11C29 19 19 26 16 29Z M11 23V15C11 8 21 8 21 15V23L18 26V15C18 12 14 12 14 15V26Z"/></svg>`;

export const tel = (p) => 'tel:+1' + p.replace(/\D/g, '');
export const mapsLink = (b) =>
  'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${b.name}, ${b.address ? b.address + ', ' : ''}Columbus, IN`);

// lang 'es' swaps the chrome to Spanish; alt is the same page in the other
// language, shown as a switcher link.
// The header's category bar puts Events & Weddings up front, right after
// Coffee & Sweets (Jake, 2026-11-24). Only the bar changes; every other list
// keeps the order in CATEGORIES.
const CATBAR = (() => {
  const rest = CATEGORIES.filter((c) => c.slug !== 'events');
  const at = rest.findIndex((c) => c.slug === 'coffee-sweets') + 1;
  return [...rest.slice(0, at), ...CATEGORIES.filter((c) => c.slug === 'events'), ...rest.slice(at)];
})();

export function header(active = '', { lang = 'en', alt = '' } = {}) {
  const es = lang === 'es';
  const L = es ? ES.nav : { visit: 'Visit', events: 'Events', explore: 'Explore', order: 'Order & book', map: 'Map', areas: 'Neighborhoods', saved: 'Saved' };
  const nav = [
    ['explore', '/explore/', L.explore],
    ['visit', es ? '/es/visit/' : '/visit/', L.visit],
    ['events', '/events/', L.events],
    ['order', '/order/', L.order],
    ['map', '/explore/?view=map', L.map],
    ['areas', '/#neighborhoods', L.areas],
  ];
  // The newspaper is built and previewable before launch; the link shows once NEWS_LIVE is on.
  if (NEWS_LIVE && !es) nav.unshift(['news', '/news/', 'News']);
  return `
<header class="hdr">
  <div class="wrap hdr-row">
    <a href="/" class="logo">${heartLogo}<span>Heart of <em>Columbus</em></span></a>
    <form class="hsearch" action="/explore/" role="search" data-typeahead>
      ${svg('search')}
      <input name="q" type="search" autocomplete="off" placeholder="${es ? ES.searchPlaceholder : 'Tacos, barbers, plumbers, 25th St…'}" aria-label="${es ? ES.searchLabel : 'Search Columbus businesses'}">
      <div class="ta-list" data-ta-list hidden></div>
    </form>
    <nav class="hnav" aria-label="${es ? 'Principal' : 'Main'}">
      ${nav.map(([k, h, l]) => `<a href="${h}"${k === active ? ' aria-current="page"' : ''}>${l}</a>`).join('')}
      ${alt ? `<a href="${alt}" class="lang-link" hreflang="${es ? 'en' : 'es'}" lang="${es ? 'en' : 'es'}">${svg('globe', 'ic-sm')}<span>${es ? ES.switchTo : 'Español'}</span><abbr title="${es ? ES.switchTo : 'Español'}">${es ? 'EN' : 'ES'}</abbr></a>` : ''}
      <a href="/saved/" class="saved-link" aria-label="${es ? 'Lugares guardados' : 'Saved places'}"${active === 'saved' ? ' aria-current="page"' : ''}>${svg('heart')}<span>${L.saved}</span><b data-saved-count hidden aria-hidden="true">0</b></a>
      <details class="mmenu" data-mmenu>
        <summary>${svg('menu')}<span>${es ? 'Menú' : 'Menu'}</span></summary>
        <div class="mmenu-panel">
          ${nav.map(([k, h, l]) => `<a href="${h}"${k === active ? ' aria-current="page"' : ''}>${l}</a>`).join('')}
          <a href="/saved/"${active === 'saved' ? ' aria-current="page"' : ''}>${L.saved}</a>
          <a href="/owners/">${es ? 'Para dueños' : 'For owners'}</a>
        </div>
      </details>
    </nav>
  </div>
  <nav class="catbar" aria-label="${es ? 'Categorías' : 'Categories'}"><div class="wrap catbar-row">
    ${CATBAR.map((c) => `<a href="/c/${c.slug}/" class="${active === c.slug ? 'on' : ''}" style="--c:${c.color}">${artIcon(c.slug, c.emoji, 'cb-i')}${esc(es ? ES_CAT[c.slug] : c.label)}</a>`).join('')}
  </div></nav>
</header>`;
}

// Category icon: one line drawing per category (public/art/icon-<slug>.svg),
// with the emoji as the fallback if the file is missing.
export const artIcon = (slug, emoji, cls) =>
  `<span class="${cls}" aria-hidden="true"><img width="24" height="24" decoding="async" src="/art/icon-${slug}.svg" alt="" loading="lazy" onerror="this.remove()"><i>${emoji}</i></span>`;

// "Heart of Columbus: Newspaper" in the footer: every page made of articles
// (news and its sections, history, obituaries, letters, notices, meetings,
// markets, the newsletter). Guides and places stay under "Around town".
const PAPER_LINKS = [
  ['/news/', 'Latest news', 'Noticias (en inglés)'],
  ['/news/local/', 'Local', 'Local (en inglés)'],
  ['/news/business/', 'Business', 'Negocios (en inglés)'],
  ['/news/food/', 'Food', 'Comida (en inglés)'],
  ['/news/faith/', 'Faith', 'Fe (en inglés)'],
  ['/news/sports/', 'Sports', 'Deportes (en inglés)'],
  ['/news/opinion/', 'Opinion', 'Opinión (en inglés)'],
  ['/history/', 'Columbus history', 'Historia de Columbus (en inglés)'],
  ['/obituaries/', 'Obituaries', 'Obituarios (en inglés)'],
  ['/letters/', 'Letters to the editor', 'Cartas al editor (en inglés)'],
  ['/notices/', 'Public notices', 'Avisos públicos (en inglés)'],
  ['/meetings/', 'Public meetings', 'Reuniones públicas (en inglés)'],
  ['/markets/', 'Markets', 'Mercados (en inglés)'],
  ['/newsletter/', 'The newsletter', 'El boletín (en inglés)'],
  ['/tips/', 'Send a tip', 'Envíe un dato (en inglés)'],
];

// Open Ship It With AI's booking form with consulting already selected.
export const CREATOR_URL = 'https://shipitwithai.heartofcolumbus.shop/?session=consulting#book';

export const creatorPromo = () => `
<section class="wrap ow-how hoc-creator" id="creator">
  <p class="kicker">Ship It With AI</p>
  <h2>Custom tools for the work that keeps piling up</h2>
  <p>Start with one job that takes too long. Ship It With AI builds websites, booking tools and back office software around how your team already works. Bring a spreadsheet, a reporting checklist or an example of an inquiry that fell through the cracks.</p>
  ${process.env.CONTEXT === 'deploy-preview' ? `
  <div>
    <p class="kicker">Proposed partnership · Demo discussion</p>
    <h3>Bill Rouse and Jacob Kennedy</h3>
    <p>Under the proposal, Bill would shape the accounting workflows, drawing on his experience in Sage Intacct advisory, family office implementations, journal automation and close reporting. Jacob would turn those workflows into working prototypes, drawing on his experience in accounting, process improvement and building software for small businesses.</p>
    <p>One starting point for a pilot is the month-end close. Bring in source records, review what needs attention and trace a report total back to the ledger entries that make it up.</p>
  </div>` : ''}
  <p><a class="btn" href="${CREATOR_URL}">Talk through a project ${svg('arrow', 'ic-sm')}</a></p>
  <p class="muted">Jacob Kennedy runs Heart of Columbus and Ship It With AI. Your free listing and Founders Club membership are independent of any consulting project.</p>
</section>`;

// The publisher's own businesses (src/data/family.mjs), on every page with the
// tie said in the same row. A link to a 21+ site says so.
export function familyRow({ es = false } = {}) {
  const item = (f) => `<li><a href="${esc(familyHref(f))}" rel="noopener">${esc(f.name)}</a>${f.adult ? ' <span class="ftr-age">21+</span>' : ''}<span>${esc(f.what)}</span></li>`;
  return `<div class="wrap ftr-family">
    <h3>${es ? 'También del editor (en inglés)' : 'Also from the publisher'}</h3>
    <ul>${FAMILY.map(item).join('')}</ul>
    <p class="ftr-small">${es ? 'Jake Kennedy, que dirige Heart of Columbus, los dirige, y Kawaii Katz es de su hija Ada. Sus fichas siguen las mismas reglas que las demás.' : `${esc(FAMILY_TIE)} Their listings here follow the same rules as everyone else's.`}</p>
  </div>`;
}

export function footer({ lang = 'en' } = {}) {
  const es = lang === 'es';
  const cat = (c) => esc(es ? ES_CAT[c.slug] : c.label);
  const k = es ? ES.links : { visit: 'Plan your visit', events: 'Local events', free: 'Free in Columbus', film: 'The Columbus film trail', architecture: 'Architecture', arts: 'Public art', cummins: 'Cummins and Columbus', holidays: 'Shop small for the holidays', djs: 'Columbus DJs', plan: 'Plan an event', credits: 'Photo credits', ag: 'Farm country and 4-H', markets: 'Markets', obituaries: 'Obituaries', sports: 'Sports', history: 'Columbus history', skate: 'The skate park', claim: 'Claim your listing', pickup: 'Take pickup orders', direct: 'Order, book and shop direct', founders: 'Founders Club' };
  return `
<footer class="ftr">
  <div class="wrap ftr-grid">
    <div>
      <img class="ftr-stk" src="/art/sticker-community-heart.webp" width="72" height="72" alt="" aria-hidden="true" loading="lazy" decoding="async">
      <a href="/" class="logo logo-light">${heartLogo}<span>Heart of <em>Columbus</em></span></a>
      <p class="ftr-tag">${es ? ES.footerTag : 'Independent businesses of Columbus, Indiana. Owner-run and local. Spot a chain? Tell us and it comes off.'}</p>
      <p class="ftr-small">${es ? ES.footerSmall : 'Details come from public listings and may change; call ahead. Not affiliated with the businesses listed, apart from the publisher\'s own, named below.'}</p>
    </div>
    <div><h3>${es ? ES.browse : 'Browse'}</h3>${CATEGORIES.slice(0, 8).map((c) => `<a href="/c/${c.slug}/">${cat(c)}</a>`).join('')}</div>
    <div><h3>${es ? ES.more : 'More'}</h3>${CATEGORIES.slice(8).map((c) => `<a href="/c/${c.slug}/">${cat(c)}</a>`).join('')}<a href="/djs/">${k.djs}</a><a href="/plan/">${k.plan}</a><a href="/reviews/">${es ? 'Reseñas (en inglés)' : 'Reviews'}</a></div>
    <div><h3>${es ? ES.aroundTown : 'Around town'}</h3>${AREAS.slice(0, 7).map((a) => `<a href="/n/${a.slug}/">${esc(a.label)}</a>`).join('')}<a href="${es ? '/es/visit/' : '/visit/'}">${k.visit}</a><a href="/events/">${k.events}</a><a href="${es ? '/es/free/' : '/free/'}">${k.free}</a><a href="${es ? '/es/film/' : '/film/'}">${k.film}</a><a href="/trails/">${es ? 'Rutas con sellos (en inglés)' : 'Stamp trails'}</a><a href="${es ? '/es/skate/' : '/skate/'}">${k.skate}</a><a href="/architecture/">${k.architecture}</a><a href="/arts/">${k.arts}</a><a href="/cummins/">${k.cummins}</a><a href="${es ? '/es/holidays/' : '/holidays/'}">${k.holidays}</a><a href="/agriculture/">${k.ag}</a><a href="/sports/">${k.sports}</a><a href="/help/">${es ? 'Ayuda en Columbus (en inglés)' : 'Get help in Columbus'}</a><a href="/credits/">${k.credits}</a><a href="/stickers/">${es ? 'Las calcomanías' : 'The sticker set'}</a></div>
    <div class="ftr-paper"><h3>Heart of Columbus: Newspaper</h3>${PAPER_LINKS.map(([href, en, sp]) => `<a href="${href}">${es ? sp : en}</a>`).join('')}</div>
    <div><h3>${es ? ES.owners : 'Owners'}</h3><a href="/owners/">${k.claim}</a><a href="/owners/#claim">${k.pickup}</a><a href="/founders-club/">${k.founders}</a><a href="/order/">${k.direct}</a><a href="/owners/#creator">${es ? 'Ship It With AI (en inglés)' : 'Ship It With AI'}</a></div>
  </div>
  ${familyRow({ es })}
</footer>${helpDock({ lang })}`;
}


// A photo that fails to load turns its card text-only once; no placeholder.
export const MEDIA_FAIL = "var c=this.closest('[data-media]');if(c){c.setAttribute('data-media','none')}this.parentNode.removeChild(this)";

// A business card. Text first: the category and neighborhood, the name, what
// it is, the address, the open-now status and the tags. A real photo of that
// business appears only when businessMedia() approves one; otherwise the
// card has no image region at all (docs/redesign/CLAUDE_DEEP_REDESIGN.md).
export function card(b, { compact = false, note = '', boosted = false } = {}) {
  const cat = catBySlug[b.cat];
  const sub = subBySlug[b.sub];
  const area = areaBySlug[b.area];
  const tags = [];
  if (boosted || b.boosted) tags.push('<span class="tag tag-boost">Boosted · paid</span>');
  if (b.member) tags.push('<span class="tag tag-member" title="Pays Heart of Columbus for a website and a featured spot">★ Founding Member</span>');
  if (SPOTLIGHT_SLUGS.has(b.slug)) tags.push('<span class="tag tag-spot">★ Spotlight</span>');
  if (b.order.length) tags.push('<span class="tag tag-go">Order online</span>');
  if (b.book.length) tags.push('<span class="tag tag-go">Book online</span>');
  if (b.feed || b.store) tags.push('<span class="tag tag-go">Shop online</span>');
  if (b.demo) tags.push('<span class="tag tag-hot">Storefront demo</span>');
  if (b.heritage) tags.push('<span class="tag">Columbus original</span>');
  if (b.dora) tags.push('<span class="tag tag-dora">Social District: drinks to go</span>');
  if (b.added?.soon) tags.push('<span class="tag tag-hot">Coming soon</span>');
  if (b.tempClosed) tags.push('<span class="tag tag-warn">Temporarily closed</span>');
  return `
<article class="bz${compact ? ' bz-compact' : ''}" data-slug="${b.slug}" data-media="art" style="--t:${cat.tint}">
  <a class="bz-artwork" href="/b/${b.slug}/" tabindex="-1" aria-hidden="true" style="display:flex;align-items:center;justify-content:center;overflow:hidden;height:${compact ? 148 : 188}px;background:var(--t);border-radius:14px 14px 0 0">${businessIllustration(b.slug, { size: compact ? 112 : 146 })}</a>
  <div class="bz-body">
    <div class="bz-top">
      <p class="bz-meta">${esc(cat.label)}${area ? `<span class="bz-area">${svg('pin', 'ic-xs')}${esc(area.label)}</span>` : ''}</p>
      <button type="button" class="bz-save" data-save="${b.slug}" aria-pressed="false" aria-label="Save ${esc(b.name)}">${svg('heart')}</button>
    </div>
    <h3 class="bz-name"><a href="/b/${b.slug}/">${t(b.name)}</a></h3>
    <p class="bz-type">${t(b.featured ? sub.label : b.type)}</p>
    ${b.address ? `<p class="bz-addr">${t(b.address)}</p>` : ''}
    <p class="bz-status" data-open-slot>${b.hours ? '' : '<span class="bz-nohours">Hours not listed. Call ahead.</span>'}</p>
    ${note ? `<p class="bz-note">${esc(note)}</p>` : ''}
    ${tags.length ? `<div class="bz-tags">${tags.join('')}</div>` : ''}
  </div>
</article>`;
}

export const rail = (title, href, items, { kicker = '', id = '', openOnly = false, note = null, seeAll = 'See all' } = {}) =>
  items.length
    ? `
<section class="rail"${id ? ` id="${id}"` : ''}${openOnly ? ' data-open-rail hidden' : ''}>
  <div class="wrap rail-head">
    <div>${kicker ? `<p class="kicker">${esc(kicker)}</p>` : ''}<h2>${esc(title)}</h2></div>
    ${href ? `<a class="see-all" href="${href}">${esc(seeAll)} ${svg('arrow', 'ic-sm')}</a>` : ''}
  </div>
  <div class="rail-track-wrap"><div class="rail-track" data-rail>${items.map((b) => card(b, { compact: true, note: note ? note(b) : '' })).join('')}</div>
    <button type="button" class="rail-btn prev" data-rail-prev aria-label="Scroll back">‹</button>
    <button type="button" class="rail-btn next" data-rail-next aria-label="Scroll forward">›</button>
  </div>
</section>`
    : '';

// Tiny index the header search and explore page load from /data/directory.json.
// A type that is really a category label ("Coffee, Bakeries & Sweets") says
// nothing about the place itself, so search ranks it below a specific one
// ("Coffee shop"). `g` marks it. It only ever lowers a score; it hides nothing.
const genericType = (b) => b.featured || /, [^,]+ & /.test(b.type);
export const searchIndex = () =>
  directory.map((b) => ({
    ...(genericType(b) ? { g: 1 } : {}),
    ...(businessMedia(b.slug).state === 'photo' ? { i: businessMedia(b.slug).src } : {}),
    s: b.slug, n: b.name, c: b.cat, u: b.sub, y: b.featured ? subBySlug[b.sub].label : b.type, a: b.address,
    r: b.area, p: b.phone, l: b.ll, d: b.demo ? 1 : 0, h: b.heritage ? 1 : 0, e: subBySlug[b.sub].emoji,
    o: b.order.length ? 1 : 0, k: b.book.length ? 1 : 0, f: b.feed || b.store ? 1 : 0,
    ...(b.hours ? { t: b.hours } : {}),
    ...(b.tempClosed ? { closed: 1 } : {}),
    ...(b.dora ? { z: 1 } : {}),
    ...(b.also && b.also.length ? { xc: b.also.map((a) => [a.cat, a.sub]) } : {}),
    ...(b.pin === 'approx' ? { q: 1 } : {}),
    ...(b.member ? { m: 1 } : {}),
    ...(attrCodes(b) ? { x: attrCodes(b) } : {}),
  }));

export const breadcrumbs = (items) =>
  `<nav class="crumbs wrap" aria-label="Breadcrumb">${items
    .map(([href, label], i) => (i < items.length - 1 ? `<a href="${href}">${esc(label)}</a><span>/</span>` : `<span aria-current="page">${esc(label)}</span>`))
    .join('')}</nav><script type="application/ld+json">${json(breadcrumbLd(items))}</script>`;

export { websiteAction } from './website.mjs';
