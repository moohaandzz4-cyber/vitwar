// Item pages: one page per dish, chosen by what people actually type.
// The selection came from Google autocomplete for Egypt in Arabic (26-27 Dec 2026):
// "وافل نوتيلا ولوتس", "وافل نوتيلا وفواكه", "وافل نوتيلا موز", "وافل نوتيلا وايت",
// "وافل أوريو", "وافل كيندر", "وافل شيكولاتة", "طاجن وافل نوتيلا", "طاجن وافل لوتس",
// "براونيز نوتيلا", "ميني بان كيك شوكولاتة", "ميني بان كيك فستق".
// Each one maps to a real item in menu-data.js - nothing invented.

export const ITEM_PICK = [
  'w-lotus-nutella',
  'w-mix-fruits',
  'w-banana-pb',
  'w-berry-berry',
  'w-oreo-cream',
  'w-kinder-white',
  'w-triple-choc',
  'w-orlando',
  'c-nutella',
  'c-lotus',
  'b-nutella',
  'm-choco-cream',
  'm-pistachio',
];

// One line per item, written from its own ingredient list. No taste claims,
// no popularity claims beyond the site's own "الأكثر طلبًا" tag.
export const ITEM_LEAD = {
  'w-lotus-nutella': 'لوتس ونوتيلا مع بعض على وافلة واحدة، وكيندر فنجر وكيندر بوينو فوقهم. المنيو متعلّم عليه إنه الأكثر طلبًا.',
  'w-mix-fruits': 'نوتيلا مع فواكه فريش، من غير مكسرات ولا بسكوت - لو بتحب الوافل بالفواكه ده أنسب اختيار.',
  'w-banana-pb': 'نوتيلا وزبدة فول سوداني وموز، مع كراميل وقرفة.',
  'w-berry-berry': 'نوتيلا وشيكولاتة بيضاء وموز، مع صوص ميكس بيري.',
  'w-oreo-cream': 'نوتيلا وويبد كريم وأوريو وصوص قهوة.',
  'w-kinder-white': 'شيكولاتة بيضاء مع صوص كيندر وكيندر بوينو.',
  'w-triple-choc': 'شيكولاتة بيضاء وكيندر فنجر ومالتيزر وشوكلت شيبس - تلات حاجات شوكولاتة على وافلة واحدة.',
  'w-orlando': 'نوتيلا وشيكولاتة بيضاء وفيريرو روشيه وبندق.',
  'c-nutella': 'قطع وافل في طاجن متغطية بالنوتيلا، تتاكل بالملعقة. صغير أو كبير.',
  'c-lotus': 'قطع وافل في طاجن مع اللوتس، صغير أو كبير.',
  'b-nutella': 'براونيز كيك في طاجن مع النوتيلا، صغير أو كبير.',
  'm-choco-cream': 'ميني بان كيك بنوتيلا ولوتس وويبد كريم وموز وبسكوت لوتس، بثلاث أحجام.',
  'm-pistachio': 'ميني بان كيك بشيكولاتة بيضاء وصوص الفستق، بثلاث أحجام.',
};
