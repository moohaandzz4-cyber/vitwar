/* Vitwar's two languages.
 *
 * The shop's Arabic is the source: it is what he wrote and what his customers
 * read. English is a rendering of the same sentence, not a formal rewrite, and
 * where the receipt already has a word for something (TOTAL, ORDER NO.,
 * DELIVERY, Delivery fee) the site uses that word too, so the same thing is
 * never called two different things on paper and on screen.
 *
 * t("...") takes the Arabic and returns the English when the site is in
 * English. A string with no English entry falls back to the Arabic rather than
 * showing a key or a blank - a missing translation must never break a screen.
 */
import { EN_EXTRA } from "./i18n-en.js";

const BASE_EN = {
  "المنيو": "Menu",
  "العروض": "Offers",
  "الفرعين": "Branches",
  "تتبع طلبك": "Track order",
  "اطلب دلوقتي": "Order now",
  "اتصل بالفرع": "Call the branch",
  "شوف المنيو": "See the menu",
  "تواصل معنا": "Talk to us",
  "كلام العملاء": "What people say",
  "المنيو كامل": "The full menu",
  "اعمل وافل بنفسك": "Make your own waffle",
  "أضف": "Add",
  "أضف للسلة": "Add to cart",
  "مش متاح حاليًا": "Not available right now",
  "مش متاح حاليًا — هيتنفذ لما يبقى متاح": "Not available - we will make it once it is back",
  "الأكثر طلبًا": "Most ordered",
  "اختار الحجم": "Choose a size",
  "اختار النكهة": "Choose a flavour",
  "اختار الصوص": "Choose a sauce",
  "إجباري": "Required",
  "اختياري": "Optional",
  "أي حاجة تحب نقولها للمطبخ": "Anything for the kitchen",
  "السلة": "Cart",
  "السلة فاضية — اختار من المنيو": "Your cart is empty - pick something from the menu",
  "الوافل بتاعك في السلة": "Your waffle is in the cart",
  "المجموع": "Subtotal",
  "التوصيل": "Delivery",
  "رسوم التوصيل": "Delivery fee",
  "الإجمالي": "TOTAL",
  "كمل الطلب": "Continue",
  "بياناتك": "Your details",
  "التوصيل والفرع": "Delivery or pickup",
  "الدفع والتأكيد": "Payment and confirmation",
  "اسمك": "Your name",
  "اكتب اسمك": "Your name",
  "رقم الموبايل": "Mobile number",
  "العنوان": "Address",
  "اكتب عنوان التوصيل": "Your delivery address",
  "الشارع، رقم العمارة، الدور، علامة مميزة": "Street, building, floor, a landmark",
  "ملاحظات (اختياري)": "Notes (optional)",
  "اسم الكافيه": "Cafe name",
  "اسم الكافيه اللي بنوصّل له": "The cafe we deliver to",
  "اكتب اسم الكافيه": "Cafe name",
  "توصيل": "Delivery",
  "استلام من الفرع": "Pickup from the branch",
  "الاستلام من الفرع": "Pickup from the branch",
  "توصيل لكافيه": "Delivery to a cafe",
  "توصيل كافيه": "Delivery to a cafe",
  "كاش": "Cash",
  "إنستاباي": "InstaPay",
  "الرقم اللي ظهرلك في إنستاباي": "The reference InstaPay gave you",
  "اختار صورة من جهازك": "Choose a screenshot",
  "تقدر ترفعها بعد الطلب كمان لو حبيت": "You can also upload it after ordering",
  "حدد موقعي": "Use my location",
  "مكان تاني": "Another place",
  "حرّك الدبوس على مكانك بالظبط": "Drag the pin to your exact spot",
  "تأكيد الطلب": "Place order",
  "بنسجّل طلبك…": "Placing your order…",
  "رجوع": "Back",
  "التالي": "Next",
  "الدفع": "Payment",
  "مستني تحويلك": "Waiting for your transfer",
  "التحويل وصل · الفرع بيراجعه": "Transfer received - the branch is checking it",
  "الدفع اتأكد": "Payment confirmed",
  "الطلب اترفض": "Order declined",
  "رقم الطلب": "Order number",
  "اكتب رقم الطلب والموبايل": "Order number and mobile",
  "مثال 1042": "e.g. 1042",
  "افتح الطلب": "Open the order",
  "بنحمّل طلبك…": "Loading your order…",
  "مفيش طلب بالبيانات دي": "No order matches that",
  "كلّم الفرع": "Call the branch",
  "الفاتورة": "Receipt",
  "تم": "Done",
  "إنت برّه نطاق التوصيل": "You are outside our delivery area",
  "برّه نطاقنا": "Outside our area",
  "توصيل التجمع": "Delivery inside Tagamoa",
  "قيّم تجربتك": "Rate your visit",
  "اكتب رأيك (اختياري)": "Your review (optional)",
  "ابعت التقييم": "Submit review",
  "اختار كام نجمة الأول": "Pick a star rating first",
  "شكرًا! تقييمك ظهر على الموقع": "Thank you - your review is live",
  "مش عارف أبعت التقييم، جرّب تاني": "Could not send the review, try again",
  "لسه مفيش تقييمات": "No reviews yet",
  "كن أول واحد يقيّم ViTWAR.": "Be the first to review ViTWAR.",
  "قولنا أي حاجة": "Say anything",
  "اسأل عن الأوردر، أو اطلب حاجة مش في المنيو.": "Ask about your order, or for something not on the menu.",
  "الشات مش متاح دلوقتي كلّمنا على الواتساب": "Chat is unavailable - message us on WhatsApp",
  "الرسالة مبعتتش": "Message not sent",
  "حصلت مشكلة، جرّب تاني": "Something went wrong, try again",
  "الصورة اتضافت": "Screenshot added",
  "الصورة اتضافت ✓": "Screenshot added ✓",
  "الصورة مش مقروءة": "That image cannot be read",
  "الصورة مش مقروءة، جرّب صورة تانية": "That image cannot be read, try another",
  "التحويل اتبعت للفرع": "Screenshot sent to the branch",
  "رقم الموبايل مش مظبوط": "That mobile number does not look right",
  "العرض ده مش جاهز لسه": "This offer is not ready yet",
  "جهازك مش بيدعم تحديد الموقع": "Your device does not share its location",
  "مش عارفين نحدد موقعك، حرّك الدبوس بإيدك": "We could not place you - drag the pin",
  "بنحمّل الخريطة…": "Loading the map…",
  "اتنسخ:": "Copied:",
  "عميل": "Customer",
  "وافل طازة": "Fresh waffle",
  "الوافل": "Waffles",
  "طواجن وافل": "Waffle casseroles",
  "طواجن براونيز": "Brownie casseroles",
  "طواجن كنافة": "Konafa casseroles",
  "ميني بان كيك": "Mini pancakes",
  "ميني بان كيك كلاسيك": "Mini pancakes classic",
  "وافل كلاسيك": "Classic waffles",
  "تشيز كيك": "Cheesecake",
  "مشروبات": "Drinks",
  "إضافات": "Extras",
  "براونيز": "Brownies",
  "كنافة": "Konafa",
  "بان كيك": "Pancakes",
  "وافل": "Waffle",
  "المطبخ": "The kitchen",
  "طازة": "Fresh",
  "أمامك": "in front of you",
  "Vitwar · التجمع": "Vitwar · Tagamoa",
  "حلاوة": "Sweetness",
  "بتتعمل": "made",
  "قدام عينك": "right in front of you",
  "وافل، ميني بان كيك، براونيز وكنافة — طالعة من الطاسة على السفرة. اختار من المنيو واطلب في دقيقة.": "Waffles, mini pancakes, brownies and konafa - straight from the pan to your table. Pick from the menu and order in a minute.",
  "فرعين في التجمع": "Two branches in Tagamoa",
  "صنف في المنيو": "items on the menu",
  "دقيقة توصيل": "min delivery",
  "اكتشف": "Discover",
  "اعمل": "Make",
  "وافلك": "your waffle",
  "بنفسك": "yourself",
  "اختار الصوص والإضافات وشوفها بتتصب على الوافلة قدامك — والسعر بيتحسب مع كل اختيار.": "Pick the sauce and the extras and watch them poured over the waffle in front of you - the price updates with every choice.",
  "يلا نعملها": "Let's build it",
  "بتطلب من": "Ordering from",
  "التجمع الأول": "Tagamoa First",
  "التجمع الخامس": "Tagamoa Fifth",
  "بنوصّل كل التجمع الأول": "We deliver all over Tagamoa First",
  "كامل": "full",
  "الأسعار بالجنيه المصري. تقدر تضيف أي إضافة من قسم الإضافات على أي صنف.": "Prices in Egyptian pounds. You can add any extra from the Extras section to any item.",
  "لوتس آند نوتيلا": "Lotus & Nutella",
  "نوتيلا · لوتس · كيندر فنجر · كيندر بوينو": "Nutella · Lotus · Kinder Finger · Kinder Bueno",
  "شوف القسم": "See section",
  "لوتس · وايت · كيت كات": "Lotus · White · KitKat",
  "موز وزبدة فول سوداني": "Banana & Peanut Butter",
  "نوتيلا · زبدة سوداني · موز · كراميل · قرفة": "Nutella · Peanut butter · Banana · Caramel · Cinnamon",
  "ستر وبيري وايت": "Strawberry White",
  "شيكولاتة بيضاء · فراولة": "White chocolate · Strawberry",
  "أوريو كريم": "Oreo Cream",
  "نوتيلا · ويبد كريم · أوريو · صوص قهوة": "Nutella · Whipped cream · Oreo · Coffee sauce",
  "مانجو كريم": "Mango Cream",
  "نوتيلا · ويبد كريم · قطع مانجو": "Nutella · Whipped cream · Mango pieces",
  "نوتيلا": "Nutella",
  "قطع وافل · نوتيلا": "Waffle pieces · Nutella",
  "لوتس": "Lotus",
  "قطع وافل · لوتس": "Waffle pieces · Lotus",
  "شيكولاتة بيضاء": "White chocolate",
  "قطع وافل · شيكولاتة بيضاء": "Waffle pieces · White chocolate",
  "قطع وافل · نوتيلا · لوتس": "Waffle pieces · Nutella · Lotus",
  "براونيز كيك · نوتيلا": "Brownie cake · Nutella",
  "براونيز كيك · نوتيلا · لوتس · كيندر فنجر وبوينو": "Brownie cake · Nutella · Lotus · Kinder Finger & Bueno",
  "كيندر": "Kinder",
  "براونيز كيك · نوتيلا · صوص كيندر · كيندر فنجر": "Brownie cake · Nutella · Kinder sauce · Kinder Finger",
  "براونيز كيك · وايت · لوتس · بسكوت لوتس": "Brownie cake · White · Lotus · Lotus biscuit",
  "بوم بايتس": "Bom Bites",
  "شيكولاتة بيضاء · لوتس سيرب · بسكوت لوتس": "White chocolate · Lotus syrup · Lotus biscuit",
  "نوتيلا · لوتس · أوريو": "Nutella · Lotus · Oreo",
  "ميكس فاكهة": "Mix Fruits",
  "نوتيلا · فواكه فريش": "Nutella · Fresh fruit",
  "بنعملها ساعة الطلب.": "We make it when you order.",
  "مش بنسخّنها.": "We never reheat it.",
  "كل وافلة بتتحط على الحديد بعد ما تطلب، وكل طاجن بيتجهّز ويطلع على طول. عشان كده الطعم غير أي حاجة جاهزة.": "Every waffle goes on the iron after you order, and every casserole is made and served straight away. That is why it does not taste like anything pre-made.",
  "مكونات طازة كل يوم — شوكولاتة، لوتس، فستق، فواكه مقطّعة في نفس اليوم.": "Fresh ingredients every day - chocolate, lotus, pistachio, fruit cut the same day.",
  "توصيل في التجمع الأول والخامس، أو استلام من الفرع.": "Delivery across Tagamoa First and Fifth, or pick up from the branch.",
  "ادفع كاش عند الاستلام، أو إنستاباي وارفع صورة التحويل.": "Pay cash on delivery, or InstaPay and upload the transfer screenshot.",
  "ڤيتوار — وافل، بان كيك، براونيز وكنافة. Taste the joy, live the sweetness.": "Vitwar - waffles, pancakes, brownies and konafa. Taste the joy, live the sweetness.",
  "تواصل": "Contact",
  "الرقم الرسمي · 01022231335": "Official number · 01022231335",
  "التجمع الأول · 01066403999": "Tagamoa First · 01066403999",
  "التجمع الخامس · 01080802914": "Tagamoa Fifth · 01080802914",
  "اعمل وافلك": "Build your waffle",
  "ثبّت التطبيق على موبايلك": "Install the app on your phone",
  "لوحة الفرع": "Branch panel",
  "Vitwar. كل الحقوق محفوظة.": "Vitwar. All rights reserved.",
  "اتعمل بحب في القاهرة": "Made with love in Cairo",
  "اطلب تاني": "Order again",
  "الصنف": "Item",
  "إضافة": "Extra",
  "المفضلة": "Favourites",
  "الرسائل": "Messages",
  "مسح الكل": "Clear all",
  "اطلب على السريع": "Quick order",
  "قيّم طلبك": "Rate your order",
  "طلبك وصل. قيّم تجربتك في ViTWAR": "Your order arrived. Rate your experience at Vitwar",
  "إتمام الطلب": "Checkout",
  "حسابي": "My account",
  "طلباتك": "Your orders",
  "كلّم ڤيتوار": "Talk to Vitwar",
  "الموقع على الخريطة": "Find us on the map",
  "حمّل المنيو PDF": "Download the menu PDF",
  "ثبّت التطبيق": "Install the app",
  "شكل الموقع": "Site theme",
  "كيندر فنجر": "Kinder Finger",
  "كيندر بوينو": "Kinder Bueno",
  "وايت": "White",
  "كيت كات": "KitKat",
  "زبدة سوداني": "Peanut butter",
  "موز": "Banana",
  "كراميل": "Caramel",
  "قرفة": "Cinnamon",
  "فراولة": "Strawberry",
  "ويبد كريم": "Whipped cream",
  "أوريو": "Oreo",
  "صوص قهوة": "Coffee sauce",
  "قطع مانجو": "Mango pieces",
  "ستر وبيري كريم": "Strawberry Cream",
  "شوكلت شيبس": "Chocolate chips",
  "فواكه فريش": "Fresh fruit",
  "ميكس مكسرات": "Mix Nuts",
  "مكسرات": "Nuts",
  "أوريو مادنس": "Oreo Madness",
  "ميلكا أوريو": "Milka Oreo",
  "تريبل تشوك": "Triple Choc",
  "مالتيزر": "Maltesers",
  "أورلاندو": "Orlando",
  "فيريرو روشيه": "Ferrero Rocher",
  "بندق": "Hazelnut",
  "بيري بيري": "Berry Berry",
  "صوص ميكس بيري": "Mixed berry sauce",
  "كيندر وايت": "Kinder White",
  "صوص كيندر": "Kinder sauce",
  "فيستيفال كالرز": "Festival Colours",
  "مارشميلو": "Marshmallow",
  "إم آند إم": "M&M",
  "سبرينكلز": "Sprinkles",
  "بانش كرانش": "Punch Crunch",
  "لوز": "Almonds",
  "بسكوت لوتس": "Lotus biscuit",
  "آيس كريم فانيليا": "Vanilla ice cream",
  "قطع وافل": "Waffle pieces",
  "لوتس آند وايت": "Lotus & White",
  "بيستاشيو": "Pistachio",
  "صوص فستق": "Pistachio sauce",
  "براونيز كيك": "Brownie cake",
  "كيندر فنجر وبوينو": "Kinder Finger & Bueno",
  "نوتيلا فاكهة": "Nutella Fruit",
  "نوتيلا مكسرات": "Nutella Nuts",
  "مارشميلو / مالتيزر / إم آند إم / كرسبي": "Marshmallow / Maltesers / M&M / Crispy",
  "نوتيلا أوريو": "Nutella Oreo",
  "نوتيلا فيريرو روشيه": "Nutella Ferrero Rocher",
  "مانجو": "Mango",
  "لوتس سيرب": "Lotus syrup",
  "محبي الفسدق": "Pistachio lovers",
  "تشوكو كريم": "Choco Cream",
  "تشوكلت آند هزلنت": "Chocolate & Hazelnut",
  "صوصات خاصة": "Special sauces",
  "زبدة فول سوداني": "Peanut butter",
  "صوصات مميزة": "Premium sauces",
  "لوتس فقط": "Lotus only",
  "ميبل سيرب": "Maple syrup",
  "مقفول دلوقتي": "Closed right now",
  "بنفتح من ٤ العصر لـ ٣ الفجر": "Open from 4 pm to 3 am",
  "بنوصّل كل التجمع الأول — والتوصيل داخل التجمع بس": "We deliver across Tagamoa First - delivery inside Tagamoa only",
  "من": "from",
  "منيو": "Menu",
  "عرض": "Offer",
  "اتصل": "Call",
  "واتساب": "WhatsApp",
  "اطلب من هنا": "Order here",
  "افتح على الخريطة": "Open in Maps",
  "التجمع الأول، القاهرة الجديدة": "Tagamoa First, New Cairo",
  "التجمع الخامس، القاهرة الجديدة": "Tagamoa Fifth, New Cairo",

  /* ---- the account sheet, the home strips and the item sheet ---- */
  "الفرع المتاح": "Branch available",
  "بنعملها ساعة الطلب": "Made to order",
  "مفيش حاجة جاهزة": "Nothing pre-made",
  "توصيل 30 دقيقة": "30-minute delivery",
  "داخل التجمع الخامس": "Inside Tagamoa Fifth",
  "كاش أو إنستاباي": "Cash or InstaPay",
  "زي ما تحب": "However you like",
  "الأسعار بالجنيه المصري.": "Prices in Egyptian pounds.",
  "الأسعار بالجنيه المصري": "Prices in Egyptian pounds",
  "٦٩ صنف في ٩ أقسام. كل قسم بصفحته، وبالسعر والحجم جنب كل صنف. الأسعار بالجنيه المصري.":
    "69 items in 9 sections. Each section has its own page, with the price and size next to every item. Prices in Egyptian pounds.",
  "الوافل والطواجن بتتجهّز بعد الطلب، والدفع كاش عند الاستلام أو إنستاباي مع صورة التحويل. التوصيل جوّه حدود التجمع الخامس، أو استلام من الفرع. المواعيد كل يوم من ٤ العصر لـ ٣ الفجر.":
    "Waffles and casseroles are made to order. Pay cash on delivery, or InstaPay with a screenshot of the transfer. Delivery inside Tagamoa Fifth, or pick up from the branch. Open daily from 4 pm to 3 am.",
  "عسل": "Honey",
  "سادة": "Plain",
  "مُستحسن": "Recommended",
  "التقديم": "Serving",
  "طبق": "Plate",
  "ساندوتش": "Sandwich",
  "الحجم": "Size",
  "الكمية": "Quantity",
  "كافيه": "Café",
  "كرّره": "Order again",
  "نوع الطلب": "Order type",
  "الفرع": "Branch",
  "استلام": "Pickup",
  "أو استلم من الفرع": "Or pick up from the branch",
  "استلام من الفرع": "Pick up from the branch",
  "موقعك على الخريطة": "Your location on the map",
  "موقعك على الخريطة (اختياري لو اخترت كافيه)": "Your location on the map (optional if you picked a café)",
  "حدد موقعي": "Find my location",
  "مفتوح دلوقتي · بنستقبل طلبات": "Open now - taking orders",
  "مقفول دلوقتي": "Closed right now",
  "كل الفروع مقفولة دلوقتي": "All branches are closed right now",
  "اطلب اللي طلبته قبل كده": "Order what you had before",
  "أول ما تطلب، طلبك يتحفظ هنا وتقدر تكرره": "Your first order is saved here so you can order it again",
  "شوف المنيو": "See the menu",
  /* ---- the account sheet ---- */
  "دخول": "Sign in",
  "حساب جديد": "New account",
  "حسابي": "My account",
  "أهلاً": "Hello",
  "الاسم": "Name",
  "الموبايل": "Mobile",
  "الإيميل": "Email",
  "الباسورد": "Password",
  "6 حروف على الأقل": "6 characters at least",
  "أو": "or",
  "الدخول بجوجل": "Continue with Google",
  "نسيت الباسورد؟": "Forgot password?",
  "الحساب اختياري — تقدر تطلب كاش عادي من غير ما تسجّل.": "An account is optional - you can order with cash without signing up.",
  "أنشئ الحساب": "Create account",
  "لحظة…": "One moment...",
  "الحساب اتعمل ✓": "Account created ✓",
  "أهلاً بيك تاني ✓": "Welcome back ✓",
  "خرجت من الحساب": "Signed out",
  "طلباتي": "Your orders",
  "بنحمّل طلباتك…": "Loading your orders...",
  "مفيش طلبات لسه": "No orders yet",
  "أول ما تطلب، طلبك هيظهر هنا.": "Your first order shows up here.",
  "تسجيل الخروج": "Sign out",
  "الإيميل ده لسه مش متأكد.": "This email is not confirmed yet.",
  "ابعت لينك التأكيد": "Send the confirmation link",
  "بعتنا لينك التأكيد على إيميلك ✓": "Confirmation link sent to your email ✓",
  "مش عارف أبعت اللينك دلوقتي — جرّب تاني.": "Could not send the link right now - try again.",
  "اكتب رقم موبايل مظبوط": "Type a valid mobile number",
  "اكتب إيميل مظبوط": "Type a valid email",
  "اكتب اسمك": "Type your name",
  "الباسورد 6 حروف على الأقل": "The password is 6 characters at least",
  "اكتب إيميل أو موبايل عشان تدخل": "Type your email or your mobile to sign in",
  "التسجيل محتاج إيميل — عشان تدخل بيه بعدين": "Signing up needs an email, so you can sign in with it later",
  "مش عارف أدخّلك بجوجل دلوقتي — جرّب تاني أو استخدم الإيميل.": "Cannot sign you in with Google right now - try again, or use the email.",
  "حصلت مشكلة، جرّب تاني.": "Something went wrong - try again.",
  "اكتب رقم الموبايل بتاع الحساب": "Type the account's mobile number",
  "اكتب الإيميل اللي على حسابك": "Type the email on your account",
  "بعتنالك لينك تغيير الباسورد على ": "We sent a password link to ",
  "الحساب ده لسه مفيش إيميل عليه، فمفيش لينك يتبعت. ادخل بالموبايل والإيميل والباسورد مرة واحدة وهيتحفظ، أو كلّم الفرع على 01022231335 وهما يغيّروهولك.":
    "This account has no email yet, so there is nowhere to send a link. Sign in once with the mobile, the email and the password and it is saved, or call the branch on 01022231335.",
  "الإيميل ده مش الإيميل اللي على الحساب. اكتب نفس الإيميل اللي سجلت بيه، أو كلّم الفرع على 01022231335 وهما يظبطوهولك.":
    "That is not the email on the account. Type the one you signed up with, or call the branch on 01022231335.",
  "مفيش حساب بالرقم ده. اتأكد من الرقم، أو كلّم الفرع على 01022231335.":
    "No account on that number. Check it, or call the branch on 01022231335.",
  "مش عارفين نبعت اللينك دلوقتي. جرّب تاني، أو كلّم الفرع على 01022231335.":
    "We cannot send the link right now. Try again, or call the branch on 01022231335.",
  "الباسورد صح، بس الإيميل ده مش الإيميل المسجّل على الرقم. اكتب نفس الإيميل اللي على حسابك، أو كلّم الفرع على 01022231335 وهما يظبطوهولك.":
    "The password is right, but that email is not the one on this number. Type the email on your account, or call the branch on 01022231335.",
  "البيانات مش صح. راجع الموبايل والباسورد.": "Those details are not right. Check the mobile or email and the password.",
  "الباسورد مش صح.": "The password is not right.",
  "مفيش حساب بالبيانات دي.": "No account on those details.",
  "الموبايل أو الإيميل مش مظبوط.": "That mobile or email is not right.",
  "اكتب الباسورد.": "Type the password.",
  "الباسورد قصير — 6 حروف على الأقل.": "The password is short - 6 characters at least.",
  "الرقم أو الإيميل ده عليه حساب بالفعل. جرّب تدخل.": "That number or email already has an account. Try signing in.",
  "محاولات كتير. استنى شوية وجرّب تاني.": "Too many tries. Wait a bit and try again.",
  "النت مش مظبوط. جرّب تاني.": "The connection is not right. Try again.",
  "الإيميل مش مطابق لللي على الحساب. اكتب نفس الإيميل، أو كلّم الفرع على 01022231335.":
    "The email does not match the account. Type the same email, or call the branch on 01022231335.",
  "الاستلام من الفرع": "Pick up from the branch",
  "توصيل كافيه": "Café delivery",
  "بنعملها ساعة الطلب.": "Made to order.",
  "مش بنسخّنها.": "Never reheated.",
  "هتستلم إمتى؟": "When do you collect?",
  "إنت برّه نطاق التوصيل": "You are outside the delivery area",
  "حرّك الدبوس على مكانك بالظبط": "Move the pin to your exact spot",
  "69 صنف في 9 أقسام. كل قسم بصفحته، وبالسعر والحجم جنب كل صنف. الأسعار بالجنيه المصري.":
    "69 items in 9 sections. Each section has its own page, with the price and size next to every item. Prices in Egyptian pounds.",
  "الوافل والطواجن بتتجهّز بعد الطلب، والدفع كاش عند الاستلام أو إنستاباي مع صورة التحويل. التوصيل جوّه حدود التجمع الخامس، أو استلام من الفرع. المواعيد كل يوم من 4 العصر لـ 3 الفجر.":
    "Waffles and casseroles are made to order. Pay cash on delivery, or InstaPay with a screenshot of the transfer. Delivery inside Tagamoa Fifth, or pick up from the branch. Open daily from 4 pm to 3 am.",
  ". ولو بتحب حاجة ساقعة مع الطلب، فيه": ". And if you want something cold with the order, there is",
  "ڤيتوار — وافل، بان كيك، براونيز وكنافة. التجمع الخامس.": "Vitwar - waffles, pancakes, brownies and konafa. Tagamoa Fifth.",
  "الإصدار 1.0 · 21.2 م.ب · أندرويد 7.0+": "Version 1.0 · 21.2 MB · Android 7.0+",
  "0 ج.م": "0 EGP",
};

/* The shop's own entries are written by hand in this file and win; the long
   tail (menu names, the generated pages' copy) comes from i18n-en.js. */
const EN = { ...EN_EXTRA, ...BASE_EN };

const KEY = "vitwar_lang";
let lang = "ar";
try { lang = localStorage.getItem(KEY) === "en" ? "en" : "ar"; } catch {}

export function currentLang() { return lang; }
export function isEN() { return lang === "en"; }

/* The shop asked for Western numerals everywhere on the site, and some of the
   copy it shows comes from his own settings ("من ٤ العصر لـ ٣ الفجر"), so the
   digits are normalised on the way out. The English map is looked up with the
   same normalised text, so a key written in Arabic-Indic still matches. */
const AR_DIGITS = "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669";
export function lat(s) {
  return String(s == null ? "" : s).replace(/[\u0660-\u0669]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

export function t(ar) {
  const plain = lat(ar);
  if (lang !== "en") return plain;
  return EN[plain] || EN[ar] || plain;
}

export function setLang(next, rerender) {
  lang = next === "en" ? "en" : "ar";
  try { localStorage.setItem(KEY, lang); } catch {}
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === "en" ? "ltr" : "rtl";
  document.body.classList.toggle("lang-en", lang === "en");
  if (typeof rerender === "function") rerender();
}

export function initLang(rerender) {
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === "en" ? "ltr" : "rtl";
  document.body.classList.toggle("lang-en", lang === "en");
  return lang;
}

/* A name from the database in the current language, falling back to the other
   one rather than showing an empty line. */
export function nm(obj) {
  if (!obj) return "";
  if (lang === "en") return obj.en || obj.ar || "";
  return obj.ar || obj.en || "";
}

/* Swap a parsed page into the current language, in place. The generated menu and
   branch pages are static Arabic HTML, so this walks the text and the labels that
   carry words (placeholder, aria-label, title, alt) and replaces only what the
   dictionary knows. Anything it does not know stays as the shop wrote it. */
const WORD_ATTRS = ["placeholder", "aria-label", "title", "alt"];
export function localizeDom(root) {
  const host = root || document.body;
  if (!host) return;
  const plain = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const raw = n.nodeValue;
    const key = plain(raw);
    if (!key) continue;
    const en = t(key);
    if (en !== key) n.nodeValue = raw.replace(key, en);
  }
  host.querySelectorAll(WORD_ATTRS.map((a) => "[" + a + "]").join(",")).forEach((el) => {
    WORD_ATTRS.forEach((a) => {
      const v = el.getAttribute(a);
      if (!v) return;
      const en = t(plain(v));
      if (en !== plain(v)) el.setAttribute(a, en);
    });
  });
}
