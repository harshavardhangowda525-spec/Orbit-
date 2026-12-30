/**
 * Small talk: "hey, how are you buddy". Dex answers at once, without the laptop.
 * Only when the whole message is small talk: one word of work in it and it is a job. A bare "yes", "ok" or
 * "perfect" is never small talk, because it can be the go-ahead for what Dex did last.
 */
export type Talk = 'how' | 'who' | 'thanks' | 'praise' | 'wish' | 'night' | 'bye' | 'morning' | 'fine' | 'hello';

// The first kind found in this order is the one Dex answers.
const KINDS: [Talk, string][] = [
  ['how', `how (?:are|r) (?:you|u|ya)(?: doing| feeling)?|how(?: i|')?s (?:it going|life|everything|your day(?: going)?|things)|how have you been|how do you do|(?:what|wat)(?:'| i)?s ?up|w?h?assup|sup|kaise ho|kaise hain?(?: aap)?|(?:aap )?kaise hain|kya haa?l(?: hai| chal)?|kaisa hai|hegiddiy?a|hegiddira|hegiddeera|(?:आप |तुम |तू )?कैसे (?:हो|हैं|है)(?: आप| तुम)?|(?:आप |तुम )?कैसी (?:हो|हैं)|कैसा है|क्या हाल(?: है| चाल)?(?: है)?|(?:ನೀವು |ನೀನು )?ಹೇಗಿದ್ದೀರಾ?|(?:ನೀನು )?ಹೇಗಿದ್ದೀಯಾ?|ಹೇಗಿದ್ದೀರಿ|ಏನು ಸಮಾಚಾರ`],
  ['who', `who (?:are|r) (?:you|u)|what(?:'| i)?s your name|what can (?:you|u) do(?: for me)?|(?:aap |tum )?kaun ho|(?:आप |तुम )?कौन (?:हो|हैं)|(?:आप |तुम )?क्या कर सकते (?:हो|हैं)|(?:ನೀವು |ನೀನು )?ಯಾರು|(?:ನೀವು )?ಏನು ಮಾಡಬಹುದು`],
  ['thanks', `thanks?(?: you| u)?(?: (?:so|very) much| a lot| a ton)?|thanku|thnx|thx|tysm|ty|much appreciated|appreciate it|dhanya?vaa?da?(?:galu)?|shukriya|धन्यवाद|शुक्रिया|थैंक्स|थैंक यू|ಧನ್ಯವಾದ(?:ಗಳು)?|ಥ್ಯಾಂಕ್ಸ್`],
  ['praise', `(?:great|good|nice|awesome|amazing|excellent|super|fantastic) (?:job|work)|well done|(?:you(?:'| a)?re|u r) (?:the best|great|awesome|amazing|good|cool|so good|a star|a legend|a lifesaver)|(?:i )?love (?:you|u)|you rock|शाबाश|बहुत बढ़िया काम|ಶಭಾಷ್`],
  ['wish', `(?:wish you a )?(?:very )?happy (?:new year|diwali|deepavali|holi|pongal|ugadi|onam|sankranti|dasara|dussehra|navratri|christmas|weekend|sunday)|merry christmas|(?:eid|id) mubarak|नया साल मुबारक|नए साल की शुभकामनाएँ?|शुभ दीपावली|ಹೊಸ ವರ್ಷದ ಶುಭಾಶಯ(?:ಗಳು)?`],
  ['night', `good ?night|gn|sweet dreams|shubh raa?tri|शुभ रात्रि|ಶುಭ ರಾತ್ರಿ`],
  ['bye', `(?:good ?)?bye(?: bye)?|see (?:you|ya|u)(?: later| soon| tomorrow)?|talk (?:to you )?later|catch you later|take care|ttyl|alvida|अलविदा|बाय|फिर मिलते हैं|ಬೈ|ಮತ್ತೆ ಸಿಗೋಣ`],
  ['morning', `good ?(?:morning|mrng)|gm|(?:very )?good (?:morning|day)|suprabhat|shubhodaya|सुप्रभात|ಶುಭೋದಯ`],
  ['fine', `i(?:'| a)?m (?:good|fine|great|okay|ok|doing (?:good|well|fine|great)|all good)|(?:doing|all) (?:good|well|fine)|(?:main|mai) (?:theek|thik) hu+n?|मैं (?:ठीक|अच्छा|अच्छी) हूँ|ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ`],
  ['hello', `h+e+y+(?: h+e+y+)?|h+i+(?: h+i+)?|h+e+l+o+|h+e+l+a|hai|yo+|hola|good (?:evening|afternoon)|greetings|(?:are )?(?:you|u) there|nice to meet you|long time(?: no see)?|namaste|namaskar(?:a)?|vanakkam|salaam|नमस्ते|नमस्कार|हेलो|हैलो|हाय|हाई|ನಮಸ್ಕಾರ|ನಮಸ್ತೆ|ಹಲೋ|ಹಾಯ್|ಶುಭ ಸಂಜೆ`],
];
/** Words around it that change nothing. */
const FILLER = `dex|buddy|bud|bro|brother|man|mate|dude|friend|my friend|pal|boss|sir|there|everyone|and|so|well|oh|ok|okay|today|again|now|then|dear|please|haha+|lol|and you|you|what about you|how about you|bhai|yaar|ji|aap|tum|भाई|यार|जी|दोस्त|आप|तुम|डेक्स|और|ಡೆಕ್ಸ್|ಗುರು|ಸ್ನೇಹಿತ|ನೀವು|ಮತ್ತು`;
const at = (words: string) => new RegExp(`^(?:${words})(?= |$)`);
const kinds = KINDS.map(([k, w]) => [k, at(w)] as const);
const filler = at(FILLER);

export function smallTalk(raw: string): Talk | null {
  if (raw.length > 120) return null;
  let left = raw.toLowerCase().normalize('NFC').replace(/[’‘`]/g, "'").replace(/[^\p{L}\p{M}\p{N}' ]+/gu, ' ').replace(/([a-z])\1{2,}/g, '$1').replace(/\s+/g, ' ').trim();
  const found = new Set<Talk>();
  while (left) {
    // The longest reading wins, so "good night" is not a stray "good".
    let best = filler.exec(left)?.[0].length ?? 0;
    let kind: Talk | null = null;
    for (const [k, re] of kinds) { const n = re.exec(left)?.[0].length ?? 0; if (n > best) { best = n; kind = k; } }
    if (!best) return null;
    if (kind) found.add(kind);
    left = left.slice(best).trim();
  }
  return KINDS.find(([k]) => found.has(k))?.[0] ?? null;
}

/** How many ways Dex has of saying it (dex.t.<kind>.<n> in the locales); those in NAMED greet the owner by name. */
const WAYS: Record<Talk, number> = { how: 3, who: 1, thanks: 3, praise: 2, wish: 1, night: 1, bye: 2, morning: 2, fine: 2, hello: 3 };
const NAMED = ['how.1', 'hello.1', 'morning.1', 'wish.1', 'night.1', 'bye.1'];
/** Never the same words twice in a row. */
export function reply(kind: Talk, name: string, last: string | null) {
  const first = name.trim().split(/\s+/)[0] ?? '';
  const all = Array.from({ length: WAYS[kind] }, (_, i) => `${kind}.${i + 1}`);
  const fits = all.filter((k) => first || !NAMED.includes(k));
  const fresh = fits.filter((k) => `dex.t.${k}` !== last);
  const list = fresh.length ? fresh : fits.length ? fits : [`${kind}.0`];
  return { key: `dex.t.${list[Math.floor(Math.random() * list.length)]}`, params: { name: first } };
}
