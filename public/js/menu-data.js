// Vitwar menu — transcribed from the printed menu (vitwar menu PDF, 2 pages).
// Prices in EGP. Sizes ascend S -> M -> L.
export const CATEGORIES = [
  { id: "waffles",     ar: "الوافل",              en: "Waffles",            img: "cat-waffles.png",     tag: "الأكثر طلبًا" },
  { id: "casseroles",  ar: "طواجن وافل",          en: "Waffle Casseroles",  img: "cat-casseroles.png" },
  { id: "brownies",    ar: "طواجن براونيز",       en: "Brownie Casseroles", img: "cat-brownies.png" },
  { id: "konafa",      ar: "طواجن كنافة",         en: "Konafa Casseroles",  img: "cat-konafa.png" },
  { id: "mini",        ar: "ميني بان كيك",        en: "Mini Pancake",       img: "cat-mini.png" },
  { id: "miniclassic", ar: "ميني بان كيك كلاسيك", en: "Mini Classic",       img: "cat-mini-classic.png" },
  { id: "classic",     ar: "وافل كلاسيك",         en: "Classic Waffles",    img: "cat-classic.png" },
  { id: "cheesecake",  ar: "تشيز كيك",            en: "Cheesecake",         img: "cat-cheesecake.png" },
  { id: "extras",      ar: "إضافات",              en: "Extras",             img: "cat-extras.png" },
  { id: "drinks",      ar: "مشروبات",             en: "Drinks",             img: "cat-drinks.png" }
];

const S = (p) => [{ k: "S", label: "صغير", price: p }];
const SL = (s, l) => [
  { k: "S", label: "صغير", price: s },
  { k: "L", label: "كبير", price: l }
];
const PML = (s, m, l) => [
  { k: "S", label: "صغير 8 قطع", price: s, pieces: 8 },
  { k: "M", label: "وسط 16 قطعة", price: m, pieces: 16 },
  { k: "L", label: "كبير 24 قطعة", price: l, pieces: 24 }
];

export const ITEMS = [
  // ---------- الوافل ----------
  { id: "w-lotus-nutella", cat: "waffles", ar: "لوتس آند نوتيلا", en: "Lotus & Nutella", sizes: S(95), desc: "نوتيلا · لوتس · كيندر فنجر · كيندر بوينو", tags: ["hot"], img: "it-w-lotus-nutella-studio.webp" },
  { id: "w-lotus-white", cat: "waffles", ar: "لوتس وايت", en: "Lotus White", sizes: S(95), desc: "لوتس · وايت · كيت كات", img: "it-lotus-white.webp" },
  { id: "w-banana-pb", cat: "waffles", ar: "موز وزبدة فول سوداني", en: "Banana & Peanut Butter", sizes: S(95), desc: "نوتيلا · زبدة سوداني · موز · كراميل · قرفة", img: "it-banana-pb.webp" },
  { id: "w-strawberry-white", cat: "waffles", ar: "ستر وبيري وايت", en: "Strawberry White", sizes: S(90), desc: "شيكولاتة بيضاء · فراولة", img: "it-strawberry-white.webp" },
  { id: "w-oreo-cream", cat: "waffles", ar: "أوريو كريم", en: "Oreo Cream", sizes: S(95), desc: "نوتيلا · ويبد كريم · أوريو · صوص قهوة", img: "it-oreo-cream.webp" },
  { id: "w-mango-cream", cat: "waffles", ar: "مانجو كريم", en: "Mango Cream", sizes: S(95), desc: "نوتيلا · ويبد كريم · قطع مانجو", img: "it-mango-cream.webp" },
  { id: "w-strawberry-cream", cat: "waffles", ar: "ستر وبيري كريم", en: "Strawberry Cream", sizes: S(95), desc: "نوتيلا · ويبد كريم · فراولة · شوكلت شيبس", img: "it-strawberry-cream.webp" },
  { id: "w-mix-fruits", cat: "waffles", ar: "ميكس فاكهة", en: "Mix Fruits", sizes: S(95), desc: "نوتيلا · فواكه فريش", img: "it-w-mix-fruits-studio.webp" },
  { id: "w-mix-nuts", cat: "waffles", ar: "ميكس مكسرات", en: "Mix Nuts", sizes: S(100), desc: "نوتيلا · لوتس · مكسرات", img: "it-w-mix-nuts-studio.webp" },
  { id: "w-oreo-madness", cat: "waffles", ar: "أوريو مادنس", en: "Oreo Madness", sizes: S(100), desc: "نوتيلا · أوريو · ميلكا أوريو · موز", img: "it-oreo-madness.webp" },
  { id: "w-triple-choc", cat: "waffles", ar: "تريبل تشوك", en: "Triple Choc", sizes: S(100), desc: "شيكولاتة بيضاء · كيندر فنجر · مالتيزر · شوكلت شيبس", img: "it-triple-choc.webp" },
  { id: "w-orlando", cat: "waffles", ar: "أورلاندو", en: "Orlando", sizes: S(110), desc: "نوتيلا · وايت · فيريرو روشيه · بندق", tags: ["hot"], img: "it-orlando.webp" },
  { id: "w-berry-berry", cat: "waffles", ar: "بيري بيري", en: "Berry Berry", sizes: S(95), desc: "نوتيلا · وايت · موز · صوص ميكس بيري", img: "it-berry-berry.webp" },
  { id: "w-kinder-white", cat: "waffles", ar: "كيندر وايت", en: "Kinder White", sizes: S(100), desc: "شيكولاتة بيضاء · صوص كيندر · كيندر بوينو", img: "it-w-kinder-white-studio.webp" },
  { id: "w-festival", cat: "waffles", ar: "فيستيفال كالرز", en: "Festival Colors", sizes: S(95), desc: "نوتيلا · وايت · مارشميلو · إم آند إم · سبرينكلز", img: "it-festival.webp" },
  { id: "w-punch-crunch", cat: "waffles", ar: "بانش كرانش", en: "Punch Crunch", sizes: S(105), desc: "كراميل · موز · لوز · بسكوت لوتس · آيس كريم فانيليا", img: "it-punch-crunch.webp" },

  // ---------- طواجن وافل ----------
  { id: "c-nutella", cat: "casseroles", ar: "نوتيلا", en: "Nutella", sizes: SL(80, 110), desc: "قطع وافل · نوتيلا", img: "it-c-nutella.webp" },
  { id: "c-lotus", cat: "casseroles", ar: "لوتس", en: "Lotus", sizes: SL(95, 130), desc: "قطع وافل · لوتس", img: "it-c-lotus.webp" },
  { id: "c-white", cat: "casseroles", ar: "شيكولاتة بيضاء", en: "White Chocolate", sizes: SL(80, 110), desc: "قطع وافل · شيكولاتة بيضاء", img: "it-c-white.webp" },
  { id: "c-lotus-nutella", cat: "casseroles", ar: "لوتس آند نوتيلا", en: "Lotus & Nutella", sizes: SL(95, 130), desc: "قطع وافل · نوتيلا · لوتس", img: "it-c-lotus-nutella.webp" },
  { id: "c-lotus-white", cat: "casseroles", ar: "لوتس آند وايت", en: "Lotus & White", sizes: SL(95, 130), desc: "قطع وافل · لوتس · وايت · بسكوت لوتس", img: "it-c-lotus-white.webp" },
  { id: "c-kinder", cat: "casseroles", ar: "كيندر", en: "Kinder", sizes: SL(95, 130), desc: "قطع وافل · نوتيلا · صوص كيندر", img: "it-c-kinder.webp" },
  { id: "c-pistachio", cat: "casseroles", ar: "بيستاشيو", en: "Pistachio", sizes: SL(100, 140), desc: "قطع وافل · وايت · صوص فستق", tags: ["hot"], img: "it-c-pistachio.webp" },

  // ---------- طواجن براونيز ----------
  { id: "b-nutella", cat: "brownies", ar: "نوتيلا", en: "Nutella", sizes: SL(80, 110), desc: "براونيز كيك · نوتيلا", img: "it-b-nutella.webp" },
  { id: "b-lotus-nutella", cat: "brownies", ar: "لوتس آند نوتيلا", en: "Lotus & Nutella", sizes: SL(95, 130), desc: "براونيز كيك · نوتيلا · لوتس · كيندر فنجر وبوينو", img: "it-b-lotus-nutella.webp" },
  { id: "b-kinder", cat: "brownies", ar: "كيندر", en: "Kinder", sizes: SL(95, 130), desc: "براونيز كيك · نوتيلا · صوص كيندر · كيندر فنجر", img: "it-b-kinder.webp" },
  { id: "b-lotus-white", cat: "brownies", ar: "لوتس وايت", en: "Lotus White", sizes: SL(95, 130), desc: "براونيز كيك · وايت · لوتس · بسكوت لوتس", img: "it-b-lotus-white.webp" },
  { id: "b-pistachio", cat: "brownies", ar: "بيستاشيو", en: "Pistachio", sizes: SL(100, 140), desc: "براونيز كيك · نوتيلا · صوص فستق", tags: ["hot"], img: "it-b-pistachio.webp" },
  { id: "b-nutella-fruit", cat: "brownies", ar: "نوتيلا فاكهة", en: "Nutella Fruit", sizes: SL(95, 130), desc: "براونيز كيك · نوتيلا · فواكه فريش", img: "it-b-nutella-fruit.webp" },
  { id: "b-nutella-nuts", cat: "brownies", ar: "نوتيلا مكسرات", en: "Nutella Nuts", sizes: SL(100, 130), desc: "براونيز كيك · نوتيلا · ميكس مكسرات", img: "it-b-nutella-nuts.webp" },
  { id: "b-nutella-mix", cat: "brownies", ar: "نوتيلا", en: "Nutella Mix", sizes: SL(90, 130), desc: "براونيز كيك · نوتيلا · مارشميلو / مالتيزر / إم آند إم / كرسبي", img: "it-b-nutella-mix.webp" },
  { id: "b-nutella-oreo", cat: "brownies", ar: "نوتيلا أوريو", en: "Nutella Oreo", sizes: SL(95, 130), desc: "براونيز كيك · نوتيلا · موز · أوريو", img: "it-b-nutella-oreo.webp" },
  { id: "b-ferrero", cat: "brownies", ar: "نوتيلا فيريرو روشيه", en: "Nutella Ferrero", sizes: SL(110, 150), desc: "براونيز كيك · نوتيلا · فيريرو روشيه", tags: ["hot"], img: "it-b-ferrero.webp" },

  // ---------- طواجن كنافة ----------
  { id: "k-mango", cat: "konafa", ar: "مانجو", en: "Mango", sizes: SL(80, 110), desc: "كنافة · مانجو", img: "it-k-mango.webp" },
  { id: "k-nutella", cat: "konafa", ar: "نوتيلا", en: "Nutella", sizes: SL(80, 110), desc: "كنافة · نوتيلا", img: "it-k-nutella.webp" },
  { id: "k-nutella-nuts", cat: "konafa", ar: "نوتيلا مكسرات", en: "Nutella Nuts", sizes: SL(95, 130), desc: "كنافة · نوتيلا · مكسرات", img: "it-k-nutella-nuts.webp" },
  { id: "k-lotus", cat: "konafa", ar: "لوتس", en: "Lotus", sizes: SL(95, 130), desc: "كنافة · لوتس", img: "it-k-lotus.webp" },

  // ---------- ميني بان كيك ----------
  { id: "m-boom", cat: "mini", ar: "بوم بايتس", en: "Boom Bites", sizes: PML(80, 130, 170), desc: "شيكولاتة بيضاء · لوتس سيرب · بسكوت لوتس", img: "it-m-boom.webp" },
  { id: "m-lotus-nutella", cat: "mini", ar: "لوتس آند نوتيلا", en: "Lotus & Nutella", sizes: PML(80, 130, 170), desc: "نوتيلا · لوتس · أوريو", tags: ["hot"], img: "it-m-lotus-nutella.webp" },
  { id: "m-mix-fruits", cat: "mini", ar: "ميكس فاكهة", en: "Mix Fruits", sizes: PML(80, 130, 170), desc: "نوتيلا · فواكه فريش", img: "it-m-mix-fruits.webp" },
  { id: "m-mix-nuts", cat: "mini", ar: "ميكس مكسرات", en: "Mix Nuts", sizes: PML(90, 150, 195), desc: "نوتيلا · لوتس · مكسرات", img: "it-m-mix-nuts.webp" },
  { id: "m-pistachio", cat: "mini", ar: "محبي الفسدق", en: "Pistachio Lovers", sizes: PML(90, 160, 200), desc: "شيكولاتة بيضاء · صوص فستق", tags: ["hot"], img: "it-m-pistachio.webp" },
  { id: "m-choco-cream", cat: "mini", ar: "تشوكو كريم", en: "Choco Cream", sizes: PML(85, 140, 185), desc: "نوتيلا · لوتس · ويبد كريم · موز · بسكوت لوتس", img: "it-m-choco-cream.webp" },
  { id: "m-choc-hazelnut", cat: "mini", ar: "تشوكلت آند هزلنت", en: "Chocolate & Hazelnut", sizes: PML(85, 150, 195), desc: "نوتيلا · كيندر بوينو · بندق", img: "it-m-choc-hazelnut.webp" },
  { id: "m-kinder-white", cat: "mini", ar: "كيندر وايت", en: "Kinder White", sizes: PML(90, 160, 200), desc: "شيكولاتة بيضاء · صوص كيندر · كيندر فنجر", img: "it-m-kinder-white.webp" },

  // ---------- ميني بان كيك كلاسيك ----------
  /* Each classic flavour stands on its own with its own price row. The four
     sauces that used to be one item with a dropdown are four items now, and
     the two premium sauces are two items; the size rows are unchanged. */
  { id: "mc-nutella", cat: "miniclassic", ar: "ميني بان كيك نوتيلا", en: "Mini Classic Nutella", sizes: PML(65, 110, 140), img: "it-mc-nutella-studio.webp" },
  { id: "mc-lotus", cat: "miniclassic", ar: "ميني بان كيك لوتس", en: "Mini Classic Lotus", sizes: PML(75, 130, 160), img: "it-m-lotus.webp" },
  { id: "mc-white", cat: "miniclassic", ar: "ميني بان كيك وايت", en: "Mini Classic White Chocolate", sizes: PML(65, 110, 140), img: "it-mc-white-studio.webp" },
  { id: "mc-caramel", cat: "miniclassic", ar: "ميني بان كيك كراميل", en: "Mini Classic Caramel", sizes: PML(65, 110, 140), img: "it-mc-caramel-studio.webp" },
  { id: "mc-pistachio", cat: "miniclassic", ar: "ميني بان كيك بستاشيو", en: "Mini Classic Pistachio", sizes: PML(90, 160, 200), img: "it-mc-pistachio-studio.webp" },
  { id: "mc-kinder", cat: "miniclassic", ar: "ميني بان كيك كيندر", en: "Mini Classic Kinder", sizes: PML(90, 160, 200), img: "it-mc-kinder-studio.webp" },
  { id: "mc-maple", cat: "miniclassic", ar: "ميني بان كيك ميبل سيرب", en: "Mini Classic Maple Syrup", sizes: PML(75, 130, 160), img: "it-m-maple.webp" },
  { id: "mc-hazelnut", cat: "miniclassic", ar: "ميني بان كيك شيكولاتة بندق", en: "Mini Classic Hazelnut Chocolate", sizes: [{ k: "S", label: "صغير · 8 قطع", price: 50, pieces: 8 }], img: "it-m-hazelnut.webp" },
  { id: "mc-honey", cat: "miniclassic", ar: "ميني بان كيك عسل", en: "Mini Classic Honey", sizes: PML(70, 120, 150), img: "it-mc-honey.webp" },
  { id: "mc-plain", cat: "miniclassic", ar: "ميني بان كيك سادة", en: "Mini Classic Plain", sizes: [{ k: "S", label: "صغير · 8 قطع", price: 45, pieces: 8 }, { k: "M", label: "وسط · 16 قطعة", price: 75, pieces: 16 }], img: "it-mc-plain.webp" },

  // ---------- وافل كلاسيك ----------
  { id: "cl-special", cat: "classic", ar: "صوصات خاصة", en: "Special Sauce", sizes: S(85),
    choices: [{ label: "اختار الصوص", required: true, options: ["نوتيلا", "لوتس", "شيكولاتة بيضاء", "زبدة فول سوداني", "كراميل"] }], img: "it-cl-special.webp" },
  { id: "cl-premium", cat: "classic", ar: "صوصات مميزة", en: "Premium Sauce", sizes: S(100),
    choices: [{ label: "اختار الصوص", required: true, options: ["صوص كيندر", "صوص فستق"] }], img: "it-cl-premium.webp" },
  { id: "cl-lotus", cat: "classic", ar: "لوتس فقط", en: "Lotus Only", sizes: S(100), img: "it-cl-lotus.webp" },
  { id: "cl-maple", cat: "classic", ar: "ميبل سيرب", en: "Maple Syrup", sizes: S(100), img: "it-cl-maple.webp" },
  { id: "cl-hazelnut", cat: "classic", ar: "شيكولاتة بندق", en: "Hazelnut Chocolate", sizes: S(75), img: "it-cl-hazelnut.webp" },
  { id: "cl-nutella",   cat: "classic", ar: "وافل نوتيلا",            en: "Nutella",        sizes: S(95),  img: "it-cl-nutella.webp" },
  { id: "cl-white",     cat: "classic", ar: "وافل وايت",              en: "White Chocolate",sizes: S(95),  img: "it-cl-white.webp" },
  { id: "cl-caramel",   cat: "classic", ar: "وافل كراميل",            en: "Caramel",        sizes: S(95),  img: "it-cl-caramel.webp" },
  { id: "cl-kinder",    cat: "classic", ar: "وافل كيندر",             en: "Kinder",         sizes: S(110), img: "it-cl-kinder.webp" },
  { id: "cl-honey",     cat: "classic", ar: "وافل عسل",               en: "Honey",          sizes: S(95),  img: "it-cl-honey.webp" },
  { id: "cl-plain",     cat: "classic", ar: "وافل سادة",              en: "Plain",          sizes: S(50),  img: "it-cl-plain.webp" },
  { id: "cl-pistachio", cat: "classic", ar: "وافل بستاشيو",           en: "Pistachio",      sizes: S(110), img: "it-cl-pistachio.webp" },
  { id: "cl-pb",        cat: "classic", ar: "وافل زبدة فول سوداني",   en: "Peanut Butter",  sizes: S(95),  img: "it-cl-pb.webp" },

  // ---------- تشيز كيك ----------
  /* The cheesecake is eight flavours at two prices, not one slice with a
     flavour list: the shop sells them as separate items and the kitchen reads
     the order line, so they are separate items here too. */
  { id: "ck-plain", cat: "cheesecake", ar: "تشيز كيك سادة", en: "Cheesecake Plain", sizes: S(85), desc: "نيو يورك تشيز كيك", img: "it-ch-plain-studio.webp" },
  { id: "ck-strawberry", cat: "cheesecake", ar: "تشيز كيك فراولة", en: "Cheesecake Strawberry Syrup", sizes: S(85), desc: "تشيز كيك · فراولة", img: "it-ch-strawberry-studio.webp" },
  { id: "ck-blueberry", cat: "cheesecake", ar: "تشيز كيك بلوبيري", en: "Cheesecake Blueberry Syrup", sizes: S(85), desc: "تشيز كيك · بلوبيري", img: "it-ch-blueberry-studio.webp" },
  { id: "ck-mixberry", cat: "cheesecake", ar: "تشيز كيك ميكس بيري", en: "Cheesecake Mixed Berry Syrup", sizes: S(85), desc: "تشيز كيك · ميكس بيري", img: "it-ch-mixedberry-studio.webp" },
  { id: "ck-nutella", cat: "cheesecake", ar: "تشيز كيك نوتيلا", en: "Cheesecake Nutella", sizes: S(95), desc: "تشيز كيك · نوتيلا", img: "it-ch-nutella-studio.webp" },
  { id: "ck-lotus", cat: "cheesecake", ar: "تشيز كيك لوتس", en: "Cheesecake Lotus", sizes: S(95), desc: "تشيز كيك · لوتس", img: "it-ch-lotus-studio.webp" },
  { id: "ck-oreo", cat: "cheesecake", ar: "تشيز كيك أوريو", en: "Cheesecake Oreo", sizes: S(95), desc: "تشيز كيك · أوريو", img: "it-ch-oreo-studio.webp" },
  { id: "ck-caramel", cat: "cheesecake", ar: "تشيز كيك كراميل", en: "Cheesecake Caramel Syrup", sizes: S(95), desc: "تشيز كيك · كراميل", img: "it-ch-caramel-studio.webp" },
  { id: "d-vcola", cat: "drinks", ar: "V Cola", en: "V Cola", sizes: S(25), img: "it-d-vcola.webp" },
  { id: "d-redbull", cat: "drinks", ar: "ريد بول", en: "Red Bull", sizes: S(50), img: "it-d-redbull.webp" },
  { id: "d-water", cat: "drinks", ar: "مياه", en: "Water", sizes: S(10), img: "it-d-water.webp" }
];

// Extras — the menu's "اضافات" section, offered as add-ons inside the item sheet.
/* Every waffle is served on a plate or as a sandwich, same price. It is a free
   choice that sits in the same sheet as the paid add-ons, because the kitchen
   has to know how to plate it even though it costs nothing. */
const SERVING = { label: "التقديم", required: true, options: ["طبق", "ساندوتش"] };
ITEMS.forEach((it) => {
  if (it.cat === "waffles" || it.cat === "classic") it.choices = [SERVING, ...(it.choices || [])];
});

export const EXTRAS = [
  { g: "فاكهة", n: "موز", p: 10 }, { g: "فاكهة", n: "فراولة", p: 10 }, { g: "فاكهة", n: "كيوي", p: 10 },
  { g: "فاكهة", n: "أناناس", p: 10 }, { g: "فاكهة", n: "مانجو", p: 10 }, { g: "فاكهة", n: "ميكس فاكهة", p: 15 },
  { g: "مكسرات", n: "بندق", p: 20 }, { g: "مكسرات", n: "لوز", p: 20 }, { g: "مكسرات", n: "عين جمل", p: 20 },
  { g: "مكسرات", n: "كاجو", p: 20 }, { g: "مكسرات", n: "ميكس مكسرات", p: 25 },
  { g: "شوكولاتة", n: "كيت كات فنجر", p: 20 }, { g: "شوكولاتة", n: "مالتيزر", p: 20 }, { g: "شوكولاتة", n: "إم آند إم", p: 20 },
  { g: "شوكولاتة", n: "بسكوت لوتس", p: 20 }, { g: "شوكولاتة", n: "مارشميلو", p: 20 }, { g: "شوكولاتة", n: "كيندر بوينو", p: 20 },
  { g: "شوكولاتة", n: "كيندر فنجر", p: 20 }, { g: "شوكولاتة", n: "ميلكا أوريو", p: 20 }, { g: "شوكولاتة", n: "ميلكا وايت", p: 20 },
  { g: "شوكولاتة", n: "كيت كات شانكي وايت", p: 20 }, { g: "شوكولاتة", n: "تويکس", p: 20 }, { g: "شوكولاتة", n: "مارس", p: 20 },
  { g: "شوكولاتة", n: "سنيكرز", p: 20 }, { g: "شوكولاتة", n: "باونتي", p: 20 }, { g: "شوكولاتة", n: "فيريرو روشيه", p: 35 },
  { g: "سيرب", n: "سيرب فراولة", p: 10 }, { g: "سيرب", n: "سيرب بلو بيري", p: 10 }, { g: "سيرب", n: "سيرب ميكس بيري", p: 10 },
  { g: "سيرب", n: "سيرب كراميل", p: 10 },
  { g: "صوص", n: "صوص نوتيلا", p: 15 }, { g: "صوص", n: "صوص شيكولاتة بيضاء", p: 15 }, { g: "صوص", n: "زبدة فول سوداني", p: 15 },
  { g: "صوص", n: "صوص لوتس", p: 20 }, { g: "صوص", n: "ميبل سيرب", p: 20 }, { g: "صوص", n: "صوص كيندر", p: 25 },
  { g: "صوص", n: "صوص فستق", p: 30 },
  { g: "أخرى", n: "أوريو", p: 10 }, { g: "أخرى", n: "ويبد كريم", p: 10 }, { g: "أخرى", n: "سبرينكلز", p: 10 },
  { g: "أخرى", n: "شوكلت شيبس", p: 10 }, { g: "أخرى", n: "كرسبي", p: 10 },
  { g: "آيس كريم", n: "بولة على الوافل", p: 15 }, { g: "آيس كريم", n: "بولة في كوب", p: 20 }, { g: "آيس كريم", n: "٢ بولة في كوب", p: 25 }
];

/* One branch is orderable. The fallback used to list both, so on a cold load
   the page could promise two branches and an open shop before Firestore
   answered - the same class of bug as the phantom offer. The fallback now says
   only what the shop actually does: one branch, and its real hours. */
export const BRANCHES = [
  { id: "fifth", ar: "التجمع الخامس", en: "5th Settlement", phone: "01080802914" }
];
/* The shop's hours as they stand, so the first paint reads closed until
   vitwar_settings answers; the live setting replaces this when it lands. */
export const HOURS_FALLBACK = { hours: "يوميًا ٤ العصر — ٣ الفجر", hoursFrom: "16:00", hoursTo: "03:00" };
