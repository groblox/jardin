// On-demand horticultural growing guide for every built-in crop in Jardin's catalog.
// Written to stay concise and scannable while standing by the bed, without repeating
// schedule dates or numerical facts already derived from PlantType.
import { PLANT_BY_ID, ROTATION_YEARS, type PlantType } from './plants.ts';
import { sowDepthText } from './seedstart.ts';

export interface PlantGuide {
  /** Botanical name (Latin binomial). */
  botanical: string;
  /** Plain-English plant family group for rotation awareness. */
  familyCommon: string;
  /** Practical planting, start, and support/habit guidance. */
  planting: string;
  /** Feeding cadence, watering/mulching, and pruning/thinning tips. */
  care: string;
  /** Top 2–3 real garden pests or diseases with a calm organic fix. */
  pests: string;
  /** Visual ripeness cue, harvest habit, and brief storage or kitchen note. */
  harvest: string;
}

export const PLANT_GUIDES: Record<string, PlantGuide> = {
  tomato: {
    botanical: 'Solanum lycopersicum',
    familyCommon: 'Nightshade',
    planting: 'Set transplants deep (burying two-thirds of the stem) so extra roots form. Stake or trellis to 5 ft+ on the north side of the bed.',
    care: 'Side-dress with compost or balanced organic fertilizer when first fruit sets, then every 3–4 weeks. Mulch deeply and water at the base; pinch suckers on indeterminate vines for airflow.',
    pests: 'Hornworms (hand-pick at dusk), early blight (mulch soil, prune lowest leaves, avoid wet foliage), and blossom-end rot (keep soil moisture steady).',
    harvest: 'Pick when fully colored with a slight give at the shoulder; continuous harvest until frost. Store stem-side down on the counter — refrigeration dulls flavor.',
  },
  'cherry-tomato': {
    botanical: 'Solanum lycopersicum var. cerasiforme',
    familyCommon: 'Nightshade',
    planting: 'Bury transplants deeply in warm soil on the north edge of the bed. Give vines a sturdy 6 ft trellis or tall cage before they sprawl.',
    care: 'Feed with compost or organic tomato fertilizer once fruiting starts, then monthly. Even watering prevents splitting; prune congested inner stems to keep air moving.',
    pests: 'Hornworms (hand-pick), aphids on tender tips (blast with water), and blight in humid weather (mulch well and water at soil level).',
    harvest: 'Pick as soon as fruit turns glossy and slips easily from the stem, before heavy rain splits skins. Bears heavily for months; keep at room temperature.',
  },
  pepper: {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Wait for warm soil and nights reliably above 55°F before transplanting. A short stake or tomato ring keeps heavy-bearing branches from snapping.',
    care: 'Side-dress with compost or low-nitrogen organic fertilizer once flowers appear; excess nitrogen grows leaves at the expense of fruit. Keep evenly moist under mulch.',
    pests: 'Aphids (spray off with water or insecticidal soap), flea beetles (row cover on young starts), and sunscald (keep leafy canopy intact).',
    harvest: 'Cut with pruners rather than pulling so stems stay whole. Usable full-sized and green, or wait for full red/yellow/orange sweetness; refrigerate up to 2 weeks.',
  },
  eggplant: {
    botanical: 'Solanum melongena',
    familyCommon: 'Nightshade',
    planting: 'Transplant into thoroughly warm soil (65°F+) once nights hold near 60°F. Stake each plant early — fruit weight easily tips stems in wind.',
    care: 'Mulch with straw or compost and feed every 3–4 weeks once fruiting begins. Consistent moisture prevents bitter fruit; pinch the growing tip late in summer to ripen remaining fruit.',
    pests: 'Flea beetles (cover newly set starts with fine mesh until established), Colorado potato beetles (hand-pick larvae and adults), and spider mites (rinse undersides of leaves).',
    harvest: 'Snip stems when skins are glossy and spring back slightly to a thumb press — dull skin means overripe and seedy. Continuous harvest; best eaten within a few days.',
  },
  potato: {
    botanical: 'Solanum tuberosum',
    familyCommon: 'Nightshade',
    planting: 'Plant certified seed pieces cut-side down 4" deep in loose soil 2–3 weeks before last frost. Leave room above to hill soil or straw as shoots rise.',
    care: 'Hill 4–6" of soil or straw around stems twice as they grow so developing tubers stay dark and never turn green. Water steadily during flowering; ease off as tops yellow.',
    pests: 'Colorado potato beetles (hand-pick yellow eggs and striped beetles), blight (use certified seed, water soil only), and scab (avoid fresh manure or alkaline soil).',
    harvest: 'Dig tender new potatoes 2–3 weeks after flowering, or wait until vines die back for storage tubers. Cure 10 days in a dark, cool, airy spot; store cool and dark.',
  },
  lettuce: {
    botanical: 'Lactuca sativa',
    familyCommon: 'Daisy',
    planting: 'Press seed lightly into cool soil — it needs light to sprout and stalls above 80°F. Space evenly so heads can form without crowding.',
    care: 'Keep shallow roots evenly damp with frequent light watering; afternoon shade extends the spring window. A light side-dressing of compost mid-growth is plenty.',
    pests: 'Slugs (beer traps, iron phosphate bait, or hand-pick at night), aphids (firm water rinse), and rabbits (low fencing or netting).',
    harvest: 'Cut whole heads at the soil line once centers feel firm and before stalks lengthen or sap turns milky. Rinse, spin dry, and store crisp in the fridge for a week.',
  },
  'leaf-lettuce': {
    botanical: 'Lactuca sativa',
    familyCommon: 'Daisy',
    planting: 'Barely cover seed in cool, damp soil and sow a fresh square every 2 weeks for steady salads. Thrives in partial shade as temperatures climb.',
    care: 'Water lightly and often so leaves stay sweet instead of bitter. No heavy feeding needed beyond compost worked in before sowing.',
    pests: 'Slugs (clear damp debris, hand-pick at dusk) and aphids (rinse off with a sharp stream of water).',
    harvest: 'Cut-and-come-again: snip outer leaves at 4–6" tall or shear 1" above the crown for 2–3 flushes. Pick in the cool morning for crispest texture.',
  },
  spinach: {
    botanical: 'Spinacia oleracea',
    familyCommon: 'Amaranth',
    planting: 'Direct-sow early in cool soil (45–70°F) — seed germinates poorly in heat. Ideal for early spring and fall beds.',
    care: 'Enrich soil with compost beforehand and keep evenly moist. Bolting is triggered by long, warm days, so harvest promptly once spring warms.',
    pests: 'Leafminers (pinch off blistered leaves and use fine row cover) and downy mildew (space cleanly and water in the morning).',
    harvest: 'Cut-and-come-again: pick outer leaves once 3–4" long, or cut whole rosettes before a central flower stalk rises. Refrigerate unwashed in a breathable bag.',
  },
  kale: {
    botanical: 'Brassica oleracea var. sabellica',
    familyCommon: 'Brassica',
    planting: 'Start indoors or direct-sow into cool soil; bury leggy transplants up to the first true leaves. Fall plantings tolerate hard frosts and last into winter.',
    care: 'Feed with compost or organic nitrogen fertilizer every 4–6 weeks for lush leaves. Mulch to keep roots cool and steady moisture.',
    pests: 'Cabbage worms and loopers (cover with insect mesh or spray Bt), aphids in curled leaves (blast with water or insecticidal soap), and harlequin bugs (hand-pick).',
    harvest: 'Cut-and-come-again: snap off lower, hand-sized leaves while leaving the central growing crown intact. Flavor turns noticeably sweeter after light frosts.',
  },
  chard: {
    botanical: 'Beta vulgaris subsp. vulgaris',
    familyCommon: 'Amaranth',
    planting: 'Each seed cluster holds 2–3 seeds — thin to one strong seedling per spot once 2" tall. Tolerates both light frost and summer heat better than spinach.',
    care: 'Keep soil evenly moist and side-dress with compost once mid-season. Mulch keeps stalks tender through warm spells.',
    pests: 'Leafminers (remove affected leaves early and cover with mesh) and slugs on young seedlings (hand-pick or iron phosphate bait).',
    harvest: 'Cut-and-come-again: twist or slice outer stalks near the base once 8–12" tall, leaving inner shoots to regrow all season. Cook stems a few minutes before leaves.',
  },
  broccoli: {
    botanical: 'Brassica oleracea var. italica',
    familyCommon: 'Brassica',
    planting: 'Set sturdy 5–6 week transplants into cool soil; root-bound starts often button early into tiny heads. Give each plant a full square.',
    care: 'Heavy feeder — work in rich compost and side-dress with organic nitrogen 3 weeks after planting. Steady watering prevents hollow stems and premature bolting.',
    pests: 'Cabbage worms (fine insect mesh from day one or Bt spray), aphids hiding in florets (wash heads in salted water), and flea beetles (row cover).',
    harvest: 'Cut the central head while buds are tight and dark green, before any yellow flowers open. Leave the plant in place — side shoots keep producing for weeks.',
  },
  cabbage: {
    botanical: 'Brassica oleracea var. capitata',
    familyCommon: 'Brassica',
    planting: 'Transplant firmly into rich, cool soil; space cleanly so outer wrapper leaves can spread. Fall crops generally face fewer pests and sweeter heads.',
    care: 'Keep moisture steady — a sudden soak after a dry spell splits mature heads. Feed with compost or balanced organic fertilizer 3 weeks after setting out.',
    pests: 'Cabbage worms and loopers (insect netting or Bt), slugs under lower leaves (keep mulch tidy), and clubroot (rotate brassicas every 3 years and keep pH near 6.8).',
    harvest: 'Cut the single head at the base when it feels dense and solid to a squeeze. Stores for weeks in the crisper drawer.',
  },
  cauliflower: {
    botanical: 'Brassica oleracea var. botrytis',
    familyCommon: 'Brassica',
    planting: 'Transplant young, unstressed starts into cool weather — temperature swings or drying out stunt head formation. Fall crops are easiest in warm climates.',
    care: 'Feed generously with compost and keep soil consistently damp. When the white curd reaches 2–3" across, fold and clip outer leaves over it to blanch and keep it tender.',
    pests: 'Cabbage worms (insect mesh or Bt), aphids (soap spray before heads tighten), and flea beetles (row cover early).',
    harvest: 'Cut the single head while curds are compact, creamy white, and 6–8" wide — once buds separate into grainy ricey clusters, quality drops fast.',
  },
  carrot: {
    botanical: 'Daucus carota',
    familyCommon: 'Carrot',
    planting: 'Direct-sow only — transplants fork. Loosen bed soil 12" deep, remove stones, and keep the top half-inch continuously damp for 2–3 weeks until sprouts appear.',
    care: 'Thin seedlings to 2–3" apart by snipping tops (pulling disturbs neighbors). Avoid fresh manure or high-nitrogen fertilizer, which makes hairy, forked roots; mulch crowns so shoulders stay orange.',
    pests: 'Carrot rust fly (cover early with fine mesh and avoid bruising foliage), wireworms (rotate beds), and swallowtail caterpillars (hand-pick or share a spare top).',
    harvest: 'Brush soil from the crown to check width (½–1" across) and loosen soil with a fork before pulling. Twist off greens right away so roots stay crisp for weeks in the fridge.',
  },
  beet: {
    botanical: 'Beta vulgaris',
    familyCommon: 'Amaranth',
    planting: 'Direct-sow multigerm seed clusters and snip off extras once 2" tall so each root has room to swell. Loose, stone-free soil makes round, smooth roots.',
    care: 'Keep soil evenly moist so roots stay tender instead of woody or zoned. Light compost beforehand is enough; too much nitrogen grows huge tops and small bulbs.',
    pests: 'Leafminers (pinch blotched leaves and use mesh cover) and flea beetles on young shoots (row cover).',
    harvest: 'Pull when bulbs reach 1½–3" wide (golf- to tennis-ball size); larger roots turn fibrous. Greens are edible too — leave 1" of stem on the bulb so roots don’t bleed when cooked.',
  },
  radish: {
    botanical: 'Raphanus sativus',
    familyCommon: 'Brassica',
    planting: 'Direct-sow thinly in cool soil every 10 days for quick crisp roots. Great interplanted beside slower crops like carrots to mark rows.',
    care: 'Thin promptly to 1–2" apart and water evenly — heat or drought makes roots pithy and hot. Needs no extra fertilizer beyond ordinary bed soil.',
    pests: 'Flea beetles (light row cover) and root maggots (rotate brassicas and cover emerging rows with fine mesh).',
    harvest: 'Pull as soon as shoulders poke out around ¾–1" across (often 25 days) — waiting even a week too long turns them spongy. Trim tops to store crisp for a week.',
  },
  turnip: {
    botanical: 'Brassica rapa subsp. rapa',
    familyCommon: 'Brassica',
    planting: 'Direct-sow into cool spring or fall soil and thin to 3–4" apart so roots bulb evenly. Fall roots sweeten noticeably after light frosts.',
    care: 'Keep soil consistently moist for mild, crisp texture. Light compost before sowing is plenty.',
    pests: 'Flea beetles (row cover on seedlings), root maggots (fine mesh and crop rotation), and aphids (water spray).',
    harvest: 'Pull roots at 2–3" across for tender, mild flavor (bigger ones turn woody). You can also snip a few outer greens for cooking while the roots swell.',
  },
  onion: {
    botanical: 'Allium cepa',
    familyCommon: 'Allium',
    planting: 'Choose day-length varieties matched to your latitude (short-, intermediate-, or long-day). Plant sets or seedlings shallowly — just 1" deep so bulbs swell easily.',
    care: 'Shallow roots hate weeds and drought: keep beds weed-free, water steadily, and feed with organic nitrogen every 3 weeks until bulbs begin to swell, then stop feeding.',
    pests: 'Onion thrips (rinse foliage or use insecticidal soap) and downy mildew / rot (ensure sharp drainage and rotate alliums every 3 years).',
    harvest: 'Stop watering once half the tops flop over naturally; pull a few days later and cure 2–3 weeks in a dry, shaded, breezy spot until necks are papery dry before storing.',
  },
  scallion: {
    botanical: 'Allium fistulosum',
    familyCommon: 'Allium',
    planting: 'Direct-sow thinly in clumps or rows every 3 weeks from early spring through late summer. No bulbing day-length sensitivity to worry about.',
    care: 'Keep weeds out and soil evenly moist; hill a little compost around bases if you want longer white shanks.',
    pests: 'Onion thrips (rinse with water or insecticidal soap) — otherwise rarely bothered by pests.',
    harvest: 'Pull whole stalks at pencil thickness, or snip greens 1–2" above the soil for cut-and-come-again regrowth. Refrigerate wrapped in a damp towel.',
  },
  garlic: {
    botanical: 'Allium sativum',
    familyCommon: 'Allium',
    planting: 'Plant plump individual cloves pointed-end up, 2" deep, in fall a few weeks before ground freezes. Top with 3–4" of shredded leaves or straw mulch.',
    care: 'Feed with compost or organic nitrogen in early spring as shoots surge; keep weed-free and water steadily through spring, then taper off in late spring. Snap curly scapes off hardneck types so energy goes into the bulb.',
    pests: 'Allium leafminer (fine mesh cover during spring/fall flights) and white rot (plant certified disease-free seed garlic and rotate 3+ years).',
    harvest: 'Dig gently with a fork when the bottom 3–4 leaves brown while 5–6 upper leaves stay green — waiting too long splits wrappers. Cure 2–3 weeks in dry shade before trimming.',
  },
  leek: {
    botanical: 'Allium ampeloprasum',
    familyCommon: 'Allium',
    planting: 'Start seed early indoors; drop pencil-thin transplants into 4–6" deep dibble holes and water them in without filling the hole tight, so stems blanch naturally.',
    care: 'Mound loose soil or compost around shafts as they grow for longer tender white stems. Keep consistently moist and feed monthly with compost or fish emulsion.',
    pests: 'Onion thrips (water rinse or soap spray) and leek moth / allium leafminer (cover with fine insect mesh).',
    harvest: 'Dig with a fork once shafts are 1" or wider — hardy enough to hold in the bed well into frosts. Slice lengthwise and rinse thoroughly to flush grit between layers.',
  },
  pea: {
    botanical: 'Pisum sativum',
    familyCommon: 'Legume',
    planting: 'Direct-sow into cool soil 4–6 weeks before last frost along a 5 ft trellis or netting on the north edge of the bed. Inoculating seed helps in new beds.',
    care: 'Legume that fixes its own nitrogen — skip high-nitrogen fertilizer or you’ll get vines with few pods. Mulch lightly to keep roots cool and water steadily once blossoms appear.',
    pests: 'Powdery mildew in warm, humid weather (plant early, give good airflow), aphids (water blast), and birds eating sprouts (temporary netting).',
    harvest: 'Pick daily with two hands so vines don’t tear: snow peas flat, snap peas plump and crisp, shelling peas full before pods dull or turn waxy. Sugar turns to starch fast after picking.',
  },
  bean: {
    botanical: 'Phaseolus vulgaris',
    familyCommon: 'Legume',
    planting: 'Direct-sow into warm soil (60°F+ — cold, wet soil rots seed). Sow a new batch every 2–3 weeks for steady picking since bush types crop in a short flush.',
    care: 'Fixes its own nitrogen, so light compost before sowing is enough. Water at the base to keep leaves dry, and avoid brushing wet foliage to prevent spreading blight.',
    pests: 'Mexican bean beetles (hand-pick yellow egg clusters and spiny larvae), Japanese beetles (knock into soapy water), and bean rust (keep leaves dry and rotate beds).',
    harvest: 'Pick every 2–3 days once pods are pencil-thick and snap crisply before seeds bulge inside. Frequent picking stretches the flush; refrigerate unwashed in a breathable bag.',
  },
  'pole-bean': {
    botanical: 'Phaseolus vulgaris',
    familyCommon: 'Legume',
    planting: 'Direct-sow into warm soil (60°F+) at the base of a sturdy 7 ft trellis, teepee, or cattle panel on the north edge of the bed.',
    care: 'Guide young tendrils onto supports if needed; they twine counterclockwise on their own. Water steadily at soil level once flowering begins; little fertilizer needed.',
    pests: 'Mexican bean beetles (hand-pick eggs and larvae), aphids (water spray), and spider mites in dry heat (mist undersides of leaves).',
    harvest: 'Continuous harvest for 6–8 weeks: pick tender pods every 2–3 days before seeds swell — leaving mature pods on the vine signals the plant to stop flowering.',
  },
  cucumber: {
    botanical: 'Cucumis sativus',
    familyCommon: 'Cucurbit',
    planting: 'Direct-sow or transplant gentle biodegradable pots into warm soil beside a 5 ft trellis. Trellising saves space, straightens fruit, and improves airflow.',
    care: 'Consistent watering is the secret to sweet, non-bitter cucumbers — mulch deeply and feed every 3–4 weeks once vines run. Tuck stray runners onto the trellis.',
    pests: 'Striped cucumber beetles (cover young vines with mesh until flowering, then hand-pick; they carry bacterial wilt), powdery mildew (good airflow, water at base), and squash bugs (check leaf undersides for bronze eggs).',
    harvest: 'Cut fruit daily with pruners at ideal size (6–8" slicers, 3–4" picklers) while skins are dark green and seeds tiny. One overripe yellow cuke slows the whole vine.',
  },
  zucchini: {
    botanical: 'Cucurbita pepo',
    familyCommon: 'Cucurbit',
    planting: 'Direct-sow or transplant gently (roots dislike disturbance) in warm soil, giving each bushy plant a full 2×2 ft spot on a bed edge.',
    care: 'Heavy feeder and drinker: enrich soil with compost, mulch heavily, and water at the base in the morning. Hand-pollinate female blossoms (the ones with tiny fruit behind them) if early fruit shrivels.',
    pests: 'Squash vine borers (wrap lower stem in foil or mesh, or re-sow midsummer), squash bugs (scrape bronze eggs off undersides of leaves), and powdery mildew (prune oldest crowded leaves).',
    harvest: 'Check daily and cut at 6–8" long while skins nick easily with a fingernail — baseball-bat squash turns seedy and slows new fruit. Blossoms are delicious stuffed too.',
  },
  'winter-squash': {
    botanical: 'Cucurbita maxima / moschata',
    familyCommon: 'Cucurbit',
    planting: 'Sow in warm soil (70°F+) or transplant gently without disturbing roots. Place on a bed corner and train long vines out onto pathways or sturdy trellises.',
    care: 'Work plenty of compost into the planting spot and water deeply at soil level. Slip a tile or straw under resting fruit to keep rinds clean and rot-free.',
    pests: 'Squash vine borers (cover young plants until flowering or choose C. moschata types), squash bugs (hand-pick adults and eggs), and powdery mildew (space vines cleanly).',
    harvest: 'Cut with 2" of woody stem once rinds resist a fingernail press and stems dry brown, before hard frost. Cure 10–14 days in a warm airy spot; stores for months at 55–60°F.',
  },
  melon: {
    botanical: 'Cucumis melo',
    familyCommon: 'Cucurbit',
    planting: 'Needs hot soil (75°F+) and full sun. Grow on a strong 5 ft trellis and cradle swelling fruits in soft cloth slings tied to the frame, not the vine.',
    care: 'Feed with compost and balanced organic fertilizer through fruit set, then taper watering slightly the final week before ripening to concentrate sugars.',
    pests: 'Cucumber beetles (cover until flowering; they spread bacterial wilt), aphids (water rinse), and powdery mildew (trellis for airflow and avoid wet leaves).',
    harvest: 'Cantaloupes are ripe at "full slip" — fragrant blossom end, tan netting, and the stem separates cleanly with gentle thumb pressure. Chill after harvest.',
  },
  corn: {
    botanical: 'Zea mays',
    familyCommon: 'Grass',
    planting: 'Direct-sow into warm soil (60°F+; 65°F for supersweet types) in a square block of at least 4×4 plants — corn is wind-pollinated, and single rows give patchy ears.',
    care: 'Heavy feeder: side-dress with compost or organic nitrogen when stalks are knee-high and again as tassels emerge. Keep evenly watered during tasseling and silking.',
    pests: 'Corn earworms (apply a few drops of mineral oil or Bt to silk tips once silks start browning), raccoons (netting or motion deterrents), and smut (remove galls before they burst).',
    harvest: 'Ready ~20 days after silks appear: silks turn dark brown and dry, ear feels plump to the tip, and a pierced kernel oozes milky juice. Chill or cook promptly — sugars fade fast.',
  },
  basil: {
    botanical: 'Ocimum basilicum',
    familyCommon: 'Mint',
    planting: 'Wait until nights stay above 55°F — cold shocks basil fast. Direct-sow or transplant into warm, sunny, well-drained soil.',
    care: 'Pinch growing tips right above a leaf pair every week or two to force bushy growth, and nip out any flower buds immediately so leaves stay sweet. Water at the base.',
    pests: 'Japanese beetles (hand-pick into soapy water), slugs (clear damp mulch near stems), and downy mildew (choose resistant varieties, give airflow, water early).',
    harvest: 'Cut-and-come-again: harvest stems above a lower pair of leaves from morning growth. Stand stems in a glass of water on the counter — cold fridge air blackens leaves.',
  },
  parsley: {
    botanical: 'Petroselinum crispum',
    familyCommon: 'Carrot',
    planting: 'Seed is slow (2–4 weeks) — soak overnight in warm water before sowing. Biennial that tolerates partial shade and light frost.',
    care: 'Keep evenly moist while germinating and establishing. Light compost at planting is enough; cut out any second-year flower stalk if you want a few more weeks of leaves.',
    pests: 'Black swallowtail caterpillars (hand-pick or plant an extra square for the butterflies) — otherwise remarkably trouble-free.',
    harvest: 'Cut-and-come-again: snip outer stems near the base once plants are 6" tall, leaving the inner rosette to push fresh growth all season.',
  },
  cilantro: {
    botanical: 'Coriandrum sativum',
    familyCommon: 'Carrot',
    planting: 'Direct-sow every 2–3 weeks in cool spring and fall soil; taproots dislike transplanting. Slow-bolt varieties buy an extra couple of weeks.',
    care: 'Keep soil cool and evenly damp; partial afternoon shade slows bolting. Once plants send up feathery stalks and flowers, let a few mature for fresh green or dried coriander seed.',
    pests: 'Rarely troubled by pests; flowers actually draw helpful hoverflies and parasitic wasps to the bed.',
    harvest: 'Snip outer stems or shear 1" above the crown once 4–6" tall for 1–2 regrowths. Rinse, pat dry, and store stems upright in a jar of water in the fridge.',
  },
  dill: {
    botanical: 'Anethum graveolens',
    familyCommon: 'Carrot',
    planting: 'Direct-sow into sunny, well-drained soil — taproots resent transplanting. Re-sow every few weeks for steady feathery fronds.',
    care: 'Needs very little feeding; light support helps tall 3 ft flower heads stand in summer gusts. Self-sows gently if you leave a few seed umbels to dry.',
    pests: 'Swallowtail caterpillars (share a plant or hand-pick) and aphids (rinse with water); blooming umbels attract ladybugs and lacewings.',
    harvest: 'Snip tender fronds anytime once 8" tall for cut-and-come-again use; cut open yellow flower heads for pickling or let seeds turn tan to harvest dill seed.',
  },
  chive: {
    botanical: 'Allium schoenoprasum',
    familyCommon: 'Allium',
    planting: 'Start from seed or divide an established clump in spring. Hardy perennial that comes back earlier every spring.',
    care: 'Almost effortless — water during dry spells and divide crowded clumps every 3 years. Snip spent purple blooms before they set seed unless you want volunteers.',
    pests: 'Onion thrips occasionally (cut the clump back to 2" and let clean leaves regrow) — generally pest-free.',
    harvest: 'Cut-and-come-again: shear leaves 1–2" above the soil as needed from spring to frost. Purple blossoms are edible too with a mild onion bite.',
  },
  mint: {
    botanical: 'Mentha spicata / × piperita',
    familyCommon: 'Mint',
    planting: 'Start from nursery plants or rooted cuttings in a sunk pot with the rim 1–2" above the bed — underground runners quickly take over open beds.',
    care: 'Loves steady moisture and handles partial shade easily. Shear back by half mid-summer and trim any escaped runners before they root.',
    pests: 'Mint rust (cut affected stems to the ground and thin for airflow) and spider mites in dry spells (rinse foliage).',
    harvest: 'Cut-and-come-again: pinch stem tips anytime before flowering for peak oils. Fresh sprigs keep several days in a glass of water or dry quickly in bunches.',
  },
  thyme: {
    botanical: 'Thymus vulgaris',
    familyCommon: 'Mint',
    planting: 'Start from nursery plants or press tiny seed onto the soil surface — needs light to sprout. Demands sharp drainage; never sits happily in soggy soil.',
    care: 'Light feeder that prefers lean soil and drying slightly between waterings. Trim lightly after flowering to keep woody perennials compact and leafy.',
    pests: 'Root rot in wet, heavy soil (improve drainage and avoid overwatering) and occasional spider mites (water rinse).',
    harvest: 'Snip tender green stem tips anytime, stopping before cutting deep into bare woody stems; peak flavor is right before flowers open. Dries cleanly on the stem.',
  },
  sage: {
    botanical: 'Salvia officinalis',
    familyCommon: 'Mint',
    planting: 'Set transplants in full sun and well-drained soil; woody perennial that reaches 2 ft wide in its second year.',
    care: 'Lean soil and restrained watering keep flavor intense and prevent rot. Prune back a third of woody growth in spring once new shoots emerge.',
    pests: 'Powdery mildew and root rot in damp, stagnant air (space cleanly, avoid overhead watering, keep soil sharply drained).',
    harvest: 'Pick individual leaves or young tips lightly the first year, freely after that — best flavor before blooming. Leaves dry or freeze well in olive oil.',
  },
  strawberry: {
    botanical: 'Fragaria × ananassa',
    familyCommon: 'Rose',
    planting: 'Plant crowns in early spring with the central bud right at soil level — burying it rots the crown, leaving it high dries roots out.',
    care: 'Pinch first-year flowers on June-bearing types (or first 6 weeks on everbearers) to build strong roots. Mulch with clean straw so berries stay off wet soil; feed lightly after main harvest.',
    pests: 'Slugs (straw mulch and traps), birds (fine netting as fruit blushes), and gray mold (good airflow and morning base watering).',
    harvest: 'Pick every 1–2 days once berries are red all the way to the cap — they don’t sweeten after picking. Leave green caps on until rinsing right before eating.',
  },
  marigold: {
    botanical: 'Tagetes patula / erecta',
    familyCommon: 'Daisy',
    planting: 'Direct-sow or transplant after frost along bed borders. French marigolds stay compact (~1 ft) and tuck easily beside tomatoes and peppers.',
    care: 'Thrives in ordinary soil with moderate watering; too much fertilizer produces foliage over flowers. Deadhead faded blooms to keep color going until frost.',
    pests: 'Slugs on tender seedlings (protect early) and spider mites in hot drought (rinse leaves). French marigolds help suppress root-knot nematodes in soil.',
    harvest: 'Snip open blooms continuously for cut flowers or edible petals (mild citrus-peppery note; pull petals away from the bitter white base).',
  },
  nasturtium: {
    botanical: 'Tropaeolum majus',
    familyCommon: 'Nasturtium',
    planting: 'Direct-sow after frost — roots dislike transplanting, and nicking the hard seed coat speeds sprouting. Let trailing types spill over bed edges.',
    care: 'Thrives on neglect in lean soil; rich fertilizer gives giant leaves with almost no blooms. Water moderately during dry spells.',
    pests: 'Aphids love nasturtiums — making them a useful trap crop that draws pests away from veggies; rinse or pull heavily infested stems.',
    harvest: 'Pick young peppery leaves, bright flowers, and green seed buds ("poor man’s capers") continuously until frost. Best eaten fresh the day you pick them.',
  },
  sunflower: {
    botanical: 'Helianthus annuus',
    familyCommon: 'Daisy',
    planting: 'Direct-sow into warm soil on the north edge of the bed so tall stalks never shade shorter crops. Space closely for smaller cut blooms, wider for giant seed heads.',
    care: 'Deep taproot handles dry spells once established; stake tall single-stem types in windy spots. Minimal fertilizer needed.',
    pests: 'Squirrels and birds on ripening seed heads (tie breathable mesh or paper bags over heads once petals drop) and sunflower moths (hand-check developing centers).',
    harvest: 'For cut flowers, snip when outer petals just begin to lift. For edible seeds, cut heads once backs turn lemon-yellow and seeds feel plump, then hang dry in a breezy spot.',
  },
  jalapeno: {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Start early indoors on a heat mat and transplant only when nights stay above 55°F. A small stake keeps heavily loaded branches upright.',
    care: 'Mulch well and feed with compost or low-nitrogen organic fertilizer once fruit sets. Slight dry stress near maturity raises heat; steady moisture gives milder, plumper pods.',
    pests: 'Aphids (blast with water or insecticidal soap), flea beetles (mesh early), and blossom-end rot (consistent watering).',
    harvest: 'Cut pods at 3–4" when dark glossy green and firm — fine corky streaks ("corking") signal peak flavor, or leave on the plant to ripen sweet-hot red. Continuous harvest.',
  },
  cayenne: {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Needs warm indoor germination (75–85°F) and warm garden soil at transplant. Give each plant a short stake as long clusters weigh stems down.',
    care: 'Feed lightly with balanced organic fertilizer after fruit set and keep evenly moist under mulch. Handles summer heat better than sweet bell peppers.',
    pests: 'Aphids (water spray or soap), spider mites in dry heat (mist leaf undersides), and hornworms occasionally (hand-pick).',
    harvest: 'Snip long slender pods once fully bright red for peak heat and aroma. Continuous harvest; pods are thin-walled and air-dry effortlessly in strings or a dehydrator.',
  },
  habanero: {
    botanical: 'Capsicum chinense',
    familyCommon: 'Nightshade',
    planting: 'Slow, heat-loving pepper — start 10 weeks indoors at ~85°F and hold transplanting until nights are reliably warm (60°F+).',
    care: 'Patience pays off: flowers often drop during early heat waves and set heavily once temperatures settle. Feed monthly with compost or low-nitrogen fertilizer and mulch well.',
    pests: 'Aphids (soap spray or water jet), whiteflies (yellow sticky traps and soap), and spider mites (rinse undersides).',
    harvest: 'Wait for lantern-shaped pods to shift fully from green to bright orange/red for signature fruity heat; wear gloves when cutting and seeding. Freezes whole cleanly.',
  },
  poblano: {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Start indoors with bottom heat and transplant into warm soil once nights hold above 55°F. Tall 3 ft plants appreciate a sturdy stake or cage.',
    care: 'Mulch and keep moisture steady through flowering and pod fill; side-dress with compost or balanced organic fertilizer once fruit begins forming.',
    pests: 'Aphids (water spray or soap), pepper maggots / borers (fine mesh early or pick damaged pods), and blossom-end rot (even watering).',
    harvest: 'Cut with pruners at 4–6" long when deep glossy dark green for roasting and stuffing, or let ripen to dark red-brown to dry as sweet smoky ancho chiles.',
  },
  'banana-pepper': {
    botanical: 'Capsicum annuum',
    familyCommon: 'Nightshade',
    planting: 'Transplant into warm soil after frost once nights stay above 55°F; compact 2 ft plants still benefit from a short stake once loaded with pods.',
    care: 'Keep evenly watered under mulch and side-dress lightly once fruit sets. Heavy producer that keeps flowering whenever pods are picked promptly.',
    pests: 'Aphids (water blast or insecticidal soap), flea beetles (row cover on young starts), and sunscald (keep foliage healthy).',
    harvest: 'Snip 5–6" waxy yellow pods for classic crisp tangy flavor, or leave longer to turn sweet orange-red. Continuous harvest all summer; ideal for fresh slicing or pickling.',
  },
  tomatillo: {
    botanical: 'Physalis philadelphica',
    familyCommon: 'Nightshade',
    planting: 'Not self-fertile — always grow at least two plants for pollination. Bury transplants slightly deep and support sprawling 4 ft plants with sturdy cages.',
    care: 'Surprisingly drought-tolerant once rooted, though steady moisture keeps fruit plump. Needs less fertilizer than tomatoes; too much nitrogen causes huge bushy sprawl.',
    pests: 'Three-lined potato beetles and flea beetles (hand-pick or mesh young starts) and hornworms occasionally — generally tougher than tomatoes.',
    harvest: 'Pick when firm green fruit completely fills and begins splitting its papery husk, before it turns yellow and soft. Keeps 2–3 weeks cool and dry in the husk; rinse sticky skin before cooking.',
  },
  okra: {
    botanical: 'Abelmoschus esculentus',
    familyCommon: 'Mallow',
    planting: 'Soak hard seeds overnight and sow into hot soil (65°F+). Tall 5 ft stalks belong on the north edge of the bed where they won’t shade neighbors.',
    care: 'Thrives in blazing summer heat and modest water once rooted; mulch and side-dress lightly with compost mid-summer. Wear sleeves when tending — fine plant hairs can itch.',
    pests: 'Ants on flower buds (harmless — they sip nectar), aphids (water rinse), and stink bugs (hand-pick into soapy water).',
    harvest: 'Cut pods every 1–2 days at 3–4" long while tips snap cleanly — pods over 5" turn woody overnight. Continuous harvest until frost; refrigerate dry and cook within 3 days.',
  },
  'sweet-potato': {
    botanical: 'Ipomoea batatas',
    familyCommon: 'Morning glory',
    planting: 'Plant rooted slips 2–3 weeks after last frost in loose, warm soil (65°F+). Let vigorous vines trail out of the bed along the ground.',
    care: 'Light feeder — skip rich nitrogen or you’ll grow endless vines and skinny roots. Water steadily early on, then ease back the last 3–4 weeks before digging so roots don’t crack.',
    pests: 'Sweet potato weevils and wireworms (rotate beds and use certified slips), deer/voles (fencing or hardware cloth).',
    harvest: 'Dig gently with a fork before soil dips below 55°F or frost blackens vines; skin scuffs easily. Cure 7–10 days warm and humid (80–85°F) to turn starches sweet, then store at 55–60°F (never refrigerate).',
  },
  peanut: {
    botanical: 'Arachis hypogaea',
    familyCommon: 'Legume',
    planting: 'Shell raw unroasted seed peanuts right before sowing into warm, loose, calcium-rich soil (65°F+) 2 weeks after last frost.',
    care: 'Fixes its own nitrogen; gypsum or crushed eggshells at flowering supply calcium for full shells. Once yellow flowers drop "pegs" down into the soil, stop cultivating and mulch loosely.',
    pests: 'Squirrels and chipmunks digging fresh seed or ripe pods (cover with hardware cloth or netting) and leaf spot (water soil only).',
    harvest: 'Lift whole plants when foliage yellows and inside of test shells shows dark brown veining, before hard frost. Hang plants to dry 2–3 weeks in a warm airy spot before roasting or boiling.',
  },
  'brussels-sprouts': {
    botanical: 'Brassica oleracea var. gemmifera',
    familyCommon: 'Brassica',
    planting: 'Best timed for fall harvest so sprouts mature in crisp weather; set sturdy transplants deep in firm soil and stake tall 3 ft stalks against wind.',
    care: 'Heavy feeder needing rich compost, steady water, and a mid-season organic feeding. Pinch out the top growing tip 3–4 weeks before hard frost so every sprout sizes up evenly.',
    pests: 'Cabbage worms (insect netting or Bt), aphids tucked into sprouts (blast with water early), and harlequin bugs (hand-pick).',
    harvest: 'Twist off firm 1–1½" sprouts from the bottom of the stalk upward once tight and bright green; frost transforms them noticeably sweeter. Snip yellow leaves below harvested sprouts.',
  },
  kohlrabi: {
    botanical: 'Brassica oleracea var. gongylodes',
    familyCommon: 'Brassica',
    planting: 'Direct-sow or transplant into cool spring or fall soil; bulbs swell right above the soil line rather than underground.',
    care: 'Fast, steady watering keeps stems crisp and mild — drought or heat turns bulbs tough and woody. Side-dress once with compost halfway through growth.',
    pests: 'Cabbage worms (row cover or Bt) and flea beetles on young seedlings (fine mesh).',
    harvest: 'Slice off at soil level when the swollen stem is 2–3" wide (tennis-ball size) — larger bulbs turn fibrous. Peel the tough outer skin; tastes like crisp, sweet broccoli stem.',
  },
  'bok-choy': {
    botanical: 'Brassica rapa subsp. chinensis',
    familyCommon: 'Brassica',
    planting: 'Direct-sow or set young transplants in cool spring or fall beds; bolts quickly if chilled severely as seedlings or hit by hot long days.',
    care: 'Keep soil cool, rich, and evenly damp so petioles stay juicy and crisp. A light compost boost at planting is usually enough.',
    pests: 'Flea beetles (cover immediately with fine mesh), cabbage worms (mesh or Bt), and slugs (clear debris).',
    harvest: 'Pick outer stalks cut-and-come-again at baby size, or slice the whole rosette 1" above soil once 8–12" tall (a smaller second flush often regrows). Crisp in the fridge for a week.',
  },
  collards: {
    botanical: 'Brassica oleracea var. viridis',
    familyCommon: 'Brassica',
    planting: 'Start indoors or direct-sow into rich soil; handles summer heat better than kale and survives hard winter freezes.',
    care: 'Heavy feeder: work in generous compost and side-dress every 4–6 weeks for nonstop tender leaves. Mulch well and keep soil evenly moist.',
    pests: 'Cabbage worms and loopers (fine insect mesh or Bt spray), harlequin bugs (hand-pick adults and barrel-shaped eggs), and aphids (water spray).',
    harvest: 'Cut-and-come-again: snap off lower full-sized dark green leaves while leaving the central crown growing. Sweeter and more tender after cool autumn frosts.',
  },
  arugula: {
    botanical: 'Eruca vesicaria',
    familyCommon: 'Brassica',
    planting: 'Direct-sow thinly in cool spring or fall soil every 2 weeks; sprouts in just a few days and handles partial shade happily.',
    care: 'Keep evenly moist so flavor stays bright and nutty rather than scorching hot. Harvest promptly as warm weather arrives because long hot days trigger bolting.',
    pests: 'Flea beetles pepper leaves with tiny shotholes (cover rows with fine insect mesh from sowing).',
    harvest: 'Cut-and-come-again: snip young leaves at 3–5" tall, leaving the crown 1" high for 2–3 cuttings. White peppery flowers are edible too once it bolts.',
  },
  celery: {
    botanical: 'Apium graveolens',
    familyCommon: 'Carrot',
    planting: 'Press tiny seed onto damp mix — it needs light to sprout and takes 10+ weeks indoors. Transplant after hard frosts pass (chilling induces bolting).',
    care: 'Heavy feeder and very thirsty: enrich heavily with compost, feed liquid organic fertilizer every 2–3 weeks, mulch deeply, and never let soil dry out or stalks turn stringy and bitter.',
    pests: 'Slugs (clear hiding spots, bait), aphids (water rinse), and celery leaf tier (hand-pick or Bt).',
    harvest: 'Snap outer stalks cut-and-come-again once 8" tall for milder home-grown flavor, or cut the whole bunch at soil level. Home-grown stalks are greener and far more aromatic than store-bought.',
  },
  parsnip: {
    botanical: 'Pastinaca sativa',
    familyCommon: 'Carrot',
    planting: 'Direct-sow fresh seed every year (old seed rarely sprouts) into soil loosened 15" deep. Slow to emerge — keep the surface constantly damp for up to 3 weeks.',
    care: 'Thin to 3–4" apart once true leaves appear and keep weed-free while tops are small. Light feeder; skip fresh manure so roots grow straight.',
    pests: 'Carrot rust fly (fine mesh early) and swallowtail caterpillars (hand-pick). Wear gloves in bright sun — parsnip sap can irritate skin.',
    harvest: 'Wait until after 2–3 hard frosts — cold converts starch into rich nutty sugar — or mulch and dig all winter. Loosen deeply with a fork before lifting.',
  },
  fennel: {
    botanical: 'Foeniculum vulgare',
    familyCommon: 'Carrot',
    planting: 'Give bulb fennel its own bed corner since its roots stunt many neighbors. Direct-sow or gently transplant in late summer for a fall crop — spring sowings bolt easily in heat.',
    care: 'Keep evenly moist and mound a little soil or compost around the developing bulb base to keep it white, plump, and tender.',
    pests: 'Swallowtail caterpillars (share a frond or hand-pick) and aphids (water blast) — otherwise low-pest and loved by beneficial insects.',
    harvest: 'Slice bulbs at soil level once 3" wide and firm, before a tall flower stalk shoots up. Fronds and pollen are fragrant herbs too; store bulbs crisp in the fridge.',
  },
  asparagus: {
    botanical: 'Asparagus officinalis',
    familyCommon: 'Asparagus',
    planting: 'Plant 1-year crowns in a 6" trench in early spring, spreading roots like spokes and covering gradually as spears rise. Permanent perennial — place on the north edge where 5 ft ferns won’t shade annuals.',
    care: 'Top-dress with 2" of compost each spring and keep beds strictly weed-free. Let all ferns grow undisturbed after harvest to recharge roots, and cut dead brown ferns down in late winter.',
    pests: 'Asparagus beetles (hand-pick spotted adults and dark upright eggs, clean up winter fern litter) and rust (good airflow, water at soil level).',
    harvest: 'Skip year 1, pick lightly for 2 weeks in year 2, then harvest pencil-thick 6–8" spears for 6–8 weeks each spring. Snap or cut right at soil level while tips are tight.',
  },
  pumpkin: {
    botanical: 'Cucurbita pepo / maxima',
    familyCommon: 'Cucurbit',
    planting: 'Direct-sow or transplant gently in warm soil on a bed corner (3×3 ft spot), letting massive 10–15 ft vines run out onto grass or pathways.',
    care: 'Rich compost, deep mulch, and steady morning watering at the root crown fuel big fruit. Slip a flat board or straw under ripening pumpkins to keep bottoms clean.',
    pests: 'Squash vine borers (wrap base stems or bury vine nodes so extra roots form), squash bugs (scrape eggs off leaf undersides), and powdery mildew (good airflow).',
    harvest: 'Cut with 3–4" of tough handle once rinds turn deep color and resist a thumbnail press, before hard frost. Cure 10 days warm and dry; pie pumpkins store for months at 55°F.',
  },
  watermelon: {
    botanical: 'Citrullus lanatus',
    familyCommon: 'Cucurbit',
    planting: 'Sow or gently transplant into hot soil (75°F+) with full sun. Let sprawling vines run out of the bed, or grow small icebox types on a strong trellis with cloth slings.',
    care: 'Feed with compost at planting and again as vines run; water deeply through fruit sizing, then reduce watering slightly as melons ripen for sweeter flesh.',
    pests: 'Cucumber beetles (mesh until flowering), aphids (water rinse), and anthracnose / downy mildew (water soil only and rotate cucurbits).',
    harvest: 'Three ripeness cues together: the curlicue tendril nearest the stem dries brown, the underside ground spot turns creamy yellow, and skin loses its glossy shine. Cut with pruners.',
  },
  rosemary: {
    botanical: 'Salvia rosmarinus',
    familyCommon: 'Mint',
    planting: 'Start from nursery plants or cuttings (seed is very slow and erratic). Give full sun and gritty, fast-draining soil; pot it up if winters dip below 15–20°F.',
    care: 'Light feeder that thrives on the dry side — overwatering kills rosemary faster than drought. Prune lightly in spring and summer to keep growth bushy, never cutting into bare old wood.',
    pests: 'Root rot in soggy soil (sharp drainage) and occasional spittlebugs or powdery mildew in humid stagnant spots (rinse and improve airflow).',
    harvest: 'Snip tender green shoot tips year-round as needed; flavor stays strong even through cool months. Keeps over a week wrapped in a damp towel in the fridge.',
  },
  oregano: {
    botanical: 'Origanum vulgare',
    familyCommon: 'Mint',
    planting: 'Press tiny seed onto the surface (needs light) or set nursery starts in full sun. Hardy perennial that spreads gently into a neat 1½ ft mound.',
    care: 'Prefers lean, well-drained soil and moderate watering — rich soil dilutes its essential oils. Shear back by half after flowering to flush fresh, flavorful leaves.',
    pests: 'Aphids or spider mites occasionally (sharp water rinse) — among the most pest-resistant herbs in the garden.',
    harvest: 'Cut-and-come-again: snip stems once 4–6" tall, with peak pungency right before flower buds open. Greek oregano dries with even stronger aroma than fresh.',
  },
  lavender: {
    botanical: 'Lavandula angustifolia',
    familyCommon: 'Mint',
    planting: 'Start from nursery plants in full sun and gravelly, alkaline-leaning, sharply drained soil — wet roots or stagnant humidity rot crowns quickly.',
    care: 'Skip rich fertilizer and heavy wood mulch (gravel or bare airy soil around the crown works best). Trim back flower stems and an inch of green foliage after bloom to avoid woody sprawl.',
    pests: 'Root rot in wet clay (mound soil with grit) and spittlebugs (harmless foam; rinse off with water).',
    harvest: 'Cut flower spikes in morning when about half the buds have opened for strongest fragrance; hang small bundles upside down in dry shade to dry.',
  },
  bay: {
    botanical: 'Laurus nobilis',
    familyCommon: 'Laurel',
    planting: 'Buy a rooted nursery start and grow in well-drained potting mix or a sheltered sunny spot — easiest in a container you can bring indoors below ~20°F.',
    care: 'Slow grower that prefers drying slightly between deep waterings and a single light compost or organic feeding each spring. Prune lightly in spring to shape.',
    pests: 'Scale insects and psyllids on container plants (wipe off with rubbing alcohol or spray horticultural oil).',
    harvest: 'Pick mature leathery leaves anytime year-round. Fresh leaves are bright and subtle; air-dried leaves develop the classic deep flavor for soups and stews.',
  },
  cowpea: {
    botanical: 'Vigna unguiculata',
    familyCommon: 'Legume',
    planting: 'Direct-sow into warm soil (65°F+) once summer heat arrives — thrives through hot, humid spells that stall regular snap beans.',
    care: 'Fixes its own nitrogen and handles lean soil and dry spells remarkably well. Avoid rich nitrogen fertilizer, which grows lush vines with sparse pods.',
    pests: 'Cowpea curculio and stink bugs (hand-pick into soapy water, clean up garden litter) and aphids on young shoots (water spray).',
    harvest: 'Pick snaps young and tender, green-shelled peas when pods plump and blush/yellow (60–70 days), or let pods rattle dry on the plant for pantry storage.',
  },
  'yardlong-bean': {
    botanical: 'Vigna unguiculata subsp. sesquipedalis',
    familyCommon: 'Legume',
    planting: 'Direct-sow into hot soil (65°F+) along a tall 7–8 ft trellis on the north edge of the bed. Loves summer heat that stalls ordinary pole beans.',
    care: 'Fixes its own nitrogen; water evenly once flowering starts and skip heavy fertilizer. Ants visiting extrafloral nectar glands on the buds are normal and harmless.',
    pests: 'Aphids on tender tips (blast with water) and stink bugs (hand-pick) — noticeably tougher than common beans in hot weather.',
    harvest: 'Continuous harvest for 2 months: pick hanging pods every 2–3 days at 12–18" long while pencil-thin and supple, before seeds bulge and pods turn puffy.',
  },
  'malabar-spinach': {
    botanical: 'Basella alba / rubra',
    familyCommon: 'Malabar spinach',
    planting: 'Nick or soak hard seeds overnight and keep warm (70°F+). Wait until nights stay above 60°F to set out beside a sturdy 6 ft trellis — thrives in peak summer heat without bolting.',
    care: 'Keep evenly watered and feed lightly with compost once vines climb. Pinch vine tips frequently to keep growth bushy and full of tender shoots.',
    pests: 'Rarely bothered by insects or diseases; occasional leaf spot in crowded wet spots (trellis cleanly for airflow).',
    harvest: 'Cut-and-come-again all summer: snip succulent leaves and tender 4–6" stem tips regularly. Mild, slightly mucilaginous texture — great raw in salads or wilted into stir-fries and soups.',
  },
  amaranth: {
    botanical: 'Amaranthus tricolor',
    familyCommon: 'Amaranth',
    planting: 'Barely cover tiny seeds in warm soil (70°F+); sprouts fast and laughs at summer heat and dry spells. Sow every 3 weeks for tender leaves.',
    care: 'Light compost at planting and moderate watering are plenty. Pinch early flower spikes to extend leafy harvests, or let one stalk go to seed for next year.',
    pests: 'Flea beetles on seedlings (light mesh early) and leaf-rolling caterpillars occasionally (hand-pick).',
    harvest: 'Cut-and-come-again: shear young shoots at 6–8" tall leaving 2" of stem to regrow, or pick tender tips weekly. Mild earthy green — steam or stir-fry like spinach.',
  },
  fava: {
    botanical: 'Vicia faba',
    familyCommon: 'Legume',
    planting: 'Direct-sow in very cool late-winter soil (50°F) so pods fill before warm weather arrives; in mild winters (zone 8+) a fall sowing also overwinters.',
    care: 'Fixes its own nitrogen; run twine around upright 4 ft stalks to keep them from lodging in wind. Pinch off the soft top 2" once lower pods form — that removes the favorite feeding site of black aphids.',
    pests: 'Black bean aphids on growing tips (pinch tips once pods set, or spray with water/soap) and chocolate spot in damp weather (space cleanly).',
    harvest: 'Pick pods once plump and glossy green with beans clearly felt inside; double-shell large beans (blanch 1 minute and slip off tough outer skins) for buttery sweet flavor.',
  },
  edamame: {
    botanical: 'Glycine max',
    familyCommon: 'Legume',
    planting: 'Direct-sow into warm soil (60°F+) without pre-soaking seeds (wet seeds crack easily). Because pods ripen in one concentrated flush, sow a fresh patch every 2 weeks.',
    care: 'Fixes nitrogen; keep evenly moist during flowering and pod fill so beans plump cleanly. No staking needed on compact 2 ft bush plants.',
    pests: 'Rabbits and deer love young shoots (fencing or netting early), plus Mexican bean beetles and stink bugs (hand-pick).',
    harvest: 'Harvest when fuzzy green pods are plump and 80–90% filled, right before pods start yellowing. Boil or steam whole pods 5 minutes in salted water and pop beans straight out.',
  },
  butternut: {
    botanical: 'Cucurbita moschata',
    familyCommon: 'Cucurbit',
    planting: 'Direct-sow or gently transplant in warm soil (70°F+) on a bed corner and train vines out of the bed. Solid stems resist squash vine borer far better than C. pepo squash.',
    care: 'Enrich soil with compost, mulch heavily, and water at the base in the morning. Keep fruit off wet soil with straw or a flat tile.',
    pests: 'Squash bugs (scrape bronze egg clusters off leaf undersides) and powdery mildew late in summer (good airflow); naturally much more borer-resistant than zucchini.',
    harvest: 'Cut with 2" of stem once rinds turn deep tan, resist a fingernail, and stems dry corky before frost. Cure 10 days warm and airy — flavor sweetens markedly over months of cool storage.',
  },
  'yellow-squash': {
    botanical: 'Cucurbita pepo',
    familyCommon: 'Cucurbit',
    planting: 'Sow in warm soil (70°F+) or transplant carefully in peat pots, giving each bush plant a 2×2 ft spot. Re-sow a second wave midsummer if borers hit early plantings.',
    care: 'Heavy feeder: work in compost, mulch deeply, and water steadily at soil level. Hand-pollinate early morning blossoms if initial fruit drops small.',
    pests: 'Squash vine borers (wrap base stems or cover until flowering), squash bugs (hand-pick eggs and adults), and powdery mildew (trim crowded old leaves).',
    harvest: 'Cut every 1–2 days while tender and small — 4–6" for crookneck/straightneck, 3–4" across for pattypan — before skins harden and seeds enlarge.',
  },
  mizuna: {
    botanical: 'Brassica rapa var. nipposinica',
    familyCommon: 'Brassica',
    planting: 'Direct-sow thinly in cool spring or fall soil; thrives in partial shade and shrugs off hard frosts (often overwintering in mild climates).',
    care: 'Keep evenly moist for mild, crisp leaves; heat and long spring days make it bolt quickly. Minimal fertilizer needed beyond bed compost.',
    pests: 'Flea beetles (cover with fine insect mesh) and cabbage worms in warmer weeks (mesh or Bt).',
    harvest: 'Cut-and-come-again from just 3 weeks: snip feathery outer leaves at 4–6" tall, leaving the crown to flush repeatedly. Mild mustard zip great raw or tossed into hot soup.',
  },
  daikon: {
    botanical: 'Raphanus sativus var. longipinnatus',
    familyCommon: 'Brassica',
    planting: 'Direct-sow in late summer for fall — spring sowings bolt fast in warming weather. Loosen soil 12–18" deep so long taproots grow straight.',
    care: 'Thin promptly to 4–6" apart and keep evenly watered so roots stay crisp instead of pithy or cracked. Deep taproots also naturally loosen heavy soil.',
    pests: 'Flea beetles on seedlings (fine mesh cover) and root maggots (rotate brassicas and cover emerging rows).',
    harvest: 'Pull when shoulders reach 2–3" wide and roots are 8–14" long, before hard freezes split them. Trim greens right away; roots stay crisp and juicy in the fridge for weeks.',
  },
  'napa-cabbage': {
    botanical: 'Brassica rapa subsp. pekinensis',
    familyCommon: 'Brassica',
    planting: 'Best grown as a fall crop — spring plantings bolt quickly in heat. Direct-sow or set young transplants gently in late summer once extremes ease.',
    care: 'Heavy feeder and moisture lover: enrich with compost, water steadily, and side-dress once 3 weeks in so barrel-shaped heads fill tight and sweet.',
    pests: 'Cabbage worms and loopers (cover with fine mesh from day one or use Bt), flea beetles (mesh), and slugs under lower leaves.',
    harvest: 'Cut the single head at soil level when firm and full, about 10–12" tall; withstands light frosts that improve sweetness. Keeps for several weeks wrapped in the fridge.',
  },
  'ground-cherry': {
    botanical: 'Physalis pruinosa',
    familyCommon: 'Nightshade',
    planting: 'Start indoors with bottom heat and transplant after frost; unlike tomatillo, a single plant is self-fertile. Give sprawling 2×2 ft bushes clean straw mulch underneath.',
    care: 'Easy, low-fuss nightshade: moderate water and ordinary composted bed soil are plenty (excess fertilizer pushes leaves over fruit). Drops ripe fruit freely and often self-sows next spring.',
    pests: 'Flea beetles on young starts (temporary mesh) and occasional three-lined potato beetles (hand-pick) — otherwise very resilient.',
    harvest: 'Wait for papery husks to dry tan and drop naturally onto the mulch — green fruit is unripe. Gather golden-orange berries daily; they keep for weeks at room temperature inside their husks.',
  },
  'bitter-melon': {
    botanical: 'Momordica charantia',
    familyCommon: 'Cucurbit',
    planting: 'Nick or soak thick seeds overnight and germinate warm (75°F+). Set out in full sun and hot soil beside a sturdy 6 ft trellis — thrives in peak midsummer heat.',
    care: 'Keep roots mulched and evenly watered through hot spells; feed every 3–4 weeks once vines climb and flower. Train runners up the trellis for straight fruit.',
    pests: 'Melon fruit flies / pickleworms (bag young fruits in fine organza bags) and aphids (water rinse) — generally far tougher than regular cucumbers in tropical heat.',
    harvest: 'Cut while fruit is firm, glossy bright green, and bumpy (6–8" long) before it turns yellow-orange and splits to show red seeds. Scrape out pith and salt slices briefly to tame bitterness.',
  },
  'sour-gherkin': {
    botanical: 'Melothria scabra',
    familyCommon: 'Cucurbit',
    planting: 'Seed starts slowly (2–3 weeks in warm soil) and vines look delicate at first — then take off rapidly up a 6 ft trellis once heat arrives.',
    care: 'Far more heat- and drought-tolerant than standard cucumbers; water moderately and skip heavy feeding. Once established, vines keep bearing right up to frost.',
    pests: 'Remarkably pest- and disease-resistant; occasional cucumber beetles (hand-pick) rarely slow vigorous vines.',
    harvest: 'Pick every 2–3 days at grape size (~1" long) while firm and crunchy — oversized fruit turns tough and seedy. Crisp cucumber taste with a bright lime-like tang; great raw or quick-pickled.',
  },
  'garden-huckleberry': {
    botanical: 'Solanum scabrum',
    familyCommon: 'Nightshade',
    planting: 'Start indoors with bottom heat and transplant after frost, giving bushy 3 ft plants a 2×2 ft spot in full sun.',
    care: 'Very heat-tolerant and productive with moderate watering and compost at planting. Stake if heavy berry clusters lean branches in wind.',
    pests: 'Flea beetles on young seedlings (mesh early) and occasional spider mites in dry heat (rinse foliage) — largely trouble-free.',
    harvest: 'Pick ONLY fully ripe, dull-to-glossy jet-black, soft berries — unripe green berries are toxic. Cook with sugar and lemon for pies or jam (raw fruit is bland).',
  },
};

/** Look up the growing guide for a built-in plant or plant ID; returns undefined for custom/unknown crops. */
export function getPlantGuide(plantOrId: PlantType | string | null | undefined): PlantGuide | undefined {
  if (!plantOrId) return undefined;
  const id = typeof plantOrId === 'string' ? plantOrId : plantOrId.id;
  return PLANT_GUIDES[id];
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
