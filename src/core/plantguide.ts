// On-demand horticultural growing guide for every built-in crop in Jardin's catalog.
// Written to stay concise and scannable while standing by the bed, without repeating
// schedule dates or numerical facts already derived from PlantType.
import { PLANT_BY_ID, ROTATION_YEARS, type PlantType } from './plants.ts';
import { sowDepthText } from './seedstart.ts';

export interface PlantAilment {
  /** Common name of the disease, physiological disorder, or pest. */
  name: string;
  /** Short unmistakable visual cue in the garden. */
  signs: string;
  /** Practical, actionable home-garden treatment and prevention. */
  treatment: string;
}

export interface PlantGuide {
  /** Botanical name (Latin binomial). */
  botanical: string;
  /** Plain-English plant family group for rotation awareness. */
  familyCommon: string;
  /** Practical planting, start, and support/habit guidance. */
  planting: string;
  /** Feeding cadence, watering/mulching, and pruning/thinning tips. */
  care: string;
  /** 2–3 common diseases, disorders, and pests with visual signs and home-garden treatments. */
  ailments: PlantAilment[];
  /** Visual ripeness cue, harvest habit, and brief storage or kitchen note. */
  harvest: string;
}

export const PLANT_GUIDES: Record<string, PlantGuide> = {
  tomato: {
    botanical: 'Solanum lycopersicum',
    familyCommon: 'Nightshade',
    planting: 'Set transplants deep (burying two-thirds of the stem) so extra roots form. Stake or trellis to 5 ft+ on the north side of the bed.',
    care: 'Side-dress with compost or balanced organic fertilizer when first fruit sets, then every 3–4 weeks. Mulch deeply and water at the base; pinch suckers on indeterminate vines for airflow.',
    ailments: [
      {
        name: 'Early blight',
        signs: 'Dark bull’s-eye spots on lower leaves that yellow and drop',
        treatment: 'Prune affected lower leaves, mulch soil to stop splash, water at the base, and apply copper or sulfur spray if spreading.',
      },
      {
        name: 'Blossom-end rot',
        signs: 'Sunken, leathery dark patch on the bottom of developing fruit',
        treatment: 'Keep soil moisture steady with deep mulch so roots absorb calcium; pick affected fruit and avoid excess nitrogen.',
      },
      {
        name: 'Tomato hornworm',
        signs: 'Stripped upper stems, chewed fruit, and dark droppings on leaves',
        treatment: 'Hand-pick large green caterpillars at dusk (leave any with white cocoons — beneficial wasp larvae); use Bt if heavy.',
      },
    ],
    harvest: 'Pick when fully colored with a slight give at the shoulder; continuous harvest until frost. Store stem-side down on the counter — refrigeration dulls flavor.',
  },
  'cherry-tomato': {
    botanical: 'Solanum lycopersicum var. cerasiforme',
    familyCommon: 'Nightshade',
    planting: 'Bury transplants deeply in warm soil on the north edge of the bed. Give vines a sturdy 6 ft trellis or tall cage before they sprawl.',
    care: 'Feed with compost or organic tomato fertilizer once fruiting starts, then monthly. Even watering prevents splitting; prune congested inner stems to keep air moving.',
    ailments: [
      {
        name: 'Fruit cracking',
        signs: 'Concentric or vertical splits in ripe skins right after heavy rain',
        treatment: 'Water consistently under thick mulch and harvest blushing fruit right before downpours.',
      },
      {
        name: 'Early blight / Septoria leaf spot',
        signs: 'Small dark or ringed spots creeping up from the lowest foliage',
        treatment: 'Strip lowest leaves for airflow, water soil only, and apply copper or potassium bicarbonate early if humid weather persists.',
      },
      {
        name: 'Aphids & hornworms',
        signs: 'Sticky curled shoot tips or suddenly bare upper branches',
        treatment: 'Blast aphids off with water or insecticidal soap, and hand-pick hornworms at dusk.',
      },
    ],
    harvest: 'Pick as soon as fruit turns glossy and slips easily from the stem, before heavy rain splits skins. Bears heavily for months; keep at room temperature.',
  },
  pepper: {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Wait for warm soil and nights reliably above 55°F before transplanting. A short stake or tomato ring keeps heavy-bearing branches from snapping.',
    care: 'Side-dress with compost or low-nitrogen organic fertilizer once flowers appear; excess nitrogen grows leaves at the expense of fruit. Keep evenly moist under mulch.',
    ailments: [
      {
        name: 'Blossom-end rot',
        signs: 'Tan, sunken, papery patch on the side or tip of pods',
        treatment: 'Mulch well and water on a steady schedule; avoid letting containers or raised beds swing bone-dry then soaked.',
      },
      {
        name: 'Sunscald',
        signs: 'Bleached, papery white patches on sun-exposed fruit shoulders',
        treatment: 'Keep a healthy leafy canopy (avoid heavy pruning) and drape light shade cloth during extreme heatwaves.',
      },
      {
        name: 'Aphids & flea beetles',
        signs: 'Curled sticky new leaves or tiny pinholes on young starts',
        treatment: 'Rinse aphids with water or insecticidal soap; cover newly transplanted starts with fine insect mesh for 2–3 weeks.',
      },
    ],
    harvest: 'Cut with pruners rather than pulling so stems stay whole. Usable full-sized and green, or wait for full red/yellow/orange sweetness; refrigerate up to 2 weeks.',
  },
  eggplant: {
    botanical: 'Solanum melongena',
    familyCommon: 'Nightshade',
    planting: 'Transplant into thoroughly warm soil (65°F+) once nights hold near 60°F. Stake each plant early — fruit weight easily tips stems in wind.',
    care: 'Mulch with straw or compost and feed every 3–4 weeks once fruiting begins. Consistent moisture prevents bitter fruit; pinch the growing tip late in summer to ripen remaining fruit.',
    ailments: [
      {
        name: 'Flea beetles',
        signs: 'Shot-hole stippling across leaves that stunts young transplants',
        treatment: 'Cover newly planted starts with fine insect mesh until sturdy; dust with kaolin clay or spray spinosad if severe.',
      },
      {
        name: 'Colorado potato beetle',
        signs: 'Striped beetles, orange egg clusters, and plump red larvae stripping leaves',
        treatment: 'Hand-pick adults and crush egg masses on leaf undersides every few days; apply organic Bt tenebrionis or spinosad.',
      },
      {
        name: 'Verticillium wilt',
        signs: 'Lower leaves yellowing in V-shaped patches and wilting in midday heat',
        treatment: 'No cure once infected — pull badly wilted plants, never compost them, and rotate nightshades for 3+ years.',
      },
    ],
    harvest: 'Snip stems when skins are glossy and spring back slightly to a thumb press — dull skin means overripe and seedy. Continuous harvest; best eaten within a few days.',
  },
  potato: {
    botanical: 'Solanum tuberosum',
    familyCommon: 'Nightshade',
    planting: 'Plant certified seed pieces cut-side down 4" deep in loose soil 2–3 weeks before last frost. Leave room above to hill soil or straw as shoots rise.',
    care: 'Hill 4–6" of soil or straw around stems twice as they grow so developing tubers stay dark and never turn green. Water steadily during flowering; ease off as tops yellow.',
    ailments: [
      {
        name: 'Colorado potato beetle',
        signs: 'Yellow-striped beetles and soft reddish larvae defoliating stems',
        treatment: 'Hand-pick daily into soapy water, mulch deeply with straw to slow overwintering adults, or spray spinosad.',
      },
      {
        name: 'Potato scab',
        signs: 'Rough, corky brown craters on tuber skins (still edible peeled)',
        treatment: 'Keep soil pH slightly acidic (5.2–6.0), water evenly while tubers form, and never add lime or fresh manure before planting.',
      },
      {
        name: 'Early or late blight',
        signs: 'Dark water-soaked blotches on foliage that blacken stems fast in wet weather',
        treatment: 'Plant certified disease-free seed, water soil only, and cut back and bag blighted tops before digging tubers.',
      },
    ],
    harvest: 'Dig tender new potatoes 2–3 weeks after flowering, or wait until vines die back for storage tubers. Cure 10 days in a dark, cool, airy spot; store cool and dark.',
  },
  lettuce: {
    botanical: 'Lactuca sativa',
    familyCommon: 'Daisy',
    planting: 'Press seed lightly into cool soil — it needs light to sprout and stalls above 80°F. Space evenly so heads can form without crowding.',
    care: 'Keep shallow roots evenly damp with frequent light watering; afternoon shade extends the spring window. A light side-dressing of compost mid-growth is plenty.',
    ailments: [
      {
        name: 'Tipburn & bolting',
        signs: 'Brown papery leaf edges or a tall central stalk with bitter milky sap',
        treatment: 'Water steadily so calcium reaches fast-growing inner leaves, shade in hot spells, and harvest promptly before heat spikes.',
      },
      {
        name: 'Slugs & snails',
        signs: 'Ragged irregular holes and shiny slime trails on outer leaves',
        treatment: 'Water in the morning so soil dries by night, clear damp debris, and use iron phosphate bait or shallow beer traps.',
      },
      {
        name: 'Downy mildew',
        signs: 'Pale yellow angular blotches on upper leaves with faint white fuzz underneath',
        treatment: 'Space cleanly for airflow, avoid evening overhead watering, and remove affected outer leaves right away.',
      },
    ],
    harvest: 'Cut whole heads at the soil line once centers feel firm and before stalks lengthen or sap turns milky. Rinse, spin dry, and store crisp in the fridge for a week.',
  },
  'leaf-lettuce': {
    botanical: 'Lactuca sativa',
    familyCommon: 'Daisy',
    planting: 'Barely cover seed in cool, damp soil and sow a fresh square every 2 weeks for steady salads. Thrives in partial shade as temperatures climb.',
    care: 'Water lightly and often so leaves stay sweet instead of bitter. No heavy feeding needed beyond compost worked in before sowing.',
    ailments: [
      {
        name: 'Slugs',
        signs: 'Notched leaf edges and holes overnight in damp weather',
        treatment: 'Hand-pick at dusk with a flashlight, switch to morning watering, or scatter iron phosphate slug pellets.',
      },
      {
        name: 'Aphids',
        signs: 'Clusters of tiny green or pink insects tucked into leaf folds',
        treatment: 'Wash plants with a crisp stream of water or spray dilute insecticidal soap, then rinse well before eating.',
      },
      {
        name: 'Heat bolting',
        signs: 'Elongated stems and sharp, bitter sap as days warm',
        treatment: 'Give afternoon shade cloth and keep roots cool and damp; pull bolted plants and re-sow in late summer.',
      },
    ],
    harvest: 'Cut-and-come-again: snip outer leaves at 4–6" tall or shear 1" above the crown for 2–3 flushes. Pick in the cool morning for crispest texture.',
  },
  spinach: {
    botanical: 'Spinacia oleracea',
    familyCommon: 'Amaranth',
    planting: 'Direct-sow early in cool soil (45–70°F) — seed germinates poorly in heat. Ideal for early spring and fall beds.',
    care: 'Enrich soil with compost beforehand and keep evenly moist. Bolting is triggered by long, warm days, so harvest promptly once spring warms.',
    ailments: [
      {
        name: 'Leafminers',
        signs: 'Pale translucent winding trails or papery blisters inside leaves',
        treatment: 'Pinch and trash affected leaves immediately, inspect undersides for neat white egg rows, and cover beds with fine mesh.',
      },
      {
        name: 'Downy mildew',
        signs: 'Yellow spots on top surfaces with purplish-gray mold underneath',
        treatment: 'Grow resistant varieties, thin seedlings for airflow, water soil in the morning, and pull heavily spotted plants.',
      },
      {
        name: 'Damping off',
        signs: 'Newly sprouted seedlings pinching thin at the soil line and collapsing',
        treatment: 'Sow into loose, well-drained soil without overwatering and avoid sowing into cold, waterlogged beds.',
      },
    ],
    harvest: 'Cut-and-come-again: pick outer leaves once 3–4" long, or cut whole rosettes before a central flower stalk rises. Refrigerate unwashed in a breathable bag.',
  },
  kale: {
    botanical: 'Brassica oleracea var. sabellica',
    familyCommon: 'Brassica',
    planting: 'Start indoors or direct-sow into cool soil; bury leggy transplants up to the first true leaves. Fall plantings tolerate hard frosts and last into winter.',
    care: 'Feed with compost or organic nitrogen fertilizer every 4–6 weeks for lush leaves. Mulch to keep roots cool and steady moisture.',
    ailments: [
      {
        name: 'Cabbage worms & loopers',
        signs: 'Ragged chewed leaves and dark green frass pellets along midribs',
        treatment: 'Cover beds with fine insect netting from planting, hand-pick green caterpillars, or spray organic Bt every 7–10 days.',
      },
      {
        name: 'Cabbage aphids',
        signs: 'Waxy gray-green colonies packing tightly inside leaf curls',
        treatment: 'Blast undersides with a firm hose jet, spray insecticidal soap thoroughly, and remove heavily encrusted lower leaves.',
      },
      {
        name: 'Harlequin bugs',
        signs: 'Black-and-orange shield bugs and stippled, scorched-looking leaves',
        treatment: 'Hand-pick adults and barrel-shaped black-and-white egg clusters into soapy water; clean up brassica debris after harvest.',
      },
    ],
    harvest: 'Cut-and-come-again: snap off lower, hand-sized leaves while leaving the central growing crown intact. Flavor turns noticeably sweeter after light frosts.',
  },
  chard: {
    botanical: 'Beta vulgaris subsp. vulgaris',
    familyCommon: 'Amaranth',
    planting: 'Each seed cluster holds 2–3 seeds — thin to one strong seedling per spot once 2" tall. Tolerates both light frost and summer heat better than spinach.',
    care: 'Keep soil evenly moist and side-dress with compost once mid-season. Mulch keeps stalks tender through warm spells.',
    ailments: [
      {
        name: 'Leafminers',
        signs: 'Tan papery tunnels and blotches spreading inside leaf blades',
        treatment: 'Snap off and bag damaged leaves (don’t compost) and drape lightweight insect mesh over new growth.',
      },
      {
        name: 'Cercospora leaf spot',
        signs: 'Small round tan spots rimmed in purple or red on older leaves',
        treatment: 'Harvest older outer stalks promptly, water at the soil line, and rotate out of the beet family for 2 years.',
      },
      {
        name: 'Slugs',
        signs: 'Chewed young seedlings and ragged lower leaves after rain',
        treatment: 'Clear damp mulch away from crowns, water in the morning, and use iron phosphate bait if needed.',
      },
    ],
    harvest: 'Cut-and-come-again: twist or slice outer stalks near the base once 8–12" tall, leaving inner shoots to regrow all season. Cook stems a few minutes before leaves.',
  },
  broccoli: {
    botanical: 'Brassica oleracea var. italica',
    familyCommon: 'Brassica',
    planting: 'Set sturdy 5–6 week transplants into cool soil; root-bound starts often button early into tiny heads. Give each plant a full square.',
    care: 'Heavy feeder — work in rich compost and side-dress with organic nitrogen 3 weeks after planting. Steady watering prevents hollow stems and premature bolting.',
    ailments: [
      {
        name: 'Cabbage worms & loopers',
        signs: 'Large irregular leaf holes and green caterpillars hiding inside florets',
        treatment: 'Keep covered with fine insect mesh or spray organic Bt weekly; soak harvested heads briefly in salted water before cooking.',
      },
      {
        name: 'Buttoning (tiny heads)',
        signs: 'Coin-sized florets forming prematurely on small plants',
        treatment: 'Transplant young, unstressed starts into rich soil and avoid cold snaps or drying out during establishment.',
      },
      {
        name: 'Black rot',
        signs: 'Yellow V-shaped wedges starting at leaf margins with blackened veins',
        treatment: 'Pull and dispose of infected plants, water at the soil line, and rotate brassicas for 3 years.',
      },
    ],
    harvest: 'Cut the central head while buds are tight and dark green, before any yellow flowers open. Leave the plant in place — side shoots keep producing for weeks.',
  },
  cabbage: {
    botanical: 'Brassica oleracea var. capitata',
    familyCommon: 'Brassica',
    planting: 'Transplant firmly into rich, cool soil; space cleanly so outer wrapper leaves can spread. Fall crops generally face fewer pests and sweeter heads.',
    care: 'Keep moisture steady — a sudden soak after a dry spell splits mature heads. Feed with compost or balanced organic fertilizer 3 weeks after setting out.',
    ailments: [
      {
        name: 'Cabbage worms & loopers',
        signs: 'Chewed wrapper leaves and bore holes into the tight head',
        treatment: 'Cover immediately after transplanting with fine insect mesh, or spray organic Bt before heads close up.',
      },
      {
        name: 'Head splitting',
        signs: 'Mature heads cracking wide open after heavy rain',
        treatment: 'Keep watering steady through heading; if heads are nearly ready before rain, twist the plant a quarter-turn to slow water uptake or harvest early.',
      },
      {
        name: 'Clubroot',
        signs: 'Midday wilting despite damp soil and swollen, knotted roots',
        treatment: 'Raise bed pH toward 6.8–7.2 with lime, discard affected roots in trash, and rotate brassicas for 3+ years.',
      },
    ],
    harvest: 'Cut the single head at the base when it feels dense and solid to a squeeze. Stores for weeks in the crisper drawer.',
  },
  cauliflower: {
    botanical: 'Brassica oleracea var. botrytis',
    familyCommon: 'Brassica',
    planting: 'Transplant young, unstressed starts into cool weather — temperature swings or drying out stunt head formation. Fall crops are easiest in warm climates.',
    care: 'Feed generously with compost and keep soil consistently damp. When the white curd reaches 2–3" across, fold and clip outer leaves over it to blanch and keep it tender.',
    ailments: [
      {
        name: 'Riciness & yellowing curds',
        signs: 'Loose, grainy separated buds or sun-yellowed, bitter heads',
        treatment: 'Keep soil evenly moist, grow in cool fall/spring windows, and tie outer leaves over white curds once 2–3" wide.',
      },
      {
        name: 'Cabbage worms',
        signs: 'Holes in wrapper leaves and caterpillars staining white curds',
        treatment: 'Cover with fine insect mesh from planting or spray organic Bt before tying leaves.',
      },
      {
        name: 'Whiptail / boron deficiency',
        signs: 'Narrow twisted strap-like leaves or hollow browned stems',
        treatment: 'Keep soil pH near 6.5–7.0 and enrich beds with finished compost (a trace kelp meal top-dress supplies micronutrients).',
      },
    ],
    harvest: 'Cut the single head while curds are compact, creamy white, and 6–8" wide — once buds separate into grainy ricey clusters, quality drops fast.',
  },
  carrot: {
    botanical: 'Daucus carota',
    familyCommon: 'Carrot',
    planting: 'Direct-sow only — transplants fork. Loosen bed soil 12" deep, remove stones, and keep the top half-inch continuously damp for 2–3 weeks until sprouts appear.',
    care: 'Thin seedlings to 2–3" apart by snipping tops (pulling disturbs neighbors). Avoid fresh manure or high-nitrogen fertilizer, which makes hairy, forked roots; mulch crowns so shoulders stay orange.',
    ailments: [
      {
        name: 'Carrot rust fly',
        signs: 'Rust-colored tunnels through roots and wilted, reddened feathery tops',
        treatment: 'Cover rows with fine insect mesh from sowing, thin in the evening so scent dissipates, and rotate beds for 2+ years.',
      },
      {
        name: 'Forking & root splitting',
        signs: 'Multi-legged twisted roots or deep vertical cracks',
        treatment: 'Sift stones and clods out deeply, skip fresh manure, and water evenly instead of soaking bone-dry soil.',
      },
      {
        name: 'Alternaria leaf blight',
        signs: 'Dark brown spots browning feathery foliage from outer leaves inward',
        treatment: 'Water in the morning at soil level, thin for airflow, and clear all tops after harvest.',
      },
    ],
    harvest: 'Brush soil from the crown to check width (½–1" across) and loosen soil with a fork before pulling. Twist off greens right away so roots stay crisp for weeks in the fridge.',
  },
  beet: {
    botanical: 'Beta vulgaris',
    familyCommon: 'Amaranth',
    planting: 'Direct-sow multigerm seed clusters and snip off extras once 2" tall so each root has room to swell. Loose, stone-free soil makes round, smooth roots.',
    care: 'Keep soil evenly moist so roots stay tender instead of woody or zoned. Light compost beforehand is enough; too much nitrogen grows huge tops and small bulbs.',
    ailments: [
      {
        name: 'Leafminers',
        signs: 'Pale blotchy tunnels inside greens that dry papery',
        treatment: 'Pinch off mined leaves and cover beds with lightweight insect netting before flies lay eggs.',
      },
      {
        name: 'Cercospora leaf spot',
        signs: 'Small round tan spots with dark red-purple borders on foliage',
        treatment: 'Thin rows for airflow, avoid wet leaves at night, and rotate out of beets/chard/spinach for 2 years.',
      },
      {
        name: 'Woody or zoned roots',
        signs: 'Tough pale rings inside roots or stunted small bulbs',
        treatment: 'Thin early to 3–4" spacing, water steadily through warm spells, and harvest before bulbs exceed 3" wide.',
      },
    ],
    harvest: 'Pull when bulbs reach 1½–3" wide (golf- to tennis-ball size); larger roots turn fibrous. Greens are edible too — leave 1" of stem on the bulb so roots don’t bleed when cooked.',
  },
  radish: {
    botanical: 'Raphanus sativus',
    familyCommon: 'Brassica',
    planting: 'Direct-sow thinly in cool soil every 10 days for quick crisp roots. Great interplanted beside slower crops like carrots to mark rows.',
    care: 'Thin promptly to 1–2" apart and water evenly — heat or drought makes roots pithy and hot. Needs no extra fertilizer beyond ordinary bed soil.',
    ailments: [
      {
        name: 'Flea beetles',
        signs: 'Tiny round pinholes peppering cotyledons and young leaves',
        treatment: 'Cover newly sown rows with fine insect mesh immediately; keep fast-growing seedlings well watered.',
      },
      {
        name: 'Cabbage root maggot',
        signs: 'Brown winding tunnels through radish flesh and wilted tops',
        treatment: 'Use fine mesh from sowing day so flies cannot lay eggs at stems, and rotate away from brassicas.',
      },
      {
        name: 'Pithy, cracked, or fiery roots',
        signs: 'Hollow spongy centers, split skins, or overly hot flavor',
        treatment: 'Sow in cool weather, water consistently without drying out, and pull as soon as roots reach ¾–1" wide.',
      },
    ],
    harvest: 'Pull as soon as shoulders poke out around ¾–1" across (often 25 days) — waiting even a week too long turns them spongy. Trim tops to store crisp for a week.',
  },
  turnip: {
    botanical: 'Brassica rapa subsp. rapa',
    familyCommon: 'Brassica',
    planting: 'Direct-sow into cool spring or fall soil and thin to 3–4" apart so roots bulb evenly. Fall roots sweeten noticeably after light frosts.',
    care: 'Keep soil consistently moist for mild, crisp texture. Light compost before sowing is plenty.',
    ailments: [
      {
        name: 'Flea beetles',
        signs: 'Fine shothole chewing across young leaves',
        treatment: 'Drape fine insect mesh over rows right after sowing until plants size up.',
      },
      {
        name: 'Root maggots',
        signs: 'Surface scarring and brown tunnels inside swollen roots',
        treatment: 'Exclude egg-laying flies with row cover from day one and rotate brassicas for 3 years.',
      },
      {
        name: 'Downy mildew & aphids',
        signs: 'Yellow leaf patches with pale undersides or curled sticky greens',
        treatment: 'Thin for airflow, water at soil level in the morning, and wash aphids off with water or insecticidal soap.',
      },
    ],
    harvest: 'Pull roots at 2–3" across for tender, mild flavor (bigger ones turn woody). You can also snip a few outer greens for cooking while the roots swell.',
  },
  onion: {
    botanical: 'Allium cepa',
    familyCommon: 'Allium',
    planting: 'Choose day-length varieties matched to your latitude (short-, intermediate-, or long-day). Plant sets or seedlings shallowly — just 1" deep so bulbs swell easily.',
    care: 'Shallow roots hate weeds and drought: keep beds weed-free, water steadily, and feed with organic nitrogen every 3 weeks until bulbs begin to swell, then stop feeding.',
    ailments: [
      {
        name: 'Onion thrips',
        signs: 'Silvery-white streaks and curled tips on leaves during dry heat',
        treatment: 'Spray thoroughly down into the leaf neck with insecticidal soap or spinosad and keep soil evenly moist.',
      },
      {
        name: 'Downy mildew / purple blotch',
        signs: 'Pale fuzzy patches or sunken purplish oval spots collapsing leaves',
        treatment: 'Space cleanly for airflow, water soil only in the morning, and rotate alliums for 3 years.',
      },
      {
        name: 'Neck & bulb rot',
        signs: 'Soft, watery decay starting at the neck during curing or storage',
        treatment: 'Stop watering once tops flop, avoid bruising bulbs, and cure thoroughly in dry moving air until necks are papery.',
      },
    ],
    harvest: 'Stop watering once half the tops flop over naturally; pull a few days later and cure 2–3 weeks in a dry, shaded, breezy spot until necks are papery dry before storing.',
  },
  scallion: {
    botanical: 'Allium fistulosum',
    familyCommon: 'Allium',
    planting: 'Direct-sow thinly in clumps or rows every 3 weeks from early spring through late summer. No bulbing day-length sensitivity to worry about.',
    care: 'Keep weeds out and soil evenly moist; hill a little compost around bases if you want longer white shanks.',
    ailments: [
      {
        name: 'Onion thrips',
        signs: 'Silvery stippled streaks on hollow green stalks in hot dry weather',
        treatment: 'Rinse sharply with water or treat with insecticidal soap; harvest stalks promptly and re-sow cleanly.',
      },
      {
        name: 'Allium leafminer',
        signs: 'Rows of tiny white puncture dots near leaf tips and distorted curling shoots',
        treatment: 'Cover beds with fine insect mesh during spring and fall fly flights and inspect stalks before eating.',
      },
    ],
    harvest: 'Pull whole stalks at pencil thickness, or snip greens 1–2" above the soil for cut-and-come-again regrowth. Refrigerate wrapped in a damp towel.',
  },
  garlic: {
    botanical: 'Allium sativum',
    familyCommon: 'Allium',
    planting: 'Plant plump individual cloves pointed-end up, 2" deep, in fall a few weeks before ground freezes. Top with 3–4" of shredded leaves or straw mulch.',
    care: 'Feed with compost or organic nitrogen in early spring as shoots surge; keep weed-free and water steadily through spring, then taper off in late spring. Snap curly scapes off hardneck types so energy goes into the bulb.',
    ailments: [
      {
        name: 'Garlic rust',
        signs: 'Bright orange powdery pustules speckling leaves in cool damp springs',
        treatment: 'Avoid overcrowding and overhead watering, pull badly rusted foliage after harvest, and rotate alliums for 3+ years.',
      },
      {
        name: 'White rot',
        signs: 'Yellowing dying leaves and fluffy white mold with poppy-seed black dots at the base',
        treatment: 'Always plant certified disease-free seed garlic; pull and bag infected bulbs in trash and avoid alliums in that bed for years.',
      },
      {
        name: 'Allium leafminer',
        signs: 'Lines of tiny white dots along upper leaves and twisted, mushy stems',
        treatment: 'Cover rows with fine insect mesh during regional spring/fall adult flights.',
      },
    ],
    harvest: 'Dig gently with a fork when the bottom 3–4 leaves brown while 5–6 upper leaves stay green — waiting too long splits wrappers. Cure 2–3 weeks in dry shade before trimming.',
  },
  leek: {
    botanical: 'Allium ampeloprasum',
    familyCommon: 'Allium',
    planting: 'Start seed early indoors; drop pencil-thin transplants into 4–6" deep dibble holes and water them in without filling the hole tight, so stems blanch naturally.',
    care: 'Mound loose soil or compost around shafts as they grow for longer tender white stems. Keep consistently moist and feed monthly with compost or fish emulsion.',
    ailments: [
      {
        name: 'Leek moth & allium leafminer',
        signs: 'Window-pane mines, brown tunnels, or slimy pupae tucked inside shafts',
        treatment: 'Cover plantings with fine insect mesh from transplant through autumn flights.',
      },
      {
        name: 'Onion thrips',
        signs: 'Silvery flecking on strap-like leaves during hot dry spells',
        treatment: 'Keep well watered and spray down into leaf axils with insecticidal soap if heavy.',
      },
      {
        name: 'Rust',
        signs: 'Raised orange spots along blades in cool humid weather',
        treatment: 'Give good spacing and airflow, water at soil level, and rotate alliums for 3 years.',
      },
    ],
    harvest: 'Dig with a fork once shafts are 1" or wider — hardy enough to hold in the bed well into frosts. Slice lengthwise and rinse thoroughly to flush grit between layers.',
  },
  pea: {
    botanical: 'Pisum sativum',
    familyCommon: 'Legume',
    planting: 'Direct-sow into cool soil 4–6 weeks before last frost along a 5 ft trellis or netting on the north edge of the bed. Inoculating seed helps in new beds.',
    care: 'Legume that fixes its own nitrogen — skip high-nitrogen fertilizer or you’ll get vines with few pods. Mulch lightly to keep roots cool and water steadily once blossoms appear.',
    ailments: [
      {
        name: 'Powdery mildew',
        signs: 'White dusty coating spreading across leaves and pods as weather warms',
        treatment: 'Plant early or choose resistant varieties, water soil only, and spray potassium bicarbonate or sulfur if it starts early.',
      },
      {
        name: 'Root rot / damping off',
        signs: 'Yellowed stunted vines with browned, mushy stem bases in soggy soil',
        treatment: 'Sow into well-drained soil, avoid overwatering cold beds, and rotate legumes every 2 years.',
      },
      {
        name: 'Pea aphids',
        signs: 'Green clusters coating tender tips and curling young pods (spreads mosaic virus)',
        treatment: 'Blast off with a firm jet of water or apply insecticidal soap early.',
      },
    ],
    harvest: 'Pick daily with two hands so vines don’t tear: snow peas flat, snap peas plump and crisp, shelling peas full before pods dull or turn waxy. Sugar turns to starch fast after picking.',
  },
  bean: {
    botanical: 'Phaseolus vulgaris',
    familyCommon: 'Legume',
    planting: 'Direct-sow into warm soil (60°F+ — cold, wet soil rots seed). Sow a new batch every 2–3 weeks for steady picking since bush types crop in a short flush.',
    care: 'Fixes its own nitrogen, so light compost before sowing is enough. Water at the base to keep leaves dry, and avoid brushing wet foliage to prevent spreading blight.',
    ailments: [
      {
        name: 'Mexican bean beetle',
        signs: 'Copper spotted beetles and fuzzy yellow larvae skeletonizing leaves into lace',
        treatment: 'Hand-pick adults and crush yellow egg clusters under leaves, or spray neem oil / spinosad on undersides.',
      },
      {
        name: 'Bean rust & bacterial blight',
        signs: 'Rust-red dusty spots or water-soaked brown blotches with yellow halos',
        treatment: 'Water soil only, never pick or work wet plants, clear debris after harvest, and rotate beds for 2 years.',
      },
      {
        name: 'Japanese beetles',
        signs: 'Metallic green-bronze beetles chewing ragged lacy holes in sunny weather',
        treatment: 'Knock beetles into a bucket of soapy water in the cool morning when they are sluggish.',
      },
    ],
    harvest: 'Pick every 2–3 days once pods are pencil-thick and snap crisply before seeds bulge inside. Frequent picking stretches the flush; refrigerate unwashed in a breathable bag.',
  },
  'pole-bean': {
    botanical: 'Phaseolus vulgaris',
    familyCommon: 'Legume',
    planting: 'Direct-sow into warm soil (60°F+) at the base of a sturdy 7 ft trellis, teepee, or cattle panel on the north edge of the bed.',
    care: 'Guide young tendrils onto supports if needed; they twine counterclockwise on their own. Water steadily at soil level once flowering begins; little fertilizer needed.',
    ailments: [
      {
        name: 'Mexican bean beetle',
        signs: 'Lacy skeletonized leaves with fuzzy yellow larvae underneath',
        treatment: 'Check leaf undersides weekly to crush yellow eggs and hand-pick larvae; use neem or spinosad if spreading.',
      },
      {
        name: 'Spider mites',
        signs: 'Fine yellow stippling, bronzed foliage, and silky webbing in dry heat',
        treatment: 'Blast leaf undersides firmly with water every few days or spray insecticidal soap / horticultural oil.',
      },
      {
        name: 'Bean rust',
        signs: 'Small rusty-brown powdery bumps along leaves in late summer humidity',
        treatment: 'Keep vines airy on trellises, water at the base, and avoid touching wet foliage.',
      },
    ],
    harvest: 'Continuous harvest for 6–8 weeks: pick tender pods every 2–3 days before seeds swell — leaving mature pods on the vine signals the plant to stop flowering.',
  },
  cucumber: {
    botanical: 'Cucumis sativus',
    familyCommon: 'Cucurbit',
    planting: 'Direct-sow or transplant gentle biodegradable pots into warm soil beside a 5 ft trellis. Trellising saves space, straightens fruit, and improves airflow.',
    care: 'Consistent watering is the secret to sweet, non-bitter cucumbers — mulch deeply and feed every 3–4 weeks once vines run. Tuck stray runners onto the trellis.',
    ailments: [
      {
        name: 'Bacterial wilt (via cucumber beetles)',
        signs: 'Striped yellow-black beetles followed by sudden permanent wilting of healthy vines',
        treatment: 'Cover young vines with mesh until flowering, hand-pick beetles early, and pull wilted vines immediately so beetles don’t spread it.',
      },
      {
        name: 'Powdery & downy mildew',
        signs: 'White talcum-like dust or yellow angular mosaic patches yellowing leaves',
        treatment: 'Trellis for airflow, water soil in the morning, remove badly spotted leaves, and spray potassium bicarbonate or copper early.',
      },
      {
        name: 'Bitter or misshapen fruit',
        signs: 'Sharp bitter ends or curved, pinched-waist cucumbers',
        treatment: 'Mulch heavily and water evenly through heat; hand-pollinate blossoms if bee visits are sparse.',
      },
    ],
    harvest: 'Cut fruit daily with pruners at ideal size (6–8" slicers, 3–4" picklers) while skins are dark green and seeds tiny. One overripe yellow cuke slows the whole vine.',
  },
  zucchini: {
    botanical: 'Cucurbita pepo',
    familyCommon: 'Cucurbit',
    planting: 'Direct-sow or transplant gently (roots dislike disturbance) in warm soil, giving each bushy plant a full 2×2 ft spot on a bed edge.',
    care: 'Heavy feeder and drinker: enrich soil with compost, mulch heavily, and water at the base in the morning. Hand-pollinate female blossoms (the ones with tiny fruit behind them) if early fruit shrivels.',
    ailments: [
      {
        name: 'Squash vine borer',
        signs: 'Sawdust-like frass at the lower stem and sudden midday wilting',
        treatment: 'Wrap base stems in foil or cover until flowering; if bored, slit stem lengthwise, remove the pale grub, and bury stem under damp soil to re-root.',
      },
      {
        name: 'Squash bugs',
        signs: 'Gray shield bugs, bronze egg clusters under leaves, and speckled wilting foliage',
        treatment: 'Scrape eggs off with tape, trap adults under a board overnight and drop into soapy water, and spray nymphs with insecticidal soap.',
      },
      {
        name: 'Powdery mildew',
        signs: 'White dusty coating spreading across older fan leaves in mid-to-late summer',
        treatment: 'Prune oldest crowded leaves for airflow, water at soil level, and spray potassium bicarbonate or neem oil at first spots.',
      },
    ],
    harvest: 'Check daily and cut at 6–8" long while skins nick easily with a fingernail — baseball-bat squash turns seedy and slows new fruit. Blossoms are delicious stuffed too.',
  },
  'winter-squash': {
    botanical: 'Cucurbita maxima / moschata',
    familyCommon: 'Cucurbit',
    planting: 'Sow in warm soil (70°F+) or transplant gently without disturbing roots. Place on a bed corner and train long vines out onto pathways or sturdy trellises.',
    care: 'Work plenty of compost into the planting spot and water deeply at soil level. Slip a tile or straw under resting fruit to keep rinds clean and rot-free.',
    ailments: [
      {
        name: 'Squash vine borer',
        signs: 'Moist yellow-orange frass at stem base and sudden collapse of a vine',
        treatment: 'Bury vine nodes under moist soil along runners so backup roots form, wrap base stems early, or grow resistant C. moschata varieties.',
      },
      {
        name: 'Squash bugs',
        signs: 'Bronze egg rows tucked into leaf veins and gray bugs clustering on stems',
        treatment: 'Tape-lift eggs weekly, hand-pick adults from under boards at dawn, and clear vines cleanly after harvest.',
      },
      {
        name: 'Powdery mildew',
        signs: 'Powdery white patches aging leaves prematurely before fruit ripens',
        treatment: 'Space vines cleanly, water at soil level, and apply potassium bicarbonate or sulfur spray early if foliage fades fast.',
      },
    ],
    harvest: 'Cut with 2" of woody stem once rinds resist a fingernail press and stems dry brown, before hard frost. Cure 10–14 days in a warm airy spot; stores for months at 55–60°F.',
  },
  melon: {
    botanical: 'Cucumis melo',
    familyCommon: 'Cucurbit',
    planting: 'Needs hot soil (75°F+) and full sun. Grow on a strong 5 ft trellis and cradle swelling fruits in soft cloth slings tied to the frame, not the vine.',
    care: 'Feed with compost and balanced organic fertilizer through fruit set, then taper watering slightly the final week before ripening to concentrate sugars.',
    ailments: [
      {
        name: 'Bacterial wilt (via cucumber beetles)',
        signs: 'Striped beetles feeding on leaves followed by rapid wilting of single runners',
        treatment: 'Exclude beetles with insect mesh until blossoms open, hand-pick stragglers, and pull wilted plants immediately.',
      },
      {
        name: 'Powdery & downy mildew',
        signs: 'White powdery film or yellowing blocky leaf spots dropping vines before fruit sweetens',
        treatment: 'Trellis for airflow, water soil only, and treat early with potassium bicarbonate or copper spray.',
      },
      {
        name: 'Aphids',
        signs: 'Curled sticky leaves and sooty black film on growing tips',
        treatment: 'Rinse undersides forcefully with water or spray insecticidal soap in the evening.',
      },
    ],
    harvest: 'Cantaloupes are ripe at "full slip" — fragrant blossom end, tan netting, and the stem separates cleanly with gentle thumb pressure. Chill after harvest.',
  },
  corn: {
    botanical: 'Zea mays',
    familyCommon: 'Grass',
    planting: 'Direct-sow into warm soil (60°F+; 65°F for supersweet types) in a square block of at least 4×4 plants — corn is wind-pollinated, and single rows give patchy ears.',
    care: 'Heavy feeder: side-dress with compost or organic nitrogen when stalks are knee-high and again as tassels emerge. Keep evenly watered during tasseling and silking.',
    ailments: [
      {
        name: 'Corn earworm',
        signs: 'Chewed ear tips and brown frass under the top husk',
        treatment: 'Place a few drops of food-grade mineral oil or organic Bt right into the silk channel once silks start browning; or simply trim the damaged tip at kitchen prep.',
      },
      {
        name: 'Corn smut',
        signs: 'Swollen silvery-gray galls puffing out on ears or tassels',
        treatment: 'Cut out and bag galls before they turn black and release spores (young galls are edible huitlacoche), and rotate beds next year.',
      },
      {
        name: 'Poor ear fill',
        signs: 'Missing kernels along cobs despite healthy stalks',
        treatment: 'Plant in blocks of at least 4×4, water steadily at silking, and gently shake tassels on calm mornings to boost pollen drop.',
      },
    ],
    harvest: 'Ready ~20 days after silks appear: silks turn dark brown and dry, ear feels plump to the tip, and a pierced kernel oozes milky juice. Chill or cook promptly — sugars fade fast.',
  },
  basil: {
    botanical: 'Ocimum basilicum',
    familyCommon: 'Mint',
    planting: 'Wait until nights stay above 55°F — cold shocks basil fast. Direct-sow or transplant into warm, sunny, well-drained soil.',
    care: 'Pinch growing tips right above a leaf pair every week or two to force bushy growth, and nip out any flower buds immediately so leaves stay sweet. Water at the base.',
    ailments: [
      {
        name: 'Basil downy mildew',
        signs: 'Yellowing between leaf veins with purplish-gray fuzz on leaf undersides',
        treatment: 'Plant resistant varieties (e.g. Prospera, Amazel), water at the base in the morning, give wide airflow, and harvest healthy tips early.',
      },
      {
        name: 'Fusarium wilt',
        signs: 'Brown streaks along stems, twisted leaves, and sudden collapse of one side',
        treatment: 'Pull and trash infected plants (never save seed), avoid wet crowded soil, and rotate out of that spot.',
      },
      {
        name: 'Japanese beetles & slugs',
        signs: 'Lacy chewed upper leaves or ragged holes near the bottom',
        treatment: 'Knock beetles into soapy water in the morning and keep damp mulch pulled back from stems.',
      },
    ],
    harvest: 'Cut-and-come-again: harvest stems above a lower pair of leaves from morning growth. Stand stems in a glass of water on the counter — cold fridge air blackens leaves.',
  },
  parsley: {
    botanical: 'Petroselinum crispum',
    familyCommon: 'Carrot',
    planting: 'Seed is slow (2–4 weeks) — soak overnight in warm water before sowing. Biennial that tolerates partial shade and light frost.',
    care: 'Keep evenly moist while germinating and establishing. Light compost at planting is enough; cut out any second-year flower stalk if you want a few more weeks of leaves.',
    ailments: [
      {
        name: 'Septoria leaf spot',
        signs: 'Small tan spots with dark borders yellowing older outer stems',
        treatment: 'Snip out spotted outer stems promptly, water at soil level, and avoid crowding.',
      },
      {
        name: 'Crown & root rot',
        signs: 'Sudden yellowing and limp stems collapsing at a mushy base',
        treatment: 'Ensure crisp drainage and avoid burying the crown or keeping soil waterlogged.',
      },
      {
        name: 'Black swallowtail caterpillars',
        signs: 'Green-black-and-yellow striped caterpillars munching fronds',
        treatment: 'Move them to a spare parsley or dill stem (they turn into black swallowtail butterflies), or hand-pick if defoliating a small plant.',
      },
    ],
    harvest: 'Cut-and-come-again: snip outer stems near the base once plants are 6" tall, leaving the inner rosette to push fresh growth all season.',
  },
  cilantro: {
    botanical: 'Coriandrum sativum',
    familyCommon: 'Carrot',
    planting: 'Direct-sow every 2–3 weeks in cool spring and fall soil; taproots dislike transplanting. Slow-bolt varieties buy an extra couple of weeks.',
    care: 'Keep soil cool and evenly damp; partial afternoon shade slows bolting. Once plants send up feathery stalks and flowers, let a few mature for fresh green or dried coriander seed.',
    ailments: [
      {
        name: 'Rapid bolting',
        signs: 'Lacy thread-like upper leaves and tall flower stalks in warm weather',
        treatment: 'Sow slow-bolt varieties in spring/fall, give afternoon shade, keep evenly damp, and sow fresh patches every 2–3 weeks.',
      },
      {
        name: 'Bacterial leaf spot',
        signs: 'Dark water-soaked angular spots turning foliage brown in wet spells',
        treatment: 'Thin rows for airflow, water at the soil line, and sow into a fresh square.',
      },
    ],
    harvest: 'Snip outer stems or shear 1" above the crown once 4–6" tall for 1–2 regrowths. Rinse, pat dry, and store stems upright in a jar of water in the fridge.',
  },
  dill: {
    botanical: 'Anethum graveolens',
    familyCommon: 'Carrot',
    planting: 'Direct-sow into sunny, well-drained soil — taproots resent transplanting. Re-sow every few weeks for steady feathery fronds.',
    care: 'Needs very little feeding; light support helps tall 3 ft flower heads stand in summer gusts. Self-sows gently if you leave a few seed umbels to dry.',
    ailments: [
      {
        name: 'Aphids',
        signs: 'Soft clusters crowding tender feathery tips and flower umbels',
        treatment: 'Blast off with a sharp stream of water; blooming umbels quickly recruit ladybugs and lacewings.',
      },
      {
        name: 'Powdery mildew & leaf blight',
        signs: 'White dusty haze or browned lower fronds in humid crowded beds',
        treatment: 'Thin plants for airflow, water soil only, and re-sow a fresh patch.',
      },
    ],
    harvest: 'Snip tender fronds anytime once 8" tall for cut-and-come-again use; cut open yellow flower heads for pickling or let seeds turn tan to harvest dill seed.',
  },
  chive: {
    botanical: 'Allium schoenoprasum',
    familyCommon: 'Allium',
    planting: 'Start from seed or divide an established clump in spring. Hardy perennial that comes back earlier every spring.',
    care: 'Almost effortless — water during dry spells and divide crowded clumps every 3 years. Snip spent purple blooms before they set seed unless you want volunteers.',
    ailments: [
      {
        name: 'Rust',
        signs: 'Bright orange raised flecks dotting hollow leaves in damp spring weather',
        treatment: 'Shear the entire clump down to 2" above soil, trash infected blades, and let clean foliage regrow.',
      },
      {
        name: 'Onion thrips & aphids',
        signs: 'Silvery-streaked blades or dark aphids clustering on flower stems',
        treatment: 'Rinse firmly with water or shear the clump back to flush fresh clean shoots.',
      },
    ],
    harvest: 'Cut-and-come-again: shear leaves 1–2" above the soil as needed from spring to frost. Purple blossoms are edible too with a mild onion bite.',
  },
  mint: {
    botanical: 'Mentha spicata / × piperita',
    familyCommon: 'Mint',
    planting: 'Start from nursery plants or rooted cuttings in a sunk pot with the rim 1–2" above the bed — underground runners quickly take over open beds.',
    care: 'Loves steady moisture and handles partial shade easily. Shear back by half mid-summer and trim any escaped runners before they root.',
    ailments: [
      {
        name: 'Mint rust',
        signs: 'Orange-brown powdery pustules on leaf undersides and twisted stems',
        treatment: 'Cut infected stems to the ground and bag them (don’t compost), thin for airflow, and water at the soil line.',
      },
      {
        name: 'Spider mites',
        signs: 'Dusty pale stippling and fine webbing on leaves during dry heat',
        treatment: 'Rinse leaf undersides thoroughly with water or shear back and water well to flush clean growth.',
      },
      {
        name: 'Powdery mildew',
        signs: 'White powdery coating in shaded, crowded clumps',
        treatment: 'Thin overgrown stems, move to brighter air, and spray potassium bicarbonate if persistent.',
      },
    ],
    harvest: 'Cut-and-come-again: pinch stem tips anytime before flowering for peak oils. Fresh sprigs keep several days in a glass of water or dry quickly in bunches.',
  },
  thyme: {
    botanical: 'Thymus vulgaris',
    familyCommon: 'Mint',
    planting: 'Start from nursery plants or press tiny seed onto the soil surface — needs light to sprout. Demands sharp drainage; never sits happily in soggy soil.',
    care: 'Light feeder that prefers lean soil and drying slightly between waterings. Trim lightly after flowering to keep woody perennials compact and leafy.',
    ailments: [
      {
        name: 'Root rot',
        signs: 'Whole woody stems turning gray-brown and dying back in wet weather',
        treatment: 'Grow in gritty, fast-draining soil, let the top inch dry between waterings, and avoid heavy damp mulch right against the crown.',
      },
      {
        name: 'Spider mites',
        signs: 'Faint bronzed leaves and fine webbing in hot, dry summers',
        treatment: 'Hose foliage off briskly in the morning or treat with insecticidal soap.',
      },
    ],
    harvest: 'Snip tender green stem tips anytime, stopping before cutting deep into bare woody stems; peak flavor is right before flowers open. Dries cleanly on the stem.',
  },
  sage: {
    botanical: 'Salvia officinalis',
    familyCommon: 'Mint',
    planting: 'Set transplants in full sun and well-drained soil; woody perennial that reaches 2 ft wide in its second year.',
    care: 'Lean soil and restrained watering keep flavor intense and prevent rot. Prune back a third of woody growth in spring once new shoots emerge.',
    ailments: [
      {
        name: 'Powdery mildew',
        signs: 'White dusty film coating fuzzy gray-green leaves in humid weather',
        treatment: 'Give full sun and open airflow, avoid overhead watering, prune dead interior stems, and spray potassium bicarbonate if needed.',
      },
      {
        name: 'Root & stem rot',
        signs: 'Blackened lower stems and sudden wilting in heavy wet beds',
        treatment: 'Amend with grit or plant on a slight mound, water sparingly once rooted, and keep wet mulch off the crown.',
      },
      {
        name: 'Slugs & spittlebugs',
        signs: 'Chewed lower leaves or white frothy foam on stems',
        treatment: 'Rinse spittlebugs away with a hose (largely harmless) and clear damp litter around the base.',
      },
    ],
    harvest: 'Pick individual leaves or young tips lightly the first year, freely after that — best flavor before blooming. Leaves dry or freeze well in olive oil.',
  },
  strawberry: {
    botanical: 'Fragaria × ananassa',
    familyCommon: 'Rose',
    planting: 'Plant crowns in early spring with the central bud right at soil level — burying it rots the crown, leaving it high dries roots out.',
    care: 'Pinch first-year flowers on June-bearing types (or first 6 weeks on everbearers) to build strong roots. Mulch with clean straw so berries stay off wet soil; feed lightly after main harvest.',
    ailments: [
      {
        name: 'Gray mold (Botrytis)',
        signs: 'Soft brown rot covered in fuzzy gray spores on ripening berries',
        treatment: 'Tuck clean straw under fruit, pick ripe berries daily, discard moldy fruit immediately, and water soil in the morning.',
      },
      {
        name: 'Slugs & birds',
        signs: 'Scooped-out holes on berry undersides (slugs) or pecked red tops (birds)',
        treatment: 'Drape bird netting on hoops as berries blush, keep straw mulch dry, and use iron phosphate bait for slugs.',
      },
      {
        name: 'Leaf spot / scorch',
        signs: 'Small purple spots with white centers dotting older foliage',
        treatment: 'Remove spotted leaves after fruiting, keep rows thin for airflow, and avoid overhead irrigation.',
      },
    ],
    harvest: 'Pick every 1–2 days once berries are red all the way to the cap — they don’t sweeten after picking. Leave green caps on until rinsing right before eating.',
  },
  marigold: {
    botanical: 'Tagetes patula / erecta',
    familyCommon: 'Daisy',
    planting: 'Direct-sow or transplant after frost along bed borders. French marigolds stay compact (~1 ft) and tuck easily beside tomatoes and peppers.',
    care: 'Thrives in ordinary soil with moderate watering; too much fertilizer produces foliage over flowers. Deadhead faded blooms to keep color going until frost.',
    ailments: [
      {
        name: 'Spider mites',
        signs: 'Stippled bronzed leaves and fine webbing during hot dry spells',
        treatment: 'Blast undersides firmly with water every couple of days or spray insecticidal soap.',
      },
      {
        name: 'Gray mold (Botrytis)',
        signs: 'Water-soaked brown petals turning fuzzy gray after prolonged rain',
        treatment: 'Deadhead spent blooms promptly, space cleanly, and water at the base instead of over flowers.',
      },
      {
        name: 'Slugs on seedlings',
        signs: 'Young transplants chewed down to bare stubs overnight',
        treatment: 'Protect new starts with collars or iron phosphate bait until stems toughen up.',
      },
    ],
    harvest: 'Snip open blooms continuously for cut flowers or edible petals (mild citrus-peppery note; pull petals away from the bitter white base).',
  },
  nasturtium: {
    botanical: 'Tropaeolum majus',
    familyCommon: 'Nasturtium',
    planting: 'Direct-sow after frost — roots dislike transplanting, and nicking the hard seed coat speeds sprouting. Let trailing types spill over bed edges.',
    care: 'Thrives on neglect in lean soil; rich fertilizer gives giant leaves with almost no blooms. Water moderately during dry spells.',
    ailments: [
      {
        name: 'Black bean aphids',
        signs: 'Dense dark clusters coating leaf undersides and stems',
        treatment: 'Blast off with water or insecticidal soap, or snip off heavily colonized stems (they act as a helpful trap crop sparing nearby veggies).',
      },
      {
        name: 'Cabbage white caterpillars',
        signs: 'Ragged holes chewed rapidly through round leaves',
        treatment: 'Hand-pick green caterpillars from leaf undersides or spray organic Bt.',
      },
    ],
    harvest: 'Pick young peppery leaves, bright flowers, and green seed buds ("poor man’s capers") continuously until frost. Best eaten fresh the day you pick them.',
  },
  sunflower: {
    botanical: 'Helianthus annuus',
    familyCommon: 'Daisy',
    planting: 'Direct-sow into warm soil on the north edge of the bed so tall stalks never shade shorter crops. Space closely for smaller cut blooms, wider for giant seed heads.',
    care: 'Deep taproot handles dry spells once established; stake tall single-stem types in windy spots. Minimal fertilizer needed.',
    ailments: [
      {
        name: 'Sunflower moth & birds/squirrels',
        signs: 'Webbed frass in ripening seed centers or stripped seed heads',
        treatment: 'Tie breathable organza or paper bags over heads as soon as outer petals drop to protect developing seeds.',
      },
      {
        name: 'Rust & powdery mildew',
        signs: 'Cinnamon-brown pustules or white dusty film on lower leaves in late summer',
        treatment: 'Space stalks cleanly, water at soil level, and remove heavily affected bottom leaves.',
      },
    ],
    harvest: 'For cut flowers, snip when outer petals just begin to lift. For edible seeds, cut heads once backs turn lemon-yellow and seeds feel plump, then hang dry in a breezy spot.',
  },
  jalapeno: {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Start early indoors on a heat mat and transplant only when nights stay above 55°F. A small stake keeps heavily loaded branches upright.',
    care: 'Mulch well and feed with compost or low-nitrogen organic fertilizer once fruit sets. Slight dry stress near maturity raises heat; steady moisture gives milder, plumper pods.',
    ailments: [
      {
        name: 'Blossom-end rot',
        signs: 'Sunken dark leathery patch near the pod tip',
        treatment: 'Mulch deeply and keep watering even through hot spells; remove damaged pods.',
      },
      {
        name: 'Aphids',
        signs: 'Sticky curled new shoots covered in tiny green or black insects',
        treatment: 'Blast off with water or spray insecticidal soap on leaf undersides.',
      },
      {
        name: 'Bacterial leaf spot',
        signs: 'Small dark water-soaked leaf spots that turn brown and drop leaves',
        treatment: 'Water soil only, avoid brushing wet plants, use disease-free seed, and spray copper early if spreading.',
      },
    ],
    harvest: 'Cut pods at 3–4" when dark glossy green and firm — fine corky streaks ("corking") signal peak flavor, or leave on the plant to ripen sweet-hot red. Continuous harvest.',
  },
  cayenne: {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Needs warm indoor germination (75–85°F) and warm garden soil at transplant. Give each plant a short stake as long clusters weigh stems down.',
    care: 'Feed lightly with balanced organic fertilizer after fruit set and keep evenly moist under mulch. Handles summer heat better than sweet bell peppers.',
    ailments: [
      {
        name: 'Aphids & spider mites',
        signs: 'Curled sticky tips or faint yellow stippling with webbing in dry heat',
        treatment: 'Spray undersides firmly with water or apply insecticidal soap in the evening.',
      },
      {
        name: 'Blossom drop',
        signs: 'Flowers falling off without setting pods during heatwaves (above 90–95°F)',
        treatment: 'Mulch roots cool, keep soil moist, and offer light afternoon shade until temperatures ease — fruiting resumes quickly.',
      },
      {
        name: 'Anthracnose',
        signs: 'Sunken circular wet spots on ripening red pods',
        treatment: 'Pick ripe pods promptly, water at soil level, and rotate nightshades for 3 years.',
      },
    ],
    harvest: 'Snip long slender pods once fully bright red for peak heat and aroma. Continuous harvest; pods are thin-walled and air-dry effortlessly in strings or a dehydrator.',
  },
  habanero: {
    botanical: 'Capsicum chinense',
    familyCommon: 'Nightshade',
    planting: 'Slow, heat-loving pepper — start 10 weeks indoors at ~85°F and hold transplanting until nights are reliably warm (60°F+).',
    care: 'Patience pays off: flowers often drop during early heat waves and set heavily once temperatures settle. Feed monthly with compost or low-nitrogen fertilizer and mulch well.',
    ailments: [
      {
        name: 'Aphids & whiteflies',
        signs: 'Sticky honeydew on leaves and clouds of tiny white insects when brushed',
        treatment: 'Hang yellow sticky traps, rinse leaf undersides with water, and spray insecticidal soap every 5–7 days until clear.',
      },
      {
        name: 'Blossom drop',
        signs: 'Buds dropping during chilly nights (below 60°F) or extreme dry heat',
        treatment: 'Keep soil evenly moist under mulch and skip high-nitrogen fertilizers; pod set picks up once nights stabilize.',
      },
      {
        name: 'Spider mites',
        signs: 'Fine yellow speckling and delicate webbing under leaves in drought',
        treatment: 'Mist leaf undersides forcefully with water or apply neem oil / insecticidal soap.',
      },
    ],
    harvest: 'Wait for lantern-shaped pods to shift fully from green to bright orange/red for signature fruity heat; wear gloves when cutting and seeding. Freezes whole cleanly.',
  },
  poblano: {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Start indoors with bottom heat and transplant into warm soil once nights hold above 55°F. Tall 3 ft plants appreciate a sturdy stake or cage.',
    care: 'Mulch and keep moisture steady through flowering and pod fill; side-dress with compost or balanced organic fertilizer once fruit begins forming.',
    ailments: [
      {
        name: 'Blossom-end rot',
        signs: 'Dark sunken dry patch on the broad bottom end of developing pods',
        treatment: 'Maintain steady soil moisture under thick mulch and avoid abrupt dry-to-soaked swings.',
      },
      {
        name: 'Pepper maggot / fruit borers',
        signs: 'Tiny pinholes near the stem cap and soft internal rot',
        treatment: 'Pick and dispose of punctured pods immediately; cover plants with fine mesh if recurring or use kaolin clay.',
      },
      {
        name: 'Sunscald & aphids',
        signs: 'Bleached papery patches on exposed pods or sticky curled shoot tips',
        treatment: 'Keep foliage full to shade pods, and blast aphids off with water or insecticidal soap.',
      },
    ],
    harvest: 'Cut with pruners at 4–6" long when deep glossy dark green for roasting and stuffing, or let ripen to dark red-brown to dry as sweet smoky ancho chiles.',
  },
  'banana-pepper': {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Transplant into warm soil after frost once nights stay above 55°F; compact 2 ft plants still benefit from a short stake once loaded with pods.',
    care: 'Keep evenly watered under mulch and side-dress lightly once fruit sets. Heavy producer that keeps flowering whenever pods are picked promptly.',
    ailments: [
      {
        name: 'Sunscald',
        signs: 'Blistered white papery streaks on pale yellow sun-facing pod walls',
        treatment: 'Maintain full leafy cover with balanced feeding and steady moisture; shade lightly in scorching spells.',
      },
      {
        name: 'Aphids & flea beetles',
        signs: 'Curled sticky leaves or pinholes in young foliage',
        treatment: 'Wash aphids off with water or insecticidal soap; cover new transplants with fine mesh for 2 weeks.',
      },
      {
        name: 'Blossom-end rot',
        signs: 'Tan leathery patch at the pointed tip of pods',
        treatment: 'Water consistently under mulch so roots take up calcium steadily.',
      },
    ],
    harvest: 'Snip 5–6" waxy yellow pods for classic crisp tangy flavor, or leave longer to turn sweet orange-red. Continuous harvest all summer; ideal for fresh slicing or pickling.',
  },
  tomatillo: {
    botanical: 'Physalis philadelphica',
    familyCommon: 'Nightshade',
    planting: 'Not self-fertile — always grow at least two plants for pollination. Bury transplants slightly deep and support sprawling 4 ft plants with sturdy cages.',
    care: 'Surprisingly drought-tolerant once rooted, though steady moisture keeps fruit plump. Needs less fertilizer than tomatoes; too much nitrogen causes huge bushy sprawl.',
    ailments: [
      {
        name: 'Three-lined potato beetle',
        signs: 'Yellow-and-black striped beetles and dark slimy larvae chewing holes in leaves',
        treatment: 'Hand-pick adults and larvae into soapy water and crush orange egg clusters under leaves; spray spinosad if heavy.',
      },
      {
        name: 'Empty papery husks',
        signs: 'Full-sized husks with no fruit swelling inside',
        treatment: 'Tomatillos need cross-pollination — grow at least two plants nearby and avoid spraying insecticides while bees visit flowers.',
      },
      {
        name: 'Flea beetles',
        signs: 'Tiny shot-holes on tender young starts',
        treatment: 'Cover newly set plants with fine mesh until vigorous growth takes off.',
      },
    ],
    harvest: 'Pick when firm green fruit completely fills and begins splitting its papery husk, before it turns yellow and soft. Keeps 2–3 weeks cool and dry in the husk; rinse sticky skin before cooking.',
  },
  okra: {
    botanical: 'Abelmoschus esculentus',
    familyCommon: 'Mallow',
    planting: 'Soak hard seeds overnight and sow into hot soil (65°F+). Tall 5 ft stalks belong on the north edge of the bed where they won’t shade neighbors.',
    care: 'Thrives in blazing summer heat and modest water once rooted; mulch and side-dress lightly with compost mid-summer. Wear sleeves when tending — fine plant hairs can itch.',
    ailments: [
      {
        name: 'Stink bugs',
        signs: 'Shield-shaped green or brown bugs causing pimpled, twisted pods',
        treatment: 'Knock bugs into soapy water in the cool morning and keep weeds cleared around beds.',
      },
      {
        name: 'Aphids',
        signs: 'Sticky undersides on young leaves and flower buds (ants sip their honeydew)',
        treatment: 'Blast leaf undersides with water or spray insecticidal soap; ants on buds alone are harmless nectar visitors.',
      },
      {
        name: 'Verticillium / Fusarium wilt',
        signs: 'Lower leaves yellowing and wilting on one side of tall stalks',
        treatment: 'Pull affected stalks, improve drainage, and rotate okra away from that bed for 3 years.',
      },
    ],
    harvest: 'Cut pods every 1–2 days at 3–4" long while tips snap cleanly — pods over 5" turn woody overnight. Continuous harvest until frost; refrigerate dry and cook within 3 days.',
  },
  'sweet-potato': {
    botanical: 'Ipomoea batatas',
    familyCommon: 'Morning glory',
    planting: 'Plant rooted slips 2–3 weeks after last frost in loose, warm soil (65°F+). Let vigorous vines trail out of the bed along the ground.',
    care: 'Light feeder — skip rich nitrogen or you’ll grow endless vines and skinny roots. Water steadily early on, then ease back the last 3–4 weeks before digging so roots don’t crack.',
    ailments: [
      {
        name: 'Wireworms & sweet potato weevils',
        signs: 'Tiny round pinholes and dark bitter tunnels inside dug roots',
        treatment: 'Plant certified clean slips, rotate beds every 2–3 years, and harvest promptly before late autumn.',
      },
      {
        name: 'Root cracking',
        signs: 'Deep lengthwise splits on otherwise healthy roots',
        treatment: 'Keep watering steady mid-season and taper off moisture 3–4 weeks before digging.',
      },
      {
        name: 'Voles & deer',
        signs: 'Gnawed tubers underground or clipped vine tips',
        treatment: 'Line raised-bed bottoms with ¼" hardware cloth against voles and fence or net vines where deer browse.',
      },
    ],
    harvest: 'Dig gently with a fork before soil dips below 55°F or frost blackens vines; skin scuffs easily. Cure 7–10 days warm and humid (80–85°F) to turn starches sweet, then store at 55–60°F (never refrigerate).',
  },
  peanut: {
    botanical: 'Arachis hypogaea',
    familyCommon: 'Legume',
    planting: 'Shell raw unroasted seed peanuts right before sowing into warm, loose, calcium-rich soil (65°F+) 2 weeks after last frost.',
    care: 'Fixes its own nitrogen; gypsum or crushed eggshells at flowering supply calcium for full shells. Once yellow flowers drop "pegs" down into the soil, stop cultivating and mulch loosely.',
    ailments: [
      {
        name: 'Early & late leaf spot',
        signs: 'Dark brown circular spots with yellow halos dropping lower leaves late in summer',
        treatment: 'Water at soil level in the morning, clean up old vines, rotate legumes for 2+ years, and spray copper or sulfur if spreading early.',
      },
      {
        name: 'Empty shells ("pops")',
        signs: 'Full-sized pods containing shriveled or missing kernels',
        treatment: 'Scratch gypsum (calcium sulfate) into the pegging zone at flowering and keep soil moist while pods fill.',
      },
      {
        name: 'Squirrels & chipmunks',
        signs: 'Dug-up seeds right after sowing or raided mounds near harvest',
        treatment: 'Pin hardware cloth or bird netting over the square until sprouts are 4" tall and again as pods ripen.',
      },
    ],
    harvest: 'Lift whole plants when foliage yellows and inside of test shells shows dark brown veining, before hard frost. Hang plants to dry 2–3 weeks in a warm airy spot before roasting or boiling.',
  },
  'brussels-sprouts': {
    botanical: 'Brassica oleracea var. gemmifera',
    familyCommon: 'Brassica',
    planting: 'Best timed for fall harvest so sprouts mature in crisp weather; set sturdy transplants deep in firm soil and stake tall 3 ft stalks against wind.',
    care: 'Heavy feeder needing rich compost, steady water, and a mid-season organic feeding. Pinch out the top growing tip 3–4 weeks before hard frost so every sprout sizes up evenly.',
    ailments: [
      {
        name: 'Cabbage aphids',
        signs: 'Gray waxy colonies wedged deep inside tight developing sprouts',
        treatment: 'Blast stalks with water early before sprouts close, spray insecticidal soap, and strip yellowing bottom leaves for airflow.',
      },
      {
        name: 'Cabbage worms & loopers',
        signs: 'Ragged holes in upper leaves and chewed outer sprout wrappers',
        treatment: 'Cover with fine insect mesh early or spray organic Bt weekly during moth flights.',
      },
      {
        name: 'Loose, blown sprouts',
        signs: 'Fluffy, open leafy buds instead of tight firm marble-sized sprouts',
        treatment: 'Time maturity for cool autumn nights, avoid excess late nitrogen, and keep stalks anchored firmly.',
      },
    ],
    harvest: 'Twist off firm 1–1½" sprouts from the bottom of the stalk upward once tight and bright green; frost transforms them noticeably sweeter. Snip yellow leaves below harvested sprouts.',
  },
  kohlrabi: {
    botanical: 'Brassica oleracea var. gongylodes',
    familyCommon: 'Brassica',
    planting: 'Direct-sow or transplant into cool spring or fall soil; bulbs swell right above the soil line rather than underground.',
    care: 'Fast, steady watering keeps stems crisp and mild — drought or heat turns bulbs tough and woody. Side-dress once with compost halfway through growth.',
    ailments: [
      {
        name: 'Cabbage worms & flea beetles',
        signs: 'Large chewed holes or fine shot-hole stippling on leaves',
        treatment: 'Cover rows with lightweight insect mesh from sowing or treat worms with organic Bt.',
      },
      {
        name: 'Woody or cracked bulbs',
        signs: 'Tough fibrous flesh or split skins on swollen stems',
        treatment: 'Water steadily without dry spells and harvest promptly at 2–3" wide.',
      },
    ],
    harvest: 'Slice off at soil level when the swollen stem is 2–3" wide (tennis-ball size) — larger bulbs turn fibrous. Peel the tough outer skin; tastes like crisp, sweet broccoli stem.',
  },
  'bok-choy': {
    botanical: 'Brassica rapa subsp. chinensis',
    familyCommon: 'Brassica',
    planting: 'Direct-sow or set young transplants in cool spring or fall beds; bolts quickly if chilled severely as seedlings or hit by hot long days.',
    care: 'Keep soil cool, rich, and evenly damp so petioles stay juicy and crisp. A light compost boost at planting is usually enough.',
    ailments: [
      {
        name: 'Flea beetles',
        signs: 'Hundreds of tiny pinholes riddling tender leaves within days',
        treatment: 'Cover with fine insect netting on sowing/transplant day — mesh is far more effective than sprays.',
      },
      {
        name: 'Premature bolting',
        signs: 'Yellow flower buds shooting up from the center of small plants',
        treatment: 'Grow in fall or mild spring, avoid cold shocks below 45°F on seedlings, and keep soil consistently damp.',
      },
      {
        name: 'Slugs & cabbage worms',
        signs: 'Ragged holes in crisp stalks and leaves',
        treatment: 'Use fine mesh against moths, clear damp debris, and apply iron phosphate bait for slugs.',
      },
    ],
    harvest: 'Pick outer stalks cut-and-come-again at baby size, or slice the whole rosette 1" above soil once 8–12" tall (a smaller second flush often regrows). Crisp in the fridge for a week.',
  },
  collards: {
    botanical: 'Brassica oleracea var. viridis',
    familyCommon: 'Brassica',
    planting: 'Start indoors or direct-sow into rich soil; handles summer heat better than kale and survives hard winter freezes.',
    care: 'Heavy feeder: work in generous compost and side-dress every 4–6 weeks for nonstop tender leaves. Mulch well and keep soil evenly moist.',
    ailments: [
      {
        name: 'Cabbage worms & loopers',
        signs: 'Chewed leaf blades and dark green droppings along leaf veins',
        treatment: 'Cover with fine insect mesh or spray organic Bt every 7–10 days during warm weather.',
      },
      {
        name: 'Harlequin bugs',
        signs: 'Showy black-and-orange bugs leaving pale blotchy stippling that wilts leaves',
        treatment: 'Hand-pick adults and black-and-white striped egg clusters into soapy water; pull overwintering weeds.',
      },
      {
        name: 'Downy mildew',
        signs: 'Yellow angular patches on upper leaves with pale fuzz underneath in cool wet spells',
        treatment: 'Harvest older lower leaves for airflow and water at the soil line in the morning.',
      },
    ],
    harvest: 'Cut-and-come-again: snap off lower full-sized dark green leaves while leaving the central crown growing. Sweeter and more tender after cool autumn frosts.',
  },
  arugula: {
    botanical: 'Eruca vesicaria',
    familyCommon: 'Brassica',
    planting: 'Direct-sow thinly in cool spring or fall soil every 2 weeks; sprouts in just a few days and handles partial shade happily.',
    care: 'Keep evenly moist so flavor stays bright and nutty rather than scorching hot. Harvest promptly as warm weather arrives because long hot days trigger bolting.',
    ailments: [
      {
        name: 'Flea beetles',
        signs: 'Tiny round shot-holes turning tender salad leaves into lace',
        treatment: 'Cover squares immediately after sowing with fine insect mesh pinned tightly at the edges.',
      },
      {
        name: 'Heat bolting & fiery leaves',
        signs: 'Tall flower stalks with harsh, peppery-bitter leaves',
        treatment: 'Provide afternoon shade and steady water; snip and eat the spicy white flowers, then re-sow in fall.',
      },
    ],
    harvest: 'Cut-and-come-again: snip young leaves at 3–5" tall, leaving the crown 1" high for 2–3 cuttings. White peppery flowers are edible too once it bolts.',
  },
  celery: {
    botanical: 'Apium graveolens',
    familyCommon: 'Carrot',
    planting: 'Press tiny seed onto damp mix — it needs light to sprout and takes 10+ weeks indoors. Transplant after hard frosts pass (chilling induces bolting).',
    care: 'Heavy feeder and very thirsty: enrich heavily with compost, feed liquid organic fertilizer every 2–3 weeks, mulch deeply, and never let soil dry out or stalks turn stringy and bitter.',
    ailments: [
      {
        name: 'Blackheart',
        signs: 'Innermost young heart leaves turning brown and necrotic',
        treatment: 'Caused by uneven calcium uptake — mulch deeply and keep soil continuously moist without wet-dry swings.',
      },
      {
        name: 'Early & late blight',
        signs: 'Small yellow-brown leaf spots merging to scorch outer foliage',
        treatment: 'Water soil only in the morning, space cleanly, remove spotted outer stalks, and apply copper if spreading.',
      },
      {
        name: 'Slugs & stringy bitter stalks',
        signs: 'Chewed outer ribs or hollow tough stalks',
        treatment: 'Clear hiding spots and use iron phosphate bait for slugs; steady water and heavy compost keep stalks tender.',
      },
    ],
    harvest: 'Snap outer stalks cut-and-come-again once 8" tall for milder home-grown flavor, or cut the whole bunch at soil level. Home-grown stalks are greener and far more aromatic than store-bought.',
  },
  parsnip: {
    botanical: 'Pastinaca sativa',
    familyCommon: 'Carrot',
    planting: 'Direct-sow fresh seed every year (old seed rarely sprouts) into soil loosened 15" deep. Slow to emerge — keep the surface constantly damp for up to 3 weeks.',
    care: 'Thin to 3–4" apart once true leaves appear and keep weed-free while tops are small. Light feeder; skip fresh manure so roots grow straight.',
    ailments: [
      {
        name: 'Parsnip canker',
        signs: 'Orange-brown or black sunken patches rotting the root shoulder',
        treatment: 'Hill mulch or soil over exposed crowns, avoid damaging roots while weeding, and rotate out of Apiaceae for 2+ years.',
      },
      {
        name: 'Carrot rust fly',
        signs: 'Rust-red tunnels boring through lower roots',
        treatment: 'Cover rows with fine insect mesh early and avoid bruising foliage during daytime thinning.',
      },
      {
        name: 'Sap skin irritation',
        signs: 'Blistering rash on gardeners’ skin after touching wet foliage in bright sun',
        treatment: 'Wear gloves and long sleeves when weeding or harvesting parsnips on sunny days.',
      },
    ],
    harvest: 'Wait until after 2–3 hard frosts — cold converts starch into rich nutty sugar — or mulch and dig all winter. Loosen deeply with a fork before lifting.',
  },
  fennel: {
    botanical: 'Foeniculum vulgare',
    familyCommon: 'Carrot',
    planting: 'Give bulb fennel its own bed corner since its roots stunt many neighbors. Direct-sow or gently transplant in late summer for a fall crop — spring sowings bolt easily in heat.',
    care: 'Keep evenly moist and mound a little soil or compost around the developing bulb base to keep it white, plump, and tender.',
    ailments: [
      {
        name: 'Premature bolting',
        signs: 'Narrow stalk shooting straight up to flower without swelling a bulb',
        treatment: 'Sow in late summer for cool autumn bulbing, keep soil evenly damp, and avoid disturbing roots at transplant.',
      },
      {
        name: 'Aphids & swallowtail caterpillars',
        signs: 'Sticky clusters on fronds or striped caterpillars nibbling tops',
        treatment: 'Blast aphids off with water; relocate caterpillars to a spare stalk if you want butterflies.',
      },
    ],
    harvest: 'Slice bulbs at soil level once 3" wide and firm, before a tall flower stalk shoots up. Fronds and pollen are fragrant herbs too; store bulbs crisp in the fridge.',
  },
  asparagus: {
    botanical: 'Asparagus officinalis',
    familyCommon: 'Asparagus',
    planting: 'Plant 1-year crowns in a 6" trench in early spring, spreading roots like spokes and covering gradually as spears rise. Permanent perennial — place on the north edge where 5 ft ferns won’t shade annuals.',
    care: 'Top-dress with 2" of compost each spring and keep beds strictly weed-free. Let all ferns grow undisturbed after harvest to recharge roots, and cut dead brown ferns down in late winter.',
    ailments: [
      {
        name: 'Asparagus beetles',
        signs: 'Spotted blue-black or orange beetles, dark upright eggs on spears, and chewed ferns',
        treatment: 'Hand-pick adults into soapy water, cut and remove all winter fern litter where beetles shelter, or spray spinosad after harvest ends.',
      },
      {
        name: 'Asparagus rust',
        signs: 'Orange-red dusty pustules along summer ferns turning black by fall',
        treatment: 'Plant rust-resistant varieties, give wide airflow, water at soil level, and remove dead ferns cleanly in winter.',
      },
      {
        name: 'Crown rot (Fusarium)',
        signs: 'Yellowed stunted ferns and weak spindly spears over successive seasons',
        treatment: 'Ensure sharp drainage, avoid over-harvesting young beds, and keep soil pH near 6.8–7.2.',
      },
    ],
    harvest: 'Skip year 1, pick lightly for 2 weeks in year 2, then harvest pencil-thick 6–8" spears for 6–8 weeks each spring. Snap or cut right at soil level while tips are tight.',
  },
  pumpkin: {
    botanical: 'Cucurbita pepo / maxima',
    familyCommon: 'Cucurbit',
    planting: 'Direct-sow or transplant gently in warm soil on a bed corner (3×3 ft spot), letting massive 10–15 ft vines run out onto grass or pathways.',
    care: 'Rich compost, deep mulch, and steady morning watering at the root crown fuel big fruit. Slip a flat board or straw under ripening pumpkins to keep bottoms clean.',
    ailments: [
      {
        name: 'Squash vine borer',
        signs: 'Yellow frass at the lower stem and sudden wilting of long runners',
        treatment: 'Wrap main stem bases early, bury vine nodes along the ground to root extra stems, or extract grubs from slit stems.',
      },
      {
        name: 'Powdery mildew',
        signs: 'Chalky white dust blanketing big leaves in late summer',
        treatment: 'Water soil in the morning, space vines cleanly, and apply potassium bicarbonate or sulfur spray at first white spots.',
      },
      {
        name: 'Squash bugs',
        signs: 'Bronze egg rows under leaves and gray bugs congregating around developing fruit',
        treatment: 'Scrape eggs off with tape weekly and trap adults under boards overnight.',
      },
    ],
    harvest: 'Cut with 3–4" of tough handle once rinds turn deep color and resist a thumbnail press, before hard frost. Cure 10 days warm and dry; pie pumpkins store for months at 55°F.',
  },
  watermelon: {
    botanical: 'Citrullus lanatus',
    familyCommon: 'Cucurbit',
    planting: 'Sow or gently transplant into hot soil (75°F+) with full sun. Let sprawling vines run out of the bed, or grow small icebox types on a strong trellis with cloth slings.',
    care: 'Feed with compost at planting and again as vines run; water deeply through fruit sizing, then reduce watering slightly as melons ripen for sweeter flesh.',
    ailments: [
      {
        name: 'Anthracnose & gummy stem blight',
        signs: 'Dark angular leaf spots, sunken rind lesions, or amber ooze on cracked stems',
        treatment: 'Water at soil level only, mulch to prevent soil splash, rotate cucurbits for 2+ years, and spray copper early if spreading.',
      },
      {
        name: 'Cucumber beetles & aphids',
        signs: 'Chewed seedlings, stippled flowers, or curled sticky vine tips',
        treatment: 'Cover young vines with fine mesh until flowering, then blast aphids off with water or soap.',
      },
      {
        name: 'Blossom-end rot / splitting',
        signs: 'Sunken black blossom ends or split melons after heavy watering',
        treatment: 'Keep moisture steady during fruit fill, then ease back gently as melons approach ripeness.',
      },
    ],
    harvest: 'Three ripeness cues together: the curlicue tendril nearest the stem dries brown, the underside ground spot turns creamy yellow, and skin loses its glossy shine. Cut with pruners.',
  },
  rosemary: {
    botanical: 'Salvia rosmarinus',
    familyCommon: 'Mint',
    planting: 'Start from nursery plants or cuttings (seed is very slow and erratic). Give full sun and gritty, fast-draining soil; pot it up if winters dip below 15–20°F.',
    care: 'Light feeder that thrives on the dry side — overwatering kills rosemary faster than drought. Prune lightly in spring and summer to keep growth bushy, never cutting into bare old wood.',
    ailments: [
      {
        name: 'Root rot',
        signs: 'Needles turning dull gray-brown and brittle while soil stays damp',
        treatment: 'Plant in gritty fast-draining mix, let soil dry slightly between waterings, and never let pots sit in saucers of water.',
      },
      {
        name: 'Powdery mildew',
        signs: 'White dusty coating on inner needles in humid or indoor winter air',
        treatment: 'Give bright sun and moving air, thin dense inner twigs, and spray potassium bicarbonate or neem oil.',
      },
      {
        name: 'Spittlebugs & spider mites',
        signs: 'Froth blobs on stems (spittlebugs) or pale webbed tips indoors',
        treatment: 'Rinse spittlebugs away with a hose; mist indoor winter plants or use insecticidal soap for mites.',
      },
    ],
    harvest: 'Snip tender green shoot tips year-round as needed; flavor stays strong even through cool months. Keeps over a week wrapped in a damp towel in the fridge.',
  },
  oregano: {
    botanical: 'Origanum vulgare',
    familyCommon: 'Mint',
    planting: 'Press tiny seed onto the surface (needs light) or set nursery starts in full sun. Hardy perennial that spreads gently into a neat 1½ ft mound.',
    care: 'Prefers lean, well-drained soil and moderate watering — rich soil dilutes its essential oils. Shear back by half after flowering to flush fresh, flavorful leaves.',
    ailments: [
      {
        name: 'Root rot',
        signs: 'Yellowing, blackening lower stems in soggy soil',
        treatment: 'Ensure crisp drainage, let surface soil dry between waterings, and avoid heavy mulch piled on the crown.',
      },
      {
        name: 'Aphids & spider mites',
        signs: 'Sticky shoot tips or faint yellow speckling during dry heat',
        treatment: 'Blast off with a sharp stream of water or shear the clump back to regrow clean shoots.',
      },
    ],
    harvest: 'Cut-and-come-again: snip stems once 4–6" tall, with peak pungency right before flower buds open. Greek oregano dries with even stronger aroma than fresh.',
  },
  lavender: {
    botanical: 'Lavandula angustifolia',
    familyCommon: 'Mint',
    planting: 'Start from nursery plants in full sun and gravelly, alkaline-leaning, sharply drained soil — wet roots or stagnant humidity rot crowns quickly.',
    care: 'Skip rich fertilizer and heavy wood mulch (gravel or bare airy soil around the crown works best). Trim back flower stems and an inch of green foliage after bloom to avoid woody sprawl.',
    ailments: [
      {
        name: 'Crown & root rot',
        signs: 'Sudden wilting and blackened woody stems in humid or clay beds',
        treatment: 'Plant on a raised gravelly mound, keep pH 6.5–8.0, use stone mulch instead of damp wood chips, and water sparingly.',
      },
      {
        name: 'Shab (Phomopsis) blight',
        signs: 'Individual young shoots yellowing, drooping, and dying back after wet weather',
        treatment: 'Prune dead shoots cleanly down to healthy green wood with sanitized shears and improve airflow.',
      },
    ],
    harvest: 'Cut flower spikes in morning when about half the buds have opened for strongest fragrance; hang small bundles upside down in dry shade to dry.',
  },
  bay: {
    botanical: 'Laurus nobilis',
    familyCommon: 'Laurel',
    planting: 'Buy a rooted nursery start and grow in well-drained potting mix or a sheltered sunny spot — easiest in a container you can bring indoors below ~20°F.',
    care: 'Slow grower that prefers drying slightly between deep waterings and a single light compost or organic feeding each spring. Prune lightly in spring to shape.',
    ailments: [
      {
        name: 'Scale insects & sooty mold',
        signs: 'Hard brown bumps along stems/midribs, sticky leaves, and black powdery film',
        treatment: 'Scrape scales off with a cotton swab dipped in rubbing alcohol and follow with horticultural oil or insecticidal soap.',
      },
      {
        name: 'Bay sucker (psyllids)',
        signs: 'Thickened, curled, pale-edged leaf margins on fresh spring flushes',
        treatment: 'Pinch off distorted young leaves promptly and spray emerging tips with insecticidal soap.',
      },
      {
        name: 'Root rot',
        signs: 'Dull dropping leaves when container mix stays constantly wet',
        treatment: 'Use fast-draining potting mix, empty drain saucers, and let the top 2" dry between waterings.',
      },
    ],
    harvest: 'Pick mature leathery leaves anytime year-round. Fresh leaves are bright and subtle; air-dried leaves develop the classic deep flavor for soups and stews.',
  },
  cowpea: {
    botanical: 'Vigna unguiculata',
    familyCommon: 'Legume',
    planting: 'Direct-sow into warm soil (65°F+) once summer heat arrives — thrives through hot, humid spells that stall regular snap beans.',
    care: 'Fixes its own nitrogen and handles lean soil and dry spells remarkably well. Avoid rich nitrogen fertilizer, which grows lush vines with sparse pods.',
    ailments: [
      {
        name: 'Cowpea curculio & stink bugs',
        signs: 'Tiny dark puncture stings on pods and scarred or wormy peas inside',
        treatment: 'Hand-pick bugs into soapy water early in the morning, harvest pods promptly, and rotate beds for 2 years.',
      },
      {
        name: 'Cowpea aphids',
        signs: 'Shiny black clusters crowding tender shoot tips and flower stems',
        treatment: 'Blast off firmly with water or spray insecticidal soap before populations build.',
      },
      {
        name: 'Powdery mildew',
        signs: 'White dusty film on older leaves late in the season',
        treatment: 'Space cleanly for airflow and water at the base; rarely hurts mature yields.',
      },
    ],
    harvest: 'Pick snaps young and tender, green-shelled peas when pods plump and blush/yellow (60–70 days), or let pods rattle dry on the plant for pantry storage.',
  },
  'yardlong-bean': {
    botanical: 'Vigna unguiculata subsp. sesquipedalis',
    familyCommon: 'Legume',
    planting: 'Direct-sow into hot soil (65°F+) along a tall 7–8 ft trellis on the north edge of the bed. Loves summer heat that stalls ordinary pole beans.',
    care: 'Fixes its own nitrogen; water evenly once flowering starts and skip heavy fertilizer. Ants visiting extrafloral nectar glands on the buds are normal and harmless.',
    ailments: [
      {
        name: 'Black bean / cowpea aphids',
        signs: 'Dense dark clusters coating tender vine tips and flower stalks',
        treatment: 'Blast off with a crisp water jet or spray insecticidal soap on tips in the evening.',
      },
      {
        name: 'Leaf-footed & stink bugs',
        signs: 'Brown or green shield bugs leaving knotted, sunken spots on long pods',
        treatment: 'Knock adults into soapy water in the cool morning and clear weedy bed edges.',
      },
    ],
    harvest: 'Continuous harvest for 2 months: pick hanging pods every 2–3 days at 12–18" long while pencil-thin and supple, before seeds bulge and pods turn puffy.',
  },
  'malabar-spinach': {
    botanical: 'Basella alba / rubra',
    familyCommon: 'Malabar spinach',
    planting: 'Nick or soak hard seeds overnight and keep warm (70°F+). Wait until nights stay above 60°F to set out beside a sturdy 6 ft trellis — thrives in peak summer heat without bolting.',
    care: 'Keep evenly watered and feed lightly with compost once vines climb. Pinch vine tips frequently to keep growth bushy and full of tender shoots.',
    ailments: [
      {
        name: 'Cercospora leaf spot',
        signs: 'Small round tan spots with dark red-purple rims in crowded humid spots',
        treatment: 'Trellis thinly for airflow, water soil only, and snip off spotted older leaves.',
      },
      {
        name: 'Root-knot nematodes / slugs',
        signs: 'Stunted wilting vines in sandy soil or chewed tender lower leaves',
        treatment: 'Build organic matter with compost and interplant French marigolds; clear damp mulch around stems for slugs.',
      },
    ],
    harvest: 'Cut-and-come-again all summer: snip succulent leaves and tender 4–6" stem tips regularly. Mild, slightly mucilaginous texture — great raw in salads or wilted into stir-fries and soups.',
  },
  amaranth: {
    botanical: 'Amaranthus tricolor',
    familyCommon: 'Amaranth',
    planting: 'Barely cover tiny seeds in warm soil (70°F+); sprouts fast and laughs at summer heat and dry spells. Sow every 3 weeks for tender leaves.',
    care: 'Light compost at planting and moderate watering are plenty. Pinch early flower spikes to extend leafy harvests, or let one stalk go to seed for next year.',
    ailments: [
      {
        name: 'Flea beetles',
        signs: 'Tiny shot-holes peppering emerging seedlings',
        treatment: 'Cover newly sown squares with lightweight mesh for the first 2–3 weeks until plants outgrow feeding.',
      },
      {
        name: 'Webworms & leaf-rolling caterpillars',
        signs: 'Silken webbed leaves folded around small green caterpillars',
        treatment: 'Pinch off rolled leaves or hand-pick caterpillars; spray organic Bt if widespread.',
      },
    ],
    harvest: 'Cut-and-come-again: shear young shoots at 6–8" tall leaving 2" of stem to regrow, or pick tender tips weekly. Mild earthy green — steam or stir-fry like spinach.',
  },
  fava: {
    botanical: 'Vicia faba',
    familyCommon: 'Legume',
    planting: 'Direct-sow in very cool late-winter soil (50°F) so pods fill before warm weather arrives; in mild winters (zone 8+) a fall sowing also overwinters.',
    care: 'Fixes its own nitrogen; run twine around upright 4 ft stalks to keep them from lodging in wind. Pinch off the soft top 2" once lower pods form — that removes the favorite feeding site of black aphids.',
    ailments: [
      {
        name: 'Black bean aphids',
        signs: 'Dense black clusters packing the soft top 2–3" of stems',
        treatment: 'Pinch out and compost/eat the tender stem tips once lower pods set, and blast stragglers with water or insecticidal soap.',
      },
      {
        name: 'Chocolate spot',
        signs: 'Small reddish-brown spots coalescing into blackened leaves in wet spring weather',
        treatment: 'Give wide spacing for airflow, avoid over-fertilizing, water at soil level, and rotate legumes.',
      },
      {
        name: 'Heat blossom drop',
        signs: 'Flowers drying and dropping without setting pods once temperatures top 75–80°F',
        treatment: 'Sow early enough that pods form during cool spring weeks.',
      },
    ],
    harvest: 'Pick pods once plump and glossy green with beans clearly felt inside; double-shell large beans (blanch 1 minute and slip off tough outer skins) for buttery sweet flavor.',
  },
  edamame: {
    botanical: 'Glycine max',
    familyCommon: 'Legume',
    planting: 'Direct-sow into warm soil (60°F+) without pre-soaking seeds (wet seeds crack easily). Because pods ripen in one concentrated flush, sow a fresh patch every 2 weeks.',
    care: 'Fixes nitrogen; keep evenly moist during flowering and pod fill so beans plump cleanly. No staking needed on compact 2 ft bush plants.',
    ailments: [
      {
        name: 'Rabbits & deer browsing',
        signs: 'Cleanly clipped young seedlings right after emergence',
        treatment: 'Cover squares with low chicken wire or netting until plants reach 8–10" tall.',
      },
      {
        name: 'Mexican bean beetles & stink bugs',
        signs: 'Lacy skeletonized foliage or flat shriveled beans inside speckled pods',
        treatment: 'Hand-pick adults and yellow egg clusters into soapy water; apply neem or spinosad if heavy.',
      },
      {
        name: 'Downy mildew',
        signs: 'Pale green-yellow spots on upper leaves with grayish fuzz underneath',
        treatment: 'Water soil only in the morning, space cleanly, and rotate legumes every 2 years.',
      },
    ],
    harvest: 'Harvest when fuzzy green pods are plump and 80–90% filled, right before pods start yellowing. Boil or steam whole pods 5 minutes in salted water and pop beans straight out.',
  },
  butternut: {
    botanical: 'Cucurbita moschata',
    familyCommon: 'Cucurbit',
    planting: 'Direct-sow or gently transplant in warm soil (70°F+) on a bed corner and train vines out of the bed. Solid stems resist squash vine borer far better than C. pepo squash.',
    care: 'Enrich soil with compost, mulch heavily, and water at the base in the morning. Keep fruit off wet soil with straw or a flat tile.',
    ailments: [
      {
        name: 'Squash bugs',
        signs: 'Rows of shiny bronze eggs under leaves and gray bugs sucking sap from stems',
        treatment: 'Lift eggs off with tape weekly, trap adults under boards overnight, and spray young gray nymphs with insecticidal soap.',
      },
      {
        name: 'Powdery mildew',
        signs: 'White dusty patches creeping over older leaves in late summer',
        treatment: 'Keep vines open for airflow, water at soil level, and spray potassium bicarbonate or sulfur early.',
      },
      {
        name: 'Pickleworm / rind rot',
        signs: 'Small bore holes with wet frass in fruit or soft bottom spots on wet soil',
        treatment: 'Rest fruit on straw or flat tiles and harvest mature tan squash promptly before frost.',
      },
    ],
    harvest: 'Cut with 2" of stem once rinds turn deep tan, resist a fingernail, and stems dry corky before frost. Cure 10 days warm and airy — flavor sweetens markedly over months of cool storage.',
  },
  'yellow-squash': {
    botanical: 'Cucurbita pepo',
    familyCommon: 'Cucurbit',
    planting: 'Sow in warm soil (70°F+) or transplant carefully in peat pots, giving each bush plant a 2×2 ft spot. Re-sow a second wave midsummer if borers hit early plantings.',
    care: 'Heavy feeder: work in compost, mulch deeply, and water steadily at soil level. Hand-pollinate early morning blossoms if initial fruit drops small.',
    ailments: [
      {
        name: 'Squash vine borer',
        signs: 'Moist yellow sawdust at the stem base and sudden daytime collapse',
        treatment: 'Wrap base stems in foil or cover until flowering; slit stems to remove grubs and mound soil, or start a second midsummer sowing.',
      },
      {
        name: 'Squash bugs',
        signs: 'Bronze egg clusters on leaf undersides and speckled wilting leaves',
        treatment: 'Tape-lift eggs every few days and hand-pick adults hiding beneath leaves or boards.',
      },
      {
        name: 'Powdery mildew & blossom drop',
        signs: 'White dusty leaf film or tiny fruit yellowing and shriveling at the tip',
        treatment: 'Prune crowded old leaves and spray potassium bicarbonate for mildew; hand-pollinate female blooms if fruit shrivels small.',
      },
    ],
    harvest: 'Cut every 1–2 days while tender and small — 4–6" for crookneck/straightneck, 3–4" across for pattypan — before skins harden and seeds enlarge.',
  },
  mizuna: {
    botanical: 'Brassica rapa var. nipposinica',
    familyCommon: 'Brassica',
    planting: 'Direct-sow thinly in cool spring or fall soil; thrives in partial shade and shrugs off hard frosts (often overwintering in mild climates).',
    care: 'Keep evenly moist for mild, crisp leaves; heat and long spring days make it bolt quickly. Minimal fertilizer needed beyond bed compost.',
    ailments: [
      {
        name: 'Flea beetles',
        signs: 'Tiny pinholes riddling feathery leaves right after sprouting',
        treatment: 'Cover squares immediately after sowing with fine insect mesh sealed at the edges.',
      },
      {
        name: 'Cabbage worms & aphids',
        signs: 'Chewed notched foliage or soft green clusters inside leaf crowns',
        treatment: 'Keep covered with mesh, spray organic Bt for caterpillars, or rinse aphids off with water.',
      },
    ],
    harvest: 'Cut-and-come-again from just 3 weeks: snip feathery outer leaves at 4–6" tall, leaving the crown to flush repeatedly. Mild mustard zip great raw or tossed into hot soup.',
  },
  daikon: {
    botanical: 'Raphanus sativus var. longipinnatus',
    familyCommon: 'Brassica',
    planting: 'Direct-sow in late summer for fall — spring sowings bolt fast in warming weather. Loosen soil 12–18" deep so long taproots grow straight.',
    care: 'Thin promptly to 4–6" apart and keep evenly watered so roots stay crisp instead of pithy or cracked. Deep taproots also naturally loosen heavy soil.',
    ailments: [
      {
        name: 'Flea beetles',
        signs: 'Shot-hole stippling slowing down newly sprouted seedlings',
        treatment: 'Cover rows right after sowing with lightweight insect mesh.',
      },
      {
        name: 'Cabbage root maggot',
        signs: 'Rusty surface grooves and tunnels through white roots',
        treatment: 'Keep fine mesh pinned tightly over emerging rows and rotate brassicas for 3 years.',
      },
      {
        name: 'Cracking & spring bolting',
        signs: 'Split roots or premature flower stalks',
        treatment: 'Grow primarily as a fall crop and water evenly without sudden soakings after drought.',
      },
    ],
    harvest: 'Pull when shoulders reach 2–3" wide and roots are 8–14" long, before hard freezes split them. Trim greens right away; roots stay crisp and juicy in the fridge for weeks.',
  },
  'napa-cabbage': {
    botanical: 'Brassica rapa subsp. pekinensis',
    familyCommon: 'Brassica',
    planting: 'Best grown as a fall crop — spring plantings bolt quickly in heat. Direct-sow or set young transplants gently in late summer once extremes ease.',
    care: 'Heavy feeder and moisture lover: enrich with compost, water steadily, and side-dress once 3 weeks in so barrel-shaped heads fill tight and sweet.',
    ailments: [
      {
        name: 'Cabbage worms & flea beetles',
        signs: 'Holes chewed into tender crinkled leaves and frass inside the head',
        treatment: 'Cover with fine insect mesh from day one or spray organic Bt before heads tighten.',
      },
      {
        name: 'Tipburn & soft rot',
        signs: 'Browned inner leaf margins or foul-smelling mushy rot at the crown',
        treatment: 'Keep soil moisture steady (avoid dry spells), ensure crisp drainage, and avoid bruising outer leaves.',
      },
      {
        name: 'Slugs',
        signs: 'Ragged holes and slime tucked between moist outer wrapper leaves',
        treatment: 'Water in the morning, keep surrounding mulch tidy, and use iron phosphate bait.',
      },
    ],
    harvest: 'Cut the single head at soil level when firm and full, about 10–12" tall; withstands light frosts that improve sweetness. Keeps for several weeks wrapped in the fridge.',
  },
  'ground-cherry': {
    botanical: 'Physalis pruinosa',
    familyCommon: 'Nightshade',
    planting: 'Start indoors with bottom heat and transplant after frost; unlike tomatillo, a single plant is self-fertile. Give sprawling 2×2 ft bushes clean straw mulch underneath.',
    care: 'Easy, low-fuss nightshade: moderate water and ordinary composted bed soil are plenty (excess fertilizer pushes leaves over fruit). Drops ripe fruit freely and often self-sows next spring.',
    ailments: [
      {
        name: 'Flea beetles & three-lined potato beetles',
        signs: 'Pinholes on young starts or dark slimy larvae chewing mature leaves',
        treatment: 'Mesh young starts briefly; hand-pick striped beetles and larvae into soapy water if they appear.',
      },
      {
        name: 'Whiteflies & fruit drop rot',
        signs: 'Tiny white flies under leaves or moldy fallen husks on damp mud',
        treatment: 'Mulch heavily with dry straw so fallen husks stay clean, gather daily, and spray insecticidal soap if whiteflies build.',
      },
    ],
    harvest: 'Wait for papery husks to dry tan and drop naturally onto the mulch — green fruit is unripe. Gather golden-orange berries daily; they keep for weeks at room temperature inside their husks.',
  },
  'bitter-melon': {
    botanical: 'Momordica charantia',
    familyCommon: 'Cucurbit',
    planting: 'Nick or soak thick seeds overnight and germinate warm (75°F+). Set out in full sun and hot soil beside a sturdy 6 ft trellis — thrives in peak midsummer heat.',
    care: 'Keep roots mulched and evenly watered through hot spells; feed every 3–4 weeks once vines climb and flower. Train runners up the trellis for straight fruit.',
    ailments: [
      {
        name: 'Melon fruit fly & pickleworm',
        signs: 'Small sting marks, oozing sap, and soft rot inside developing gourds',
        treatment: 'Slip breathable organza or paper bags over baby fruits right after blossoms fade, and trash any infested fruit.',
      },
      {
        name: 'Downy & powdery mildew',
        signs: 'Yellow blocky spots or white powder on crowded inner trellis leaves',
        treatment: 'Keep vines pruned cleanly on the trellis, water at the base, and spray potassium bicarbonate or copper early.',
      },
    ],
    harvest: 'Cut while fruit is firm, glossy bright green, and bumpy (6–8" long) before it turns yellow-orange and splits to show red seeds. Scrape out pith and salt slices briefly to tame bitterness.',
  },
  'sour-gherkin': {
    botanical: 'Melothria scabra',
    familyCommon: 'Cucurbit',
    planting: 'Seed starts slowly (2–3 weeks in warm soil) and vines look delicate at first — then take off rapidly up a 6 ft trellis once heat arrives.',
    care: 'Far more heat- and drought-tolerant than standard cucumbers; water moderately and skip heavy feeding. Once established, vines keep bearing right up to frost.',
    ailments: [
      {
        name: 'Damping off (seedlings)',
        signs: 'Thin slow-growing sprouts collapsing in soggy cool potting mix',
        treatment: 'Keep seed-starting mix warm (75–85°F) and lightly moist rather than wet.',
      },
      {
        name: 'Cucumber beetles & spider mites',
        signs: 'Nibbled leaves or dusty stippling in prolonged summer drought',
        treatment: 'Hand-pick beetles and rinse undersides firmly with water — mature vines usually shrug off minor feeding.',
      },
    ],
    harvest: 'Pick every 2–3 days at grape size (~1" long) while firm and crunchy — oversized fruit turns tough and seedy. Crisp cucumber taste with a bright lime-like tang; great raw or quick-pickled.',
  },
  'garden-huckleberry': {
    botanical: 'Solanum scabrum',
    familyCommon: 'Nightshade',
    planting: 'Start indoors with bottom heat and transplant after frost, giving bushy 3 ft plants a 2×2 ft spot in full sun.',
    care: 'Very heat-tolerant and productive with moderate watering and compost at planting. Stake if heavy berry clusters lean branches in wind.',
    ailments: [
      {
        name: 'Flea beetles',
        signs: 'Small shot-holes across tender young transplant leaves',
        treatment: 'Cover newly set starts with fine insect mesh for 2–3 weeks until stems thicken.',
      },
      {
        name: 'Spider mites & aphids',
        signs: 'Fine bronzed speckling in hot drought or sticky young shoot tips',
        treatment: 'Blast leaf undersides with water or apply insecticidal soap in the evening.',
      },
    ],
    harvest: 'Pick ONLY fully ripe, dull-to-glossy jet-black, soft berries — unripe green berries are toxic. Cook with sugar and lemon for pies or jam (raw fruit is bland).',
  },
};

/** Look up the growing guide for a built-in plant or plant ID; returns undefined for custom/unknown crops. */
export function getPlantGuide(plantOrId: PlantType | string | null | undefined): PlantGuide | undefined {
  if (!plantOrId) return undefined;
  const id = typeof plantOrId === 'string' ? plantOrId : plantOrId.id;
  return Object.hasOwn(PLANT_GUIDES, id) ? PLANT_GUIDES[id] : undefined;
}

const FEEDER_LABEL: Record<PlantType['feeder'], string> = {
  heavy: 'heavy feeder',
  medium: 'medium feeder',
  light: 'light feeder',
  fixer: 'nitrogen fixer',
};

const FROST_LABEL: Record<PlantType['frost'], string> = {
  tender: 'frost-tender',
  'half-hardy': 'half-hardy',
  hardy: 'frost-hardy',
};

/** Format height like `5 ft` or `0.8 ft` → `10"` cleanly. */
function heightText(ft: number): string {
  if (ft < 1) return `${Math.round(ft * 12)}" tall`;
  const rounded = Math.round(ft * 2) / 2;
  return `${rounded} ft tall`;
}

/**
 * Compact factual summary derived from `PlantType` so guide views never duplicate or drift from
 * structured crop metadata.
 */
export function plantGuideFacts(plant: PlantType, opts: { hideSun?: boolean } = {}): string[] {
  const out: string[] = [];
  out.push(plant.perennial ? 'perennial' : `${plant.season}-season`);
  out.push(FROST_LABEL[plant.frost]);
  if (!opts.hideSun) {
    out.push(plant.minSunHours === plant.idealSunHours ? `${plant.minSunHours}h sun` : `${plant.minSunHours}–${plant.idealSunHours}h sun`);
  }
  out.push(FEEDER_LABEL[plant.feeder]);
  out.push(`pH ${plant.ph[0].toFixed(1)}–${plant.ph[1].toFixed(1)}`);
  out.push(heightText(plant.heightFt));
  out.push(`${plant.rootDepthIn}" roots`);
  return out;
}

/** Rotation years for this plant's family, or undefined when rotation isn't needed (e.g. perennial herbs). */
export function rotationYearsFor(plant: PlantType): number | undefined {
  return plant.perennial ? undefined : ROTATION_YEARS[plant.family];
}

/**
 * Compact sowing/germination prefix derived from `PlantType` (`sowDepthIn` and `germ`), omitting
 * parts already displayed directly above the disclosure.
 */
export function sowingBasics(plant: PlantType, opts: { hideDepth?: boolean; hideGerm?: boolean } = {}): string {
  const g = plant.germ;
  if (!g) return '';
  const bits: string[] = [];
  if (!opts.hideDepth && !opts.hideGerm) {
    const depth = sowDepthText(plant);
    if (depth) bits.push(`Sow ${depth}`);
  }
  if (!opts.hideGerm) {
    bits.push(`${bits.length ? 'soil' : 'Soil'} ${g.soilF[0]}–${g.soilF[1]}°F (${g.days[0]}–${g.days[1]} days to sprout)`);
  }
  return bits.length ? `${bits.join(' · ')}.` : '';
}

/** Resolve companion / avoid IDs to readable plant names. */
export function plantNames(ids: string[]): string[] {
  return ids.map((id) => PLANT_BY_ID[id]?.name ?? id);
}
