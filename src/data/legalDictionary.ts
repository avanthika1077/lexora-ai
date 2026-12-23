import type { LegalDictionaryEntry } from '../lib/types';

export const CORE_LEGAL_DICTIONARY: LegalDictionaryEntry[] = [
  {
    term: 'Indemnity',
    simpleDefinition:
      'A promise to pay for someone else’s loss, damage, or legal cost if a specific problem happens.',
    everydayExample:
      'If a freelancer accidentally uses a copyrighted photo and the client gets sued, an indemnity clause can require the freelancer to cover the client’s legal fees.',
    teluguExplanation:
      'ఒక నిర్దిష్ట సమస్య వల్ల ఎదుటి వ్యక్తికి జరిగిన నష్టం లేదా చట్టపరమైన ఖర్చులను భరిస్తానని ఇచ్చే హామీని ఇండెమ్నిటీ (నష్టపరిహార హామీ) అంటారు.',
    hindiExplanation:
      'किसी विशेष समस्या के कारण दूसरे पक्ष को हुए नुकसान या कानूनी खर्च की भरपाई करने का वादा क्षतिपूर्ति (इंडेम्निटी) कहलाता है।',
  },
  {
    term: 'Liability',
    simpleDefinition:
      'Legal or financial responsibility for paying for damages, debts, or injuries caused by something.',
    everydayExample:
      'If you break a window in a rented apartment through carelessness, liability means you are responsible for paying to repair it.',
    teluguExplanation:
      'ఏదైనా నష్టం, అప్పు లేదా గాయానికి చట్టపరంగా మరియు ఆర్థికంగా బాధ్యత వహించడాన్ని లయబిలిటీ (బాధ్యత) అంటారు.',
    hindiExplanation:
      'किसी नुकसान, कर्ज या क्षति के लिए कानूनी या आर्थिक रूप से जिम्मेदार होना दायित्व (लायबिलिटी) कहलाता है।',
  },
  {
    term: 'Jurisdiction',
    simpleDefinition:
      'Which city, state, or country’s courts have the authority to hear a legal disagreement about the contract.',
    everydayExample:
      'A contract signed online may say only the courts in Hyderabad can decide disputes, even if one party lives in another city.',
    teluguExplanation:
      'ఒప్పందంపై వివాదం ఏర్పడితే ఏ నగరం లేదా రాష్ట్ర కోర్టు దాన్ని విచారించే అధికారం కలిగి ఉందో తెలిపేదే జ్యూరిస్‌డిక్షన్ (అధికార పరిధి).',
    hindiExplanation:
      'किसी विवाद पर किस शहर, राज्य या देश की अदालत सुनवाई कर सकती है, उस अधिकार क्षेत्र को ज्यूरिसडिक्शन कहा जाता है।',
  },
  {
    term: 'Arbitration',
    simpleDefinition:
      'A private way to resolve a dispute using a neutral referee (arbitrator) instead of going to a regular court.',
    everydayExample:
      'Instead of waiting years in court over a service fee dispute, both sides present their evidence to an agreed arbitrator who makes a binding decision.',
    teluguExplanation:
      'సాధారణ కోర్టుకు వెళ్లకుండా, ఇద్దరూ అంగీకరించిన తటస్థ మధ్యవర్తి (ఆర్బిట్రేటర్) ద్వారా వివాదాన్ని పరిష్కరించుకునే విధానాన్ని ఆర్బిట్రేషన్ అంటారు.',
    hindiExplanation:
      'सामान्य अदालत जाने के बजाय एक तटस्थ मध्यस्थ (आर्बिट्रेटर) के जरिए निजी रूप से विवाद सुलझाने की प्रक्रिया आर्बिट्रेशन कहलाती है।',
  },
  {
    term: 'Confidentiality',
    simpleDefinition:
      'A rule requiring you to keep private information shared during the agreement secret and not tell outsiders.',
    everydayExample:
      'An employee cannot share a company’s unreleased pricing sheet or customer list with a competitor.',
    teluguExplanation:
      'ఒప్పందం సందర్భంగా తెలుసుకున్న రహస్య సమాచారాన్ని బయటి వ్యక్తులకు చెప్పకుండా గోప్యంగా ఉంచాలనే నిబంధన.',
    hindiExplanation:
      'समझौते के दौरान साझा की गई निजी या व्यावसायिक जानकारी को गुप्त रखने और दूसरों को न बताने का नियम।',
  },
  {
    term: 'Termination',
    simpleDefinition:
      'The formal ending of an agreement before or at its scheduled end date, usually following specific notice rules.',
    everydayExample:
      'A lease might require giving 30 days written notice before moving out so the termination is valid.',
    teluguExplanation:
      'నిర్ణీత నోటీసు నిబంధనలను పాటించి ఒప్పందాన్ని అధికారికంగా ముగించడాన్ని టెర్మినేషన్ (రద్దు/ముగింపు) అంటారు.',
    hindiExplanation:
      'तय सूचना नियमों का पालन करते हुए किसी समझौते को औपचारिक रूप से समाप्त करना टर्मिनेशन कहलाता है।',
  },
  {
    term: 'Breach of Contract',
    simpleDefinition:
      'Breaking a promise or failing to follow an agreed rule written inside a contract without a valid excuse.',
    everydayExample:
      'If a vendor agrees to deliver goods on the 1st of the month and never delivers them, that is a breach of contract.',
    teluguExplanation:
      'ఒప్పందంలో రాసుకున్న నిబంధనను సరైన కారణం లేకుండా ఉల్లంఘించడం లేదా పాటించకపోవడాన్ని ఒప్పంద ఉల్లంఘన అంటారు.',
    hindiExplanation:
      'बिना किसी उचित कारण के अनुबंध में लिखी शर्त या वादे को तोड़ना या पूरा न करना अनुबंध भंग कहलाता है।',
  },
  {
    term: 'Force Majeure',
    simpleDefinition:
      'Extraordinary, uncontrollable events (like floods, earthquakes, or wars) that can temporarily excuse someone from fulfilling a contract.',
    everydayExample:
      'If a severe cyclone closes all roads and delays a shipment, a force majeure clause may pause late-delivery penalties.',
    teluguExplanation:
      'వరదలు, భూకంపాలు లేదా యుద్ధాలు వంటి నియంత్రణకు అందని అసాధారణ పరిస్థితులు ఏర్పడినప్పుడు ఒప్పంద బాధ్యతల నుండి తాత్కాలిక మినహాయింపు ఇచ్చే నిబంధన.',
    hindiExplanation:
      'बाढ़, भूकंप या युद्ध जैसी अप्रत्याशित और नियंत्रण से बाहर की घटनाएँ, जो अनुबंध पूरा करने में अस्थायी छूट दे सकती हैं।',
  },
  {
    term: 'Consideration',
    simpleDefinition:
      'Something of value exchanged between the parties (such as money, services, or goods) that makes a contract real.',
    everydayExample:
      'In a rental lease, the landlord gives the apartment to live in and the tenant pays monthly rent—both are consideration.',
    teluguExplanation:
      'ఒప్పందం కోసం ఇరుపక్షాలు ఒకరికొకరు ఇచ్చిపుచ్చుకునే విలువైనది (డబ్బు, సేవ లేదా వస్తువు) కన్సిడరేషన్ అంటారు.',
    hindiExplanation:
      'समझौते के तहत दोनों पक्षों के बीच जो मूल्यवान चीज (पैसा, सेवा या वस्तु) आदान-प्रदान की जाती है, उसे प्रतिफल (कंसीडरेशन) कहते हैं।',
  },
  {
    term: 'Non-disclosure',
    simpleDefinition:
      'A binding promise not to reveal sensitive ideas, documents, trade secrets, or business plans to anyone outside the agreement.',
    everydayExample:
      'Before pitching a new app idea to a developer, a founder often asks them to sign a Non-Disclosure Agreement (NDA).',
    teluguExplanation:
      'వ్యాపార ప్రణాళికలు, కొత్త ఆలోచనలు లేదా రహస్య పత్రాలను ఇతరులకు వెల్లడించకూడదని ఇచ్చే రాతపూర్వక హామీ (NDA).',
    hindiExplanation:
      'संवेदनशील विचारों, दस्तावेजों या व्यावसायिक योजनाओं को बाहर किसी से साझा न करने का औपचारिक वादा।',
  },
  {
    term: 'Lock-in Period',
    simpleDefinition:
      'A fixed minimum time during which neither side (or one side) can cancel the agreement without paying a penalty.',
    everydayExample:
      'A 12-month apartment lease with a 6-month lock-in means leaving after 4 months may cost you your deposit or remaining rent.',
    teluguExplanation:
      'జరిమానా లేకుండా ఒప్పందాన్ని రద్దు చేసుకోలేని కనీస తప్పనిసరి కాలాన్ని లాక్-ఇన్ పీరియడ్ అంటారు.',
    hindiExplanation:
      'वह न्यूनतम अनिवार्य अवधि जिसके दौरान बिना जुर्माना दिए समझौता समाप्त नहीं किया जा सकता।',
  },
  {
    term: 'Security Deposit',
    simpleDefinition:
      'Upfront money held safely by one party (often a landlord) to cover unpaid dues or damage, refundable when conditions are met.',
    everydayExample:
      'Paying two months’ rent as a security deposit when moving in, which is returned after inspection when you leave.',
    teluguExplanation:
      'నష్టం లేదా బకాయిలను కవర్ చేయడానికి ముందస్తుగా ఇచ్చే తిరిగి చెల్లించదగిన భద్రతా మొత్తాన్ని సెక్యూరిటీ డిపాజిట్ అంటారు.',
    hindiExplanation:
      'नुकसान या बकाया राशि की सुरक्षा के लिए पहले जमा किया जाने वाला पैसा, जो शर्तें पूरी होने पर लौटाया जाता है।',
  },
];
