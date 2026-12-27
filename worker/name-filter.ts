import BareunMal from "bareun-mal";

// Kept on the server: both sites share it, and the word list never ships to the browser.
// Exceptions sit next to each word because Korean names run together: "시발점", "다시바다", "처음부터".
const KOREAN = [
  // Swearing
  /[시씨쉬씌싀쒸][이ㅣ]*발(?!점|역|레|라|자|표|전|견|명|끝)/, /[시씨쉬씌싀쒸][이ㅣ]*빨(?!리|래|간|강)/, /[시씨쉬씌싀쒸][이ㅣ]*벌(?!레|꿀|집|써)/, /[시씨쉬씌싀쒸][이ㅣ]*[팔펄](?!찌|다|고|기|레)/,
  /(?<![다역택혹도접몇])[시씨][이ㅣ]*바(?!견|이누|개|강|멍|스|타|람|다|나|삭|꿔|라|닥|위|로|른|보|늘|지|퀴|구|이올)/,
  /[시씨]ㅂ|[ㅅㅆ][발빨벌]|ㅆ바|ㅅㅂ|ㅆㅂ|ㅂㅅ|ㅄ|ㅈㄹ|ㅈㄴ|ㄴㄱㅁ|ㅗㅗ|ㅈ[같까]/, /[병븅][ㅅ신](?!고)|ㅂ신/, /[지쥐즤]랄/, /존나|좆|좃|졷|좇|족까|조까(?!치)/,
  /(?:새끼|쌔끼|쉐끼|섀끼|새키|색히)(?!손|발|고양|강아|곰|사자|오리|여우|토끼|돼지|호랑|판다|펭귄|양|늑대|줄|읗)/, /색끼(?!리)|개색기|개쉐|개섀/, /씹(?!는|어|기|다|을|던|고)/,
  /썅|쌍[년놈]|미친[년놈]|잡년|창[년](?!도|월)|창[녀놈]|개년(?!계|간|도)|화냥|매춘|호로[새자]/, /느금|느개비|(?<!미)니미(?!츠)|니[애에]미|[애에]미(?:없|뒤|창)|애비없|엠창|엠생/,
  // Sexual
  /(?<!웨)[섹쎅](?!션|터|시|토|트|타)|[색쌕]ㅅ|[색쌕]스(?!폰|혼)|세[엑액]스/,
  /(?<![남여혼감과의부제모진타한글숫안잠못환])자지(?!마|말|않|못|요|도|는|러)|자쥐|쟈지|자ㅈ$/,
  /(?<![바안해가나못아어써와켜사돌펴다려겨쳐혀여져라울깔정일화춰])보지(?!마|만|말|않|못|요|도|는)|보쥐|뵤지|봊|보ㅈ$/,
  /[흑흙](?:두|뚜)(?!더|꺼|루|건|부|유)|(?<![마방사당])귀두(?!라)|잠지|불알|부랄|붕알/, /(?<![처마소녹다])음(?:부(?!터|분|자)|경)/,
  /(?<![감과의남여모른흰눈])자위(?!대|권)/, /딸딸이|딸치|야동|야설|[포뽀]르노|강간|윤간|성교(?!육)|성폭|성추행|몰카|콘돔|정액(?!제|권)|애액|오르가[즘슴]|유두|젖(?:꼭|탱|가)|빨통|슴가|떡치|따먹(?!기)|조건만남|후장|항문|로리콘|쇼타콘|(?<!토)페도(?!라)/,
  /(?:안|속|입|얼굴)에다?가?[싸쌀쌌](?!인|움|우)|질싸|[빨핥]아[줘주]|박아[줘주]|가랑이|벗어[줘주]/,
  /딸딸(?!기)|펠라(?!즈|피)|커닐|쥬지|뷰지|보징|[자보]댕이|꼬[츄튜]|떡감|노콘|질주름|애널(?!리)|섹무새|육변기|오나홀|(?<!메)야스(?:하|각|$)/, /[슈쓰]발(?!리)|개쉑|병쉰|좋까|씌발|느그[엄어애]/,
  // Hate and self-harm
  /한남충|김치녀|된장녀|맘충|틀딱|급식충|짱깨|쪽바리|깜둥이|니그로|전라디언|히틀러/, /(?<![생매])일베(?!리)/, /(?<![남여감과])자살/,
];

const MIXED = /[시씨]8|c[8발]|18[놈새]|10새/;

const LATIN = [
  /fu+c?k|fck|shit(?!a)|bitch|nigg(?:er|a)|porn|penis|vagina|pussy|(?<!s)cunt|dickhead|bigdick|cocksuck|bigcock|whore|slut|hitler|nazi|faggot|jizz|boobs|dildo|hentai|asshole|blowjob|handjob|milf|retard/,
  /(?<!e|es|us|dle|uni)sex(?!t)/, /^(?:dick|cock|anal|rape|rapist|ass|cum|jaji|boji|jonna|wkwl)$/,
  /^(?:b[o0]|ja|za)(?:g|ji|zi|jee)$/,
  // Romanized Korean, and Korean typed with the keyboard left in English.
  /s+h?i+[bv]al(?!d)|b[yu]+ngsh?in|gaesaekk?i|tlqkf|qudtls|(?<!qk)qhwl|tprtm|wlfkf|whssk/,
];

// bareun-mal (MIT) knows far more words; the lists above cover the names it lets through.
// Below 0.8 it reports mild slang such as "꺼져", which stays allowed.
let library: BareunMal | undefined;
const knownWord = (name: string) => (library ??= new BareunMal({ preset: "ko-en", threshold: .8, exceptions: ["색끼리", "페도라", "rotor", "버팔로", "보지만", "웨섹스", "슈발리에", "qkqhwl"] })).checkSync(name).isProfane;

const LEADING = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const LOOKALIKE: Record<string, string> = { а: "a", е: "e", о: "o", с: "c", р: "p", х: "x", у: "y", і: "i", ѕ: "s", 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t" };

/** NFKC joins jamo typed apart (ㅅㅣ → 시); whatever stays apart goes back to its keyboard form. */
const fold = (name: string) => name.replace(/[\u115f\u1160\u3164\uffa0]/g, "").normalize("NFKC").toLowerCase()
  .replace(/\u1121/g, "ㅄ")
  .replace(/[\u1100-\u1112]/g, letter => LEADING[letter.charCodeAt(0) - 0x1100]!)
  .replace(/[\u1161-\u1175]/g, letter => String.fromCharCode(letter.charCodeAt(0) - 0x1161 + 0x314f))
  .replace(/[^\p{L}\p{N}]/gu, "");

const KEYS = "rRseEfaqQtTdwWczxvg", VOWEL_KEYS = ["k", "o", "i", "O", "j", "p", "u", "P", "h", "hk", "ho", "hl", "y", "n", "nj", "np", "nl", "b", "m", "ml", "l"];
const TAIL_KEYS = ["", "r", "R", "rt", "s", "sw", "sg", "e", "f", "fr", "fa", "fq", "ft", "fx", "fv", "fg", "a", "q", "qt", "t", "T", "d", "w", "c", "z", "x", "v", "g"];
const TYPED = /([rRseEfaqQtTdwWczxvg])(hk|ho|hl|nj|np|nl|ml|[koiOjpuPhynbml])((?:rt|sw|sg|fr|fa|fq|ft|fx|fv|fg|qt|[rRsefaqtTdwczxvg])(?![koiOjpuPhynbml]))?/g;
/** What was meant when Korean is typed with the keyboard left in English. Empty unless every letter fits. */
function typedKorean(name: string) {
  const letters = name.replace(/[^A-Za-z]/g, "");
  for (const text of [letters, letters.toLowerCase()]) {
    // A final pair such as "rt" splits when a vowel follows it, which the lookahead retries as a single letter.
    const korean = text.replace(TYPED, (_, lead: string, vowel: string, tail = "") =>
      String.fromCharCode(0xac00 + (KEYS.indexOf(lead) * 21 + VOWEL_KEYS.indexOf(vowel)) * 28 + TAIL_KEYS.indexOf(tail)));
    if (korean && !/[a-z]/i.test(korean)) return korean;
  }
  return "";
}

const SOUNDS: [RegExp, string][] = [[/ssi|ssy/g, "씨"], [/shi|si/g, "시"], [/bal|val/g, "발"], [/ba[rl]?/g, "바"], [/b[o0]/g, "보"], [/[jz]a/g, "자"], [/[jz]i|g/g, "지"], [/sex/g, "섹스"], [/se[ckx]/g, "섹"], [/byung/g, "병"]];
/** Latin letters read aloud, only where they are mixed into Hangul: "Bo지" → "보지". */
const mixedKorean = (text: string) => /\p{Script=Hangul}/u.test(text) && /[a-z]/.test(text) ? SOUNDS.reduce((result, [sound, korean]) => result.replace(sound, korean), text) : "";

/** Other ways to read a name, for the lists here and for the AI check. */
export const readings = (name: string) => [typedKorean(name), mixedKorean(fold(name))].filter(Boolean);

const squeeze = (text: string) => text.replace(/(.)\1+/gu, "$1");

/** True for names with swearing, sexual or hateful words, including common ways of disguising them. */
export function isBlockedName(name: string) {
  const text = fold(name);
  if (!text) return true;
  const korean = text.replace(/[^\p{Script=Hangul}]/gu, "");
  const latin = [text.replace(/[^a-z]/g, ""), [...text].map(letter => LOOKALIKE[letter] ?? letter).join("").replace(/[^a-z]/g, "")];
  const hit = (patterns: RegExp[], texts: string[]) => texts.some(value => patterns.some(pattern => pattern.test(value) || pattern.test(squeeze(value))));
  return MIXED.test(text) || hit(KOREAN, [korean, ...readings(name)]) || hit(LATIN, latin) || knownWord(name);
}
