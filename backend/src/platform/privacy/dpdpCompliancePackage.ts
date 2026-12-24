/**
 * Complete Pre-May 2027 India DPDP Rules 2025 Compliance Package (P1-7)
 *
 * Covers:
 * 1. Rule 3 Privacy Notices across English + all 22 Eighth Schedule Languages
 *    of the Indian Constitution (with RTL logical direction for Urdu, Sindhi, Kashmiri).
 * 2. Rule 14 Nominee Designation Registry (incapacity / death data rights).
 * 3. Statutory 90-Day Grievance Redressal SLA Tracker (with DPBI escalation status).
 * 4. Rule 8 Automated 48-Hour Pre-Erasure Inactivity Warning Evaluator.
 */

import crypto from "node:crypto";
import {
  getDatabaseClient,
  getDatabaseDriverName,
  type DatabaseClient,
} from "../database/databaseClient.js";

export const DPDP_RULE3_NOTICE_VERSION = "dpdp-rules-2025-v1.0";
export const DPDP_GRIEVANCE_SLA_DAYS = 90;
export const DPDP_PRE_ERASURE_WARNING_HOURS = 48;
export const DPDP_DEFAULT_INACTIVITY_RETENTION_DAYS = 1_095; // 3 years (Third Schedule)

export interface DpdpLanguageSpec {
  code: string;
  englishName: string;
  nativeName: string;
  dir: "ltr" | "rtl";
  eighthSchedule: boolean;
  noticeHeadline: string;
  noticeSummary: string;
  consentWithdrawalLabel: string;
  grievanceOfficerNote: string;
}

/**
 * English + all 22 Eighth Schedule languages of the Constitution of India.
 */
export const DPDP_SUPPORTED_LANGUAGES: readonly DpdpLanguageSpec[] = [
  {
    code: "en",
    englishName: "English",
    nativeName: "English",
    dir: "ltr",
    eighthSchedule: false,
    noticeHeadline: "DPDP Act 2023 Rule 3 Privacy & Consent Notice",
    noticeSummary:
      "Sara V4 processes only the account, encrypted BYOK key, and conversation data you provide to deliver AI tutoring and workspace tools. You may withdraw consent, export data, nominate a representative, or erase mutable records at any time.",
    consentWithdrawalLabel: "Withdraw Consent or Erase Data",
    grievanceOfficerNote: "Grievances are resolved within the statutory 90-day DPDP SLA.",
  },
  {
    code: "as",
    englishName: "Assamese",
    nativeName: "অসমীয়া",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP আইন ২০২৩ নিয়ম ৩ গোপনীয়তা আৰু সন্মতি জাননী",
    noticeSummary:
      "Sara V4-এ কেৱল আপোনাৰ একাউণ্ট, এনক্ৰিপ্ট কৰা BYOK চাবি আৰু বাৰ্তালাপৰ তথ্য প্ৰক্ৰিয়াকৰণ কৰে। আপুনি যিকোনো সময়তে সন্মতি প্ৰত্যাহাৰ, তথ্য ৰপ্তানি বা মচি পেলাব পাৰে।",
    consentWithdrawalLabel: "সন্মতি প্ৰত্যাহাৰ বা তথ্য মচক",
    grievanceOfficerNote: "অভিযোগ ৯০ দিনৰ বিধিবদ্ধ সময়সীমাৰ ভিতৰত নিষ্পত্তি কৰা হয়।",
  },
  {
    code: "bn",
    englishName: "Bengali",
    nativeName: "বাংলা",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP আইন ২০২৩ বিধি ৩ গোপনীয়তা ও সম্মতি বিজ্ঞপ্তি",
    noticeSummary:
      "Sara V4 শুধুমাত্র আপনার অ্যাকাউন্ট, এনক্রিপ্ট করা BYOK কী এবং কথোপকথনের তথ্য প্রক্রিয়া করে। আপনি যেকোনো সময় সম্মতি প্রত্যাহার, ডেটা রপ্তানি বা মুছে ফেলতে পারবেন।",
    consentWithdrawalLabel: "সম্মতি প্রত্যাহার বা ডেটা মুছুন",
    grievanceOfficerNote: "অভিযোগ ৯০ দিনের বিধিবদ্ধ সময়সীমার মধ্যে নিষ্পত্তি করা হয়।",
  },
  {
    code: "brx",
    englishName: "Bodo",
    nativeName: "बड़ो",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP आइन 2023 नेम 3 गुमुरथि आरो गनायथि मिथिहोनाय",
    noticeSummary:
      "Sara V4 आ नोंथांनि एकाउन्ट, एनक्रिप्टेड BYOK की आरो सावरायनाय खौरांखौल' बाहायो। नोंथाङा जेब्लाबो गनायथि बोखांनो एबा खौरां हुख्लैनो हागोन।",
    consentWithdrawalLabel: "गनायथि बोखां एबा खौरां हुख्लै",
    grievanceOfficerNote: "अजदफोरा 90 साननि सिङाव सुस्रांनाय जायो।",
  },
  {
    code: "doi",
    englishName: "Dogri",
    nativeName: "डोगरी",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP कानून 2023 नियम 3 गोपनीयता ते सहमति सूचना",
    noticeSummary:
      "Sara V4 सिर्फ तुंदे खाते, एन्क्रिप्टेड BYOK की ते बातचीत दे डेटा गी प्रोसेस करदा ऐ। तुस कदें बी सहमति वापस लेई सकदे ओ जां डेटा मिटाई सकदे ओ।",
    consentWithdrawalLabel: "सहमति वापस लैओ जां डेटा मिटाओ",
    grievanceOfficerNote: "शिकायतें दा निपटारा 90 दिनें दे अंदर कीता जंदा ऐ।",
  },
  {
    code: "gu",
    englishName: "Gujarati",
    nativeName: "ગુજરાતી",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP અધિનિયમ 2023 નિયમ 3 ગોપનીયતા અને સંમતિ સૂચના",
    noticeSummary:
      "Sara V4 ફક્ત તમારા એકાઉન્ટ, એન્ક્રિપ્ટેડ BYOK કી અને વાર્તાલાપના ડેટા પર પ્રક્રિયા કરે છે. તમે કોઈપણ સમયે સંમતિ પાછી ખેંચી શકો છો, ડેટા નિકાસ કરી શકો છો અથવા કાઢી નાખી શકો છો.",
    consentWithdrawalLabel: "સંમતિ પાછી ખેંચો અથવા ડેટા કાઢી નાખો",
    grievanceOfficerNote: "ફરિયાદોનો નિકાલ 90 દિવસની વૈધાનિક સમયમર્યાદામાં કરવામાં આવે છે.",
  },
  {
    code: "hi",
    englishName: "Hindi",
    nativeName: "हिन्दी",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP अधिनियम 2023 नियम 3 गोपनीयता एवं सहमति सूचना",
    noticeSummary:
      "Sara V4 केवल आपके खाते, एन्क्रिप्टेड BYOK कुंजी और संवाद डेटा को संसाधित करता है। आप किसी भी समय सहमति वापस ले सकते हैं, डेटा निर्यात कर सकते हैं, नामित व्यक्ति जोड़ सकते हैं या डेटा मिटा सकते हैं।",
    consentWithdrawalLabel: "सहमति वापस लें या डेटा मिटाएं",
    grievanceOfficerNote: "शिकायतों का समाधान 90 दिनों की वैधानिक समय-सीमा के भीतर किया जाता है।",
  },
  {
    code: "kn",
    englishName: "Kannada",
    nativeName: "ಕನ್ನಡ",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP ಕಾಯ್ದೆ 2023 ನಿಯಮ 3 ಗೌಪ್ಯತೆ ಮತ್ತು ಸಮ್ಮತಿ ಸೂಚನೆ",
    noticeSummary:
      "Sara V4 ನಿಮ್ಮ ಖಾತೆ, ಎನ್‌ಕ್ರಿಪ್ಟ್ ಮಾಡಿದ BYOK ಕೀ ಮತ್ತು ಸಂಭಾಷಣೆ ಡೇಟಾವನ್ನು ಮಾತ್ರ ಪ್ರಕ್ರಿಯೆಗೊಳಿಸುತ್ತದೆ. ನೀವು ಯಾವುದೇ ಸಮಯದಲ್ಲಿ ಸಮ್ಮತಿಯನ್ನು ಹಿಂಪಡೆಯಬಹುದು ಅಥವಾ ಡೇಟಾವನ್ನು ಅಳಿಸಬಹುದು.",
    consentWithdrawalLabel: "ಸಮ್ಮತಿ ಹಿಂಪಡೆಯಿರಿ ಅಥವಾ ಡೇಟಾ ಅಳಿಸಿ",
    grievanceOfficerNote: "ದೂರುಗಳನ್ನು 90 ದಿನಗಳ ಶಾಸನಬದ್ಧ ಅವಧಿಯೊಳಗೆ ಪರಿಹರಿಸಲಾಗುತ್ತದೆ.",
  },
  {
    code: "ks",
    englishName: "Kashmiri",
    nativeName: "کٲشُر",
    dir: "rtl",
    eighthSchedule: true,
    noticeHeadline: "DPDP قانوٗن 2023 قٲعدٕ 3 رازدٲری تہٕ رضا مندی ہُنٛد اطلاع",
    noticeSummary:
      "Sara V4 چھُ صِرِف تُہُنٛد اکاؤنٹ، اینکرپٹِڈ BYOK کی تہٕ کتھ باتھ ہُنٛد ڈیٹا استعمال کران۔ تُہؠ ہؠکِو کُنہِ تہِ وقتہٕ رضا مندی واپس نِتھ یا ڈیٹا مِٹٲوِتھ۔",
    consentWithdrawalLabel: "رضا مندی واپس نِیِو یا ڈیٹا مِٹٲوِو",
    grievanceOfficerNote: "شکایتن ہُنٛد حل 90 دۄہن اندر کرنہٕ چھُ یِوان۔",
  },
  {
    code: "kok",
    englishName: "Konkani",
    nativeName: "कोंकणी",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP कायदो 2023 नेम 3 गुप्तताय आनी संमती सुचोवणी",
    noticeSummary:
      "Sara V4 फकत तुमचें खातें, एनक्रिप्टेड BYOK की आनी संवादाचो डेटा प्रक्रिया करता। तुमी केन्नाय संमती परत घेवंक वा डेटा काडूंक शकतात।",
    consentWithdrawalLabel: "संमती परत घेयात वा डेटा काडात",
    grievanceOfficerNote: "कागाळींचो निवाडो 90 दिसांच्या कायदेशीर मुदतींत जाता।",
  },
  {
    code: "mai",
    englishName: "Maithili",
    nativeName: "मैथिली",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP अधिनियम 2023 नियम 3 गोपनीयता आ सहमति सूचना",
    noticeSummary:
      "Sara V4 केवल अहाँक खाता, एन्क्रिप्टेड BYOK की आ संवाद डेटा संसाधित करैत अछि। अहाँ कोनो समय सहमति वापस लऽ सकैत छी वा डेटा मेटा सकैत छी।",
    consentWithdrawalLabel: "सहमति वापस लियऽ वा डेटा मेटाउ",
    grievanceOfficerNote: "शिकायतक निवारण 90 दिनक वैधानिक अवधिमे कएल जाइत अछि।",
  },
  {
    code: "ml",
    englishName: "Malayalam",
    nativeName: "മലയാളം",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP നിയമം 2023 ചട്ടം 3 സ്വകാര്യതയും സമ്മതവും സംബന്ധിച്ച അറിയിപ്പ്",
    noticeSummary:
      "Sara V4 നിങ്ങളുടെ അക്കൗണ്ട്, എൻക്രിപ്റ്റ് ചെയ്ത BYOK കീ, സംഭാഷണ ഡാറ്റ എന്നിവ മാത്രമാണ് പ്രോസസ്സ് ചെയ്യുന്നത്. നിങ്ങൾക്ക് എപ്പോൾ വേണമെങ്കിലും സമ്മതം പിൻവലിക്കാനോ ഡാറ്റ മായ്ക്കാനോ കഴിയും.",
    consentWithdrawalLabel: "സമ്മതം പിൻവലിക്കുക അല്ലെങ്കിൽ ഡാറ്റ മായ്ക്കുക",
    grievanceOfficerNote: "പരാതികൾ 90 ദിവസത്തെ നിയമപരമായ സമയപരിധിക്കുള്ളിൽ പരിഹരിക്കുന്നു.",
  },
  {
    code: "mni",
    englishName: "Manipuri",
    nativeName: "মৈতৈলোন্",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP আইন ২০২৩ রুল ৩ লনাইবা অমসুং য়াবা খঙহনবা",
    noticeSummary:
      "Sara V4 না নহাক্কী একাউন্ত, এনক্রিপ্ত তৌরবা BYOK কী অমসুং ৱারী-ৱাতাইগী দেতা খক্তমক শীজিন্নৈ। নহাক্না মতম অমত্তদা য়াবা লৌথোকপা নত্ত্রগা দেতা মুত্থৎপা য়াগনি।",
    consentWithdrawalLabel: "য়াবা লৌথোকউ নত্ত্রগা দেতা মুত্থৎউ",
    grievanceOfficerNote: "ৱাকৎশিং নুমিৎ ৯০গী মনুংদা লোইশিনগনি।",
  },
  {
    code: "mr",
    englishName: "Marathi",
    nativeName: "मराठी",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP कायदा २०२३ नियम ३ गोपनीयता व संमती सूचना",
    noticeSummary:
      "Sara V4 केवळ तुमचे खाते, एन्क्रिप्टेड BYOK की आणि संभाषण डेटावर प्रक्रिया करते. तुम्ही कधीही संमती मागे घेऊ शकता, डेटा निर्यात करू शकता किंवा मिटवू शकता.",
    consentWithdrawalLabel: "संमती मागे घ्या किंवा डेटा मिटवा",
    grievanceOfficerNote: "तक्रारींचे निवारण ९० दिवसांच्या वैधानिक मुदतीत केले जाते.",
  },
  {
    code: "ne",
    englishName: "Nepali",
    nativeName: "नेपाली",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP ऐन २०२३ नियम ३ गोपनीयता र सहमति सूचना",
    noticeSummary:
      "Sara V4 ले तपाईंको खाता, इन्क्रिप्टेड BYOK कुञ्जी र संवाद डेटा मात्र प्रशोधन गर्दछ। तपाईंले जुनसुकै बेला सहमति फिर्ता लिन वा डेटा मेटाउन सक्नुहुन्छ।",
    consentWithdrawalLabel: "सहमति फिर्ता लिनुहोस् वा डेटा मेटाउनुहोस्",
    grievanceOfficerNote: "गुनासोहरू ९० दिनको कानुनी समयसीमाभित्र समाधान गरिन्छन्।",
  },
  {
    code: "or",
    englishName: "Odia",
    nativeName: "ଓଡ଼ିଆ",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP ଆଇନ ୨୦୨୩ ନିୟମ ୩ ଗୋପନୀୟତା ଏବଂ ସମ୍ମତି ସୂଚନା",
    noticeSummary:
      "Sara V4 କେବଳ ଆପଣଙ୍କର ଆକାଉଣ୍ଟ୍, ଏନକ୍ରିପ୍ଟ ହୋଇଥିବା BYOK କି ଏବଂ କଥୋପକଥନ ଡାଟା ପ୍ରକ୍ରିୟାକରଣ କରେ। ଆପଣ ଯେକୌଣସି ସମୟରେ ସମ୍ମତି ପ୍ରତ୍ୟାହାର କିମ୍ବା ଡାଟା ବିଲୋପ କରିପାରିବେ।",
    consentWithdrawalLabel: "ସମ୍ମତି ପ୍ରତ୍ୟାହାର କିମ୍ବା ଡାଟା ବିଲୋପ କରନ୍ତୁ",
    grievanceOfficerNote: "ଅଭିଯୋଗଗୁଡ଼ିକ ୯୦ ଦିନର ବୈଧାନିକ ସମୟସୀମା ମଧ୍ୟରେ ସମାଧାନ କରାଯାଏ।",
  },
  {
    code: "pa",
    englishName: "Punjabi",
    nativeName: "ਪੰਜਾਬੀ",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP ਐਕਟ 2023 ਨਿਯਮ 3 ਗੋਪਨੀਯਤਾ ਅਤੇ ਸਹਿਮਤੀ ਸੂਚਨਾ",
    noticeSummary:
      "Sara V4 ਸਿਰਫ਼ ਤੁਹਾਡੇ ਖਾਤੇ, ਐਨਕ੍ਰਿਪਟਡ BYOK ਕੁੰਜੀ ਅਤੇ ਗੱਲਬਾਤ ਦੇ ਡੇਟਾ ਦੀ ਪ੍ਰਕਿਰਿਆ ਕਰਦਾ ਹੈ। ਤੁਸੀਂ ਕਿਸੇ ਵੀ ਸਮੇਂ ਸਹਿਮਤੀ ਵਾਪਸ ਲੈ ਸਕਦੇ ਹੋ ਜਾਂ ਡੇਟਾ ਮਿਟਾ ਸਕਦੇ ਹੋ।",
    consentWithdrawalLabel: "ਸਹਿਮਤੀ ਵਾਪਸ ਲਓ ਜਾਂ ਡੇਟਾ ਮਿਟਾਓ",
    grievanceOfficerNote: "ਸ਼ਿਕਾਇਤਾਂ ਦਾ ਨਿਪਟਾਰਾ 90 ਦਿਨਾਂ ਦੀ ਕਾਨੂੰਨੀ ਸਮਾਂ-ਸੀਮਾ ਅੰਦਰ ਕੀਤਾ ਜਾਂਦਾ ਹੈ।",
  },
  {
    code: "sa",
    englishName: "Sanskrit",
    nativeName: "संस्कृतम्",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP अधिनियमः २०२३ नियमः ३ गोपनीयता-सम्मति-सूचना",
    noticeSummary:
      "Sara V4 केवलं भवतः खातं, गूढलेखित-BYOK-कुञ्चिकां, संवाददत्तांशं च संसाधयति। भवान् कदापि सम्मतिं प्रत्याहर्तुं दत्तांशं वा लोपयितुं शक्नोति।",
    consentWithdrawalLabel: "सम्मतिं प्रत्याहरतु दत्तांशं वा लोपयतु",
    grievanceOfficerNote: "अभियोगानां निवारणं ९० दिवसानां विधिसमयसीमायां क्रियते।",
  },
  {
    code: "sat",
    englishName: "Santali",
    nativeName: "ᱥᱟᱱᱛᱟᱲᱤ",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP ᱟᱹᱱ 2023 ᱱᱤᱭᱚᱢ 3 ᱩᱠᱩ ᱟᱨ ᱥᱟᱹᱦᱤ ᱥᱟᱸᱫᱮᱥ",
    noticeSummary:
      "Sara V4 ᱫᱚ ᱟᱢᱟᱜ ᱮᱠᱟᱣᱩᱱᱴ, ᱮᱱᱠᱨᱤᱯᱴᱮᱰ BYOK ᱠᱤ ᱟᱨ ᱜᱟᱞᱢᱟᱨᱟᱣ ᱰᱮᱴᱟ ᱥᱩᱢᱩᱝ ᱮ ᱠᱟᱹᱢᱤᱭᱟ᱾ ᱟᱢ ᱡᱟᱦᱟᱸ ᱛᱤᱥ ᱜᱮ ᱥᱟᱹᱦᱤ ᱨᱩᱣᱟᱹᱲ ᱥᱮ ᱰᱮᱴᱟ ᱢᱮᱴᱟᱣ ᱫᱟᱲᱮᱭᱟᱜᱼᱟᱢ᱾",
    consentWithdrawalLabel: "ᱥᱟᱹᱦᱤ ᱨᱩᱣᱟᱹᱲ ᱥᱮ ᱰᱮᱴᱟ ᱢᱮᱴᱟᱣ",
    grievanceOfficerNote: "ᱟᱯᱚᱛᱤ ᱠᱚᱫᱚ 90 ᱢᱟᱦᱟ ᱵᱷᱤᱛᱨᱤ ᱨᱮ ᱥᱚᱞᱦᱮ ᱦᱩᱭᱩᱜᱼᱟ᱾",
  },
  {
    code: "sd",
    englishName: "Sindhi",
    nativeName: "سنڌي",
    dir: "rtl",
    eighthSchedule: true,
    noticeHeadline: "DPDP ايڪٽ 2023 قاعدو 3 رازداري ۽ رضامندي جو نوٽيس",
    noticeSummary:
      "Sara V4 صرف توهان جي اڪائونٽ، انڪرپٽڊ BYOK ڪي ۽ گفتگو جي ڊيٽا تي عمل ڪري ٿو. توهان ڪنهن به وقت رضامندي واپس وٺي سگهو ٿا يا ڊيٽا ختم ڪري سگهو ٿا.",
    consentWithdrawalLabel: "رضامندي واپس وٺو يا ڊيٽا ختم ڪريو",
    grievanceOfficerNote: "شڪايتون 90 ڏينهن جي قانوني مدي اندر حل ڪيون وينديون آهن.",
  },
  {
    code: "ta",
    englishName: "Tamil",
    nativeName: "தமிழ்",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP சட்டம் 2023 விதி 3 தனியுரிமை மற்றும் ஒப்புதல் அறிவிப்பு",
    noticeSummary:
      "Sara V4 உங்கள் கணக்கு, குறியாக்கப்பட்ட BYOK விசை மற்றும் உரையாடல் தரவை மட்டுமே செயலாக்குகிறது. நீங்கள் எப்போது வேண்டுமானாலும் ஒப்புதலைத் திரும்பப் பெறலாம் அல்லது தரவை அழிக்கலாம்.",
    consentWithdrawalLabel: "ஒப்புதலைத் திரும்பப் பெறு அல்லது தரவை அழி",
    grievanceOfficerNote: "புகார்கள் 90 நாள் சட்டப்பூர்வ காலக்கெடுவிற்குள் தீர்க்கப்படும்.",
  },
  {
    code: "te",
    englishName: "Telugu",
    nativeName: "తెలుగు",
    dir: "ltr",
    eighthSchedule: true,
    noticeHeadline: "DPDP చట్టం 2023 నియమం 3 గోప్యత మరియు సమ్మతి నోటీసు",
    noticeSummary:
      "Sara V4 మీ ఖాతా, ఎన్‌క్రిప్ట్ చేసిన BYOK కీ మరియు సంభాషణ డేటాను మాత్రమే ప్రాసెస్ చేస్తుంది. మీరు ఎప్పుడైనా సమ్మతిని ఉపసంహరించుకోవచ్చు, డేటాను ఎగుమతి చేయవచ్చు లేదా తొలగించవచ్చు.",
    consentWithdrawalLabel: "సమ్మతిని ఉపసంహరించుకోండి లేదా డేటాను తొలగించండి",
    grievanceOfficerNote: "ఫిర్యాదులు 90 రోజుల చట్టబద్ధమైన గడువులోగా పరిష్కరించబడతాయి.",
  },
  {
    code: "ur",
    englishName: "Urdu",
    nativeName: "اردو",
    dir: "rtl",
    eighthSchedule: true,
    noticeHeadline: "DPDP ایکٹ 2023 قاعدہ 3 رازداری اور رضامندی کا نوٹس",
    noticeSummary:
      "Sara V4 صرف آپ کے اکاؤنٹ، انکرپٹڈ BYOK کلید اور گفتگو کے ڈیٹا پر کارروائی کرتا ہے۔ آپ کسی بھی وقت رضامندی واپس لے سکتے ہیں، ڈیٹا برآمد کر سکتے ہیں یا مٹا سکتے ہیں۔",
    consentWithdrawalLabel: "رضامندی واپس لیں یا ڈیٹا مٹائیں",
    grievanceOfficerNote: "شکایات کا ازالہ 90 دن کی قانونی مدت کے اندر کیا جاتا ہے۔",
  },
];

const LANGUAGE_MAP = new Map<string, DpdpLanguageSpec>(
  DPDP_SUPPORTED_LANGUAGES.map((lang) => [lang.code, lang])
);

export function getDpdpRule3Notice(langCode?: string): {
  version: string;
  language: DpdpLanguageSpec;
  supportedLanguageCount: number;
  eighthScheduleCount: number;
} {
  const normalized = (langCode ?? "en").trim().toLowerCase().split(/[-_]/)[0] ?? "en";
  const language = LANGUAGE_MAP.get(normalized) ?? LANGUAGE_MAP.get("en")!;
  return {
    version: DPDP_RULE3_NOTICE_VERSION,
    language,
    supportedLanguageCount: DPDP_SUPPORTED_LANGUAGES.length,
    eighthScheduleCount: DPDP_SUPPORTED_LANGUAGES.filter((l) => l.eighthSchedule).length,
  };
}

export interface DpdpNomineeRecord {
  userId: string;
  nomineeName: string;
  relationship: string;
  contactEmail: string;
  contactPhone?: string;
  updatedAt: string;
}

export class DpdpNomineeRegistry {
  private readonly store = new Map<string, DpdpNomineeRecord>();

  getNominee(userId: string): DpdpNomineeRecord | null {
    const rec = this.store.get(userId);
    return rec ? { ...rec } : null;
  }

  setNominee(
    userId: string,
    input: {
      nomineeName: string;
      relationship: string;
      contactEmail: string;
      contactPhone?: string;
    },
    nowMs = Date.now()
  ): DpdpNomineeRecord {
    const record: DpdpNomineeRecord = {
      userId,
      nomineeName: input.nomineeName.trim(),
      relationship: input.relationship.trim(),
      contactEmail: input.contactEmail.trim().toLowerCase(),
      ...(input.contactPhone?.trim() ? { contactPhone: input.contactPhone.trim() } : {}),
      updatedAt: new Date(nowMs).toISOString(),
    };
    this.store.set(userId, record);
    return { ...record };
  }

  revokeNominee(userId: string): boolean {
    return this.store.delete(userId);
  }
}

export type GrievanceStatus = "open" | "in_review" | "resolved" | "escalated_dpbi";

export interface DpdpGrievanceTicket {
  id: string;
  userId: string;
  category: "consent" | "erasure" | "access" | "breach" | "nominee" | "other";
  summary: string;
  status: GrievanceStatus;
  createdAt: string;
  slaDueAt: string;
  resolvedAt?: string;
}

export class DpdpGrievanceTracker {
  private readonly tickets = new Map<string, DpdpGrievanceTicket[]>();

  createTicket(
    userId: string,
    input: {
      category: DpdpGrievanceTicket["category"];
      summary: string;
    },
    nowMs = Date.now()
  ): DpdpGrievanceTicket {
    const slaDueMs = nowMs + DPDP_GRIEVANCE_SLA_DAYS * 24 * 60 * 60 * 1_000;
    const ticket: DpdpGrievanceTicket = {
      id: `grv_${crypto.randomUUID().slice(0, 12)}`,
      userId,
      category: input.category,
      summary: input.summary.trim(),
      status: "open",
      createdAt: new Date(nowMs).toISOString(),
      slaDueAt: new Date(slaDueMs).toISOString(),
    };
    const existing = this.tickets.get(userId) ?? [];
    existing.unshift(ticket);
    this.tickets.set(userId, existing);
    return { ...ticket };
  }

  listTickets(userId: string): DpdpGrievanceTicket[] {
    return (this.tickets.get(userId) ?? []).map((t) => ({ ...t }));
  }

  evaluateSla(
    ticket: DpdpGrievanceTicket,
    nowMs = Date.now()
  ): {
    daysRemaining: number;
    breached: boolean;
    approachingDeadline: boolean;
  } {
    if (ticket.status === "resolved") {
      return { daysRemaining: 0, breached: false, approachingDeadline: false };
    }
    const dueMs = Date.parse(ticket.slaDueAt);
    const diffMs = dueMs - nowMs;
    const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1_000));
    return {
      daysRemaining: Math.max(0, daysRemaining),
      breached: diffMs < 0,
      approachingDeadline: diffMs >= 0 && daysRemaining <= 10,
    };
  }
}

export interface PreErasureWarningEvaluation {
  status: "active" | "warning_window_48h" | "erasure_due";
  scheduledErasureAt: string;
  hoursUntilErasure: number;
  shouldSend48hNotice: boolean;
}

/**
 * Evaluates DPDP Rules 2025 Rule 8 mandatory 48-hour pre-erasure inactivity warning.
 */
export function evaluatePreErasureWarning(params: {
  lastActiveAtMs: number;
  nowMs?: number;
  retentionDays?: number;
  warningHours?: number;
}): PreErasureWarningEvaluation {
  const nowMs = params.nowMs ?? Date.now();
  const retentionDays = Math.max(
    1,
    Math.floor(params.retentionDays ?? DPDP_DEFAULT_INACTIVITY_RETENTION_DAYS)
  );
  const warningHours = Math.max(
    1,
    Math.floor(params.warningHours ?? DPDP_PRE_ERASURE_WARNING_HOURS)
  );

  const erasureAtMs = params.lastActiveAtMs + retentionDays * 24 * 60 * 60 * 1_000;
  const remainingMs = erasureAtMs - nowMs;
  const hoursUntilErasure = Math.max(0, Math.round((remainingMs / (60 * 60 * 1_000)) * 10) / 10);

  if (remainingMs <= 0) {
    return {
      status: "erasure_due",
      scheduledErasureAt: new Date(erasureAtMs).toISOString(),
      hoursUntilErasure: 0,
      shouldSend48hNotice: false,
    };
  }

  if (hoursUntilErasure <= warningHours) {
    return {
      status: "warning_window_48h",
      scheduledErasureAt: new Date(erasureAtMs).toISOString(),
      hoursUntilErasure,
      shouldSend48hNotice: true,
    };
  }

  return {
    status: "active",
    scheduledErasureAt: new Date(erasureAtMs).toISOString(),
    hoursUntilErasure,
    shouldSend48hNotice: false,
  };
}

/**
 * Serverless-safe Postgres/SQLite persistent DPDP Rule 14 Nominee store.
 */
export class PersistentDpdpNomineeStore {
  private tableReady: Promise<void> | null = null;

  private ensureSqliteTable(db: DatabaseClient): Promise<void> {
    if (getDatabaseDriverName() === "postgres") return Promise.resolve();
    if (!this.tableReady) {
      this.tableReady = db
        .run(
          `CREATE TABLE IF NOT EXISTS dpdp_nominees (
             user_id TEXT PRIMARY KEY,
             nominee_name TEXT NOT NULL,
             relationship TEXT NOT NULL,
             contact_email TEXT NOT NULL,
             contact_phone TEXT,
             updated_at TEXT NOT NULL
           )`
        )
        .then(() => undefined)
        .catch((err) => {
          this.tableReady = null;
          throw err;
        });
    }
    return this.tableReady;
  }

  async getNominee(userId: string, db?: DatabaseClient): Promise<DpdpNomineeRecord | null> {
    const client = db ?? getDatabaseClient();
    await this.ensureSqliteTable(client);
    const row = await client.get<{
      user_id: string;
      nominee_name: string;
      relationship: string;
      contact_email: string;
      contact_phone: string | null;
      updated_at: string;
    }>(
      `SELECT user_id, nominee_name, relationship, contact_email, contact_phone, updated_at
       FROM dpdp_nominees WHERE user_id = ?`,
      [userId]
    );
    if (!row) return null;
    return {
      userId: row.user_id,
      nomineeName: row.nominee_name,
      relationship: row.relationship,
      contactEmail: row.contact_email,
      ...(row.contact_phone ? { contactPhone: row.contact_phone } : {}),
      updatedAt: row.updated_at,
    };
  }

  async setNominee(
    userId: string,
    input: {
      nomineeName: string;
      relationship: string;
      contactEmail: string;
      contactPhone?: string;
    },
    nowMs = Date.now(),
    db?: DatabaseClient
  ): Promise<DpdpNomineeRecord> {
    const client = db ?? getDatabaseClient();
    await this.ensureSqliteTable(client);
    const record: DpdpNomineeRecord = {
      userId,
      nomineeName: input.nomineeName.trim(),
      relationship: input.relationship.trim(),
      contactEmail: input.contactEmail.trim().toLowerCase(),
      ...(input.contactPhone?.trim() ? { contactPhone: input.contactPhone.trim() } : {}),
      updatedAt: new Date(nowMs).toISOString(),
    };
    await client.run(
      `INSERT INTO dpdp_nominees (user_id, nominee_name, relationship, contact_email, contact_phone, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET
         nominee_name = excluded.nominee_name,
         relationship = excluded.relationship,
         contact_email = excluded.contact_email,
         contact_phone = excluded.contact_phone,
         updated_at = excluded.updated_at`,
      [
        record.userId,
        record.nomineeName,
        record.relationship,
        record.contactEmail,
        record.contactPhone ?? null,
        record.updatedAt,
      ]
    );
    return record;
  }
}

/**
 * Serverless-safe Postgres/SQLite persistent DPDP 90-day Grievance Tracker.
 */
export class PersistentDpdpGrievanceStore {
  private tableReady: Promise<void> | null = null;

  private ensureSqliteTable(db: DatabaseClient): Promise<void> {
    if (getDatabaseDriverName() === "postgres") return Promise.resolve();
    if (!this.tableReady) {
      this.tableReady = db
        .run(
          `CREATE TABLE IF NOT EXISTS dpdp_grievances (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             category TEXT NOT NULL,
             summary TEXT NOT NULL,
             status TEXT NOT NULL DEFAULT 'open',
             created_at TEXT NOT NULL,
             sla_due_at TEXT NOT NULL,
             resolved_at TEXT
           )`
        )
        .then(() => undefined)
        .catch((err) => {
          this.tableReady = null;
          throw err;
        });
    }
    return this.tableReady;
  }

  async createTicket(
    userId: string,
    input: { category: DpdpGrievanceTicket["category"]; summary: string },
    nowMs = Date.now(),
    db?: DatabaseClient
  ): Promise<DpdpGrievanceTicket> {
    const client = db ?? getDatabaseClient();
    await this.ensureSqliteTable(client);
    const slaDueMs = nowMs + DPDP_GRIEVANCE_SLA_DAYS * 24 * 60 * 60 * 1_000;
    const ticket: DpdpGrievanceTicket = {
      id: `grv_${crypto.randomUUID().slice(0, 12)}`,
      userId,
      category: input.category,
      summary: input.summary.trim(),
      status: "open",
      createdAt: new Date(nowMs).toISOString(),
      slaDueAt: new Date(slaDueMs).toISOString(),
    };
    await client.run(
      `INSERT INTO dpdp_grievances (id, user_id, category, summary, status, created_at, sla_due_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ticket.id,
        ticket.userId,
        ticket.category,
        ticket.summary,
        ticket.status,
        ticket.createdAt,
        ticket.slaDueAt,
        null,
      ]
    );
    return ticket;
  }

  async listTickets(userId: string, db?: DatabaseClient): Promise<DpdpGrievanceTicket[]> {
    const client = db ?? getDatabaseClient();
    await this.ensureSqliteTable(client);
    const rows = await client.all<{
      id: string;
      user_id: string;
      category: DpdpGrievanceTicket["category"];
      summary: string;
      status: GrievanceStatus;
      created_at: string;
      sla_due_at: string;
      resolved_at: string | null;
    }>(
      `SELECT id, user_id, category, summary, status, created_at, sla_due_at, resolved_at
       FROM dpdp_grievances WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
      [userId]
    );
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      category: row.category,
      summary: row.summary,
      status: row.status,
      createdAt: row.created_at,
      slaDueAt: row.sla_due_at,
      ...(row.resolved_at ? { resolvedAt: row.resolved_at } : {}),
    }));
  }
}

export const defaultNomineeRegistry = new DpdpNomineeRegistry();
export const defaultGrievanceTracker = new DpdpGrievanceTracker();
export const persistentNomineeStore = new PersistentDpdpNomineeStore();
export const persistentGrievanceStore = new PersistentDpdpGrievanceStore();
