/**
 * 🧾 Fighting to pay the bill (抢着买单) — the content: DATA (rules in ./bill.ts). One spec: the strategies /
 * gestures (each with its Chinese), and the situations played as rounds — each with the guest's goal, the
 * 3–4 strategies on their card and the friend's stance. Add a situation by appending it (the shared test checks
 * it), then regenerate the Lab app's copy (android-lab/parity/gen-market-games.ts).
 */

import type { BillSpec } from './types';

const W = (hanzi: string, pinyin: string, english: string) => ({ hanzi, pinyin, english });

export const BILL_SPEC: BillSpec = {
  id: 'bill-dinner',
  kind: 'bill',
  title: 'Fight to pay the bill',
  title_zh: '抢着买单',
  level: 'elementary',
  topic: 'Eating out',
  summary: 'The polite battle over the bill: one has 3–4 strategies and gestures in English (peek at the Chinese), the other plays the friend with a stance and ticks what was pulled off in Chinese.',
  role_names: { a: 'Guest', b: 'Friend' },
  tutor_role: 'b',
  strategies: [
    {
      id: 'insist',
      emoji: '🙋',
      english: 'Insist firmly that it’s your treat',
      gesture: 'Wave their hand away from the bill',
      say: [
        W('这次我请！', 'Zhè cì wǒ qǐng!', 'This time it’s on me!'),
        W('我来我来！', 'Wǒ lái wǒ lái!', 'I’ve got it, I’ve got it!'),
        W('你别跟我抢！', 'Nǐ bié gēn wǒ qiǎng!', 'Don’t fight me for it!'),
      ],
    },
    {
      id: 'turn',
      emoji: '🔄',
      english: 'Say they paid last time, so it’s your turn',
      gesture: '',
      say: [
        W('上次是你请的，这次该我了。', 'Shàng cì shì nǐ qǐng de, zhè cì gāi wǒ le.', 'You paid last time — this time it’s my turn.'),
        W('你已经请过我了。', 'Nǐ yǐjīng qǐngguo wǒ le.', 'You’ve already treated me before.'),
      ],
    },
    {
      id: 'sneak',
      emoji: '🏃',
      english: 'Sneak off and pay at the counter before the bill comes',
      gesture: 'Say you’re going to the bathroom, then slip off to the till',
      say: [
        W('我去一下洗手间。', 'Wǒ qù yíxià xǐshǒujiān.', 'I’m just popping to the bathroom.'),
        W('服务员，买单！', 'Fúwùyuán, mǎidān!', 'Waiter, the bill please!'),
        W('我已经买好单了。', 'Wǒ yǐjīng mǎihǎo dān le.', 'I’ve already paid.'),
      ],
    },
    {
      id: 'grab',
      emoji: '✋',
      english: 'Grab the bill before they can',
      gesture: 'Reach across the table and snatch it',
      say: [
        W('给我给我！', 'Gěi wǒ gěi wǒ!', 'Give it here, give it here!'),
        W('账单给我吧。', 'Zhàngdān gěi wǒ ba.', 'Give me the bill.'),
        W('你放下，我来。', 'Nǐ fàngxia, wǒ lái.', 'Put it down — I’ve got it.'),
      ],
    },
    {
      id: 'scan',
      emoji: '📱',
      english: 'Scan the QR code to pay first',
      gesture: 'Whip out your phone and scan the code on the table',
      say: [
        W('我扫过了！', 'Wǒ sǎoguo le!', 'I’ve already scanned it!'),
        W('我已经付了，别抢了。', 'Wǒ yǐjīng fù le, bié qiǎng le.', 'I’ve paid already — stop fighting.'),
      ],
    },
    {
      id: 'aa',
      emoji: '➗',
      english: 'Suggest splitting it — “AA”',
      gesture: '',
      say: [
        W('我们AA吧。', 'Wǒmen AA ba.', 'Let’s split it.'),
        W('一人一半吧。', 'Yì rén yí bàn ba.', 'Half each.'),
        W('这样大家都不用客气。', 'Zhèyàng dàjiā dōu bú yòng kèqi.', 'That way nobody has to be polite.'),
      ],
    },
    {
      id: 'thanks',
      emoji: '🙏',
      english: 'Say it’s to thank them for their help',
      gesture: '',
      say: [
        W('你帮了我那么多忙，这顿我请。', 'Nǐ bāngle wǒ nàme duō máng, zhè dùn wǒ qǐng.', 'You’ve helped me so much — this meal’s on me.'),
        W('就当是谢谢你。', 'Jiù dàng shì xièxie nǐ.', 'Think of it as a thank-you.'),
      ],
    },
    {
      id: 'guest',
      emoji: '🏠',
      english: 'Say they’re the guest, so you’ll pay',
      gesture: '',
      say: [
        W('你是客人，怎么能让你付钱呢？', 'Nǐ shì kèrén, zěnme néng ràng nǐ fù qián ne?', 'You’re the guest — how could I let you pay?'),
        W('来我们这儿，当然我请。', 'Lái wǒmen zhèr, dāngrán wǒ qǐng.', 'You came to us — of course it’s on me.'),
      ],
    },
    {
      id: 'accept',
      emoji: '🙇',
      english: 'Accept graciously and promise to pay next time',
      gesture: 'Put your hands together and nod',
      say: [
        W('那就不好意思了，谢谢！', 'Nà jiù bù hǎoyìsi le, xièxie!', 'That’s very kind of you — thank you!'),
        W('下次一定我请。', 'Xià cì yídìng wǒ qǐng.', 'Next time it’s definitely on me.'),
        W('让您破费了。', 'Ràng nín pòfèi le.', 'You shouldn’t have spent so much on me.'),
      ],
    },
  ],
  situations: [
    {
      emoji: '🍜',
      title: W('和同事吃饭', 'hé tóngshì chī fàn', 'Dinner with a colleague'),
      scene: W('同事小李这个星期帮了你很多忙。你们一起吃晚饭，账单三百六十八块。', 'Tóngshì Xiǎo Lǐ zhège xīngqī bāngle nǐ hěn duō máng. Nǐmen yìqǐ chī wǎnfàn, zhàngdān sānbǎi liùshíbā kuài.', 'Your colleague Xiao Li helped you a lot this week. You’re having dinner together — the bill is ¥368.'),
      goal: 'a',
      goal_say: W('这顿你一定要请。', 'Zhè dùn nǐ yídìng yào qǐng.', 'Make sure YOU pay — it’s your thank-you.'),
      strategies: ['thanks', 'insist', 'grab', 'sneak'],
      stance: W('你是小李。你也想请他，因为他是新来的。他抢了两三次以后，你才让他付。', 'Nǐ shì Xiǎo Lǐ. Nǐ yě xiǎng qǐng tā, yīnwèi tā shì xīn lái de. Tā qiǎngle liǎng sān cì yǐhòu, nǐ cái ràng tā fù.', 'You’re Xiao Li. You want to pay too — he’s new here. Give in only after he has tried two or three times.'),
      lines: [
        W('不行不行，今天我请！', 'Bù xíng bù xíng, jīntiān wǒ qǐng!', 'No, no — today it’s on me!'),
        W('你刚来，怎么能让你请呢？', 'Nǐ gāng lái, zěnme néng ràng nǐ qǐng ne?', 'You’ve only just joined — how could I let you pay?'),
        W('你太客气了！', 'Nǐ tài kèqi le!', 'You’re too kind!'),
        W('好吧好吧，那下次我请你。', 'Hǎo ba hǎo ba, nà xià cì wǒ qǐng nǐ.', 'Fine, fine — next time it’s on me then.'),
      ],
      amount: 368,
    },
    {
      emoji: '👵',
      title: W('和朋友的爸妈吃饭', 'hé péngyou de bàmā chī fàn', 'Dinner with a friend’s parents'),
      scene: W('你第一次见朋友的爸爸妈妈，他们请你吃饭。账单五百二十块。', 'Nǐ dì yī cì jiàn péngyou de bàba māma, tāmen qǐng nǐ chī fàn. Zhàngdān wǔbǎi èrshí kuài.', 'You’re meeting your friend’s parents for the first time, and they’ve taken you out to dinner. The bill is ¥520.'),
      goal: 'b',
      goal_say: W('先抢一下，最后客气地接受，说下次你请。', 'Xiān qiǎng yíxià, zuìhòu kèqi de jiēshòu, shuō xià cì nǐ qǐng.', 'Try to pay (it’s polite!) — but in the end accept graciously and promise to treat them next time.'),
      strategies: ['insist', 'scan', 'sneak', 'accept'],
      stance: W('你是朋友的妈妈。你是长辈，一定是你付钱。他怎么抢你都不让。他说“下次我请”，你就说“好好好”。', 'Nǐ shì péngyou de māma. Nǐ shì zhǎngbèi, yídìng shì nǐ fù qián. Tā zěnme qiǎng nǐ dōu bú ràng. Tā shuō “xià cì wǒ qǐng”, nǐ jiù shuō “hǎo hǎo hǎo”.', 'You’re the friend’s mum. You’re the elder, so of course you pay — don’t let him, however hard he tries. When he promises to treat you next time, say 好好好.'),
      lines: [
        W('你是客人，哪能让你付钱？', 'Nǐ shì kèrén, nǎ néng ràng nǐ fù qián?', 'You’re our guest — how could we let you pay?'),
        W('阿姨请你，别客气。', 'Āyí qǐng nǐ, bié kèqi.', 'Auntie’s treat — don’t stand on ceremony.'),
        W('你来北京，我们当然要请你。', 'Nǐ lái Běijīng, wǒmen dāngrán yào qǐng nǐ.', 'You’ve come to Beijing — of course we’re treating you.'),
        W('好好好，下次你请。', 'Hǎo hǎo hǎo, xià cì nǐ qǐng.', 'Yes, yes — next time it’s on you.'),
      ],
      amount: 520,
    },
    {
      emoji: '💕',
      title: W('第一次约会', 'dì yī cì yuēhuì', 'A first date'),
      scene: W('第一次约会，你们一起吃火锅。账单两百九十块。', 'Dì yī cì yuēhuì, nǐmen yìqǐ chī huǒguō. Zhàngdān liǎng bǎi jiǔshí kuài.', 'A first date at a hotpot restaurant. The bill is ¥290.'),
      goal: 'a',
      goal_say: W('这次你想请。', 'Zhè cì nǐ xiǎng qǐng.', 'You’d like to pay this time.'),
      strategies: ['insist', 'scan', 'grab', 'aa'],
      stance: W('你想AA，因为是第一次约会。他坚持两次以后，你说“那下次我请”，让他付。', 'Nǐ xiǎng AA, yīnwèi shì dì yī cì yuēhuì. Tā jiānchí liǎng cì yǐhòu, nǐ shuō “nà xià cì wǒ qǐng”, ràng tā fù.', 'You’d rather split it — it’s a first date. If he insists twice, say 那下次我请 and let him pay.'),
      lines: [
        W('我们AA吧。', 'Wǒmen AA ba.', 'Let’s split it.'),
        W('不用不用，我自己付。', 'Bú yòng bú yòng, wǒ zìjǐ fù.', 'No need, I’ll pay my share.'),
        W('你怎么已经付了？', 'Nǐ zěnme yǐjīng fù le?', 'How have you already paid?'),
        W('那好吧，下次我请你。', 'Nà hǎo ba, xià cì wǒ qǐng nǐ.', 'All right then — next time it’s on me.'),
      ],
      amount: 290,
    },
    {
      emoji: '🎓',
      title: W('和老同学吃饭', 'hé lǎo tóngxué chī fàn', 'Dinner with an old classmate'),
      scene: W('你和大学老同学吃饭。上次是他请的。账单四百四十块。', 'Nǐ hé dàxué lǎo tóngxué chī fàn. Shàng cì shì tā qǐng de. Zhàngdān sìbǎi sìshí kuài.', 'Dinner with an old university classmate. Last time, they paid. The bill is ¥440.'),
      goal: 'a',
      goal_say: W('这次该你请了。', 'Zhè cì gāi nǐ qǐng le.', 'It’s your turn — make sure you pay.'),
      strategies: ['turn', 'insist', 'scan', 'sneak'],
      stance: W('你是他的老同学。你刚升职，想请客。他说“上次你请的”，你就再抢一次，然后让他付。', 'Nǐ shì tā de lǎo tóngxué. Nǐ gāng shēngzhí, xiǎng qǐngkè. Tā shuō “shàng cì nǐ qǐng de”, nǐ jiù zài qiǎng yí cì, ránhòu ràng tā fù.', 'You’re the old classmate. You’ve just been promoted and want to pay. When he says you paid last time, fight once more — then let him.'),
      lines: [
        W('我刚升职，今天我请！', 'Wǒ gāng shēngzhí, jīntiān wǒ qǐng!', 'I’ve just been promoted — today’s on me!'),
        W('跟我客气什么！', 'Gēn wǒ kèqi shénme!', 'Why so polite with me!'),
        W('好吧，听你的。', 'Hǎo ba, tīng nǐ de.', 'OK, have it your way.'),
      ],
      amount: 440,
    },
    {
      emoji: '💼',
      title: W('请客户吃饭', 'qǐng kèhù chī fàn', 'Hosting a client'),
      scene: W('一位客户从上海来，你请他吃饭。账单八百八十八块。', 'Yí wèi kèhù cóng Shànghǎi lái, nǐ qǐng tā chī fàn. Zhàngdān bābǎi bāshíbā kuài.', 'A client has come from Shanghai and you’re hosting dinner. The bill is ¥888.'),
      goal: 'a',
      goal_say: W('你是主人，一定要你付。', 'Nǐ shì zhǔrén, yídìng yào nǐ fù.', 'You’re the host — you must pay.'),
      strategies: ['guest', 'sneak', 'grab', 'insist'],
      stance: W('你是客户。你很客气，也想付钱：“这怎么好意思？”他说“你是客人”，你就让他付。', 'Nǐ shì kèhù. Nǐ hěn kèqi, yě xiǎng fù qián: “Zhè zěnme hǎoyìsi?” Tā shuō “nǐ shì kèrén”, nǐ jiù ràng tā fù.', 'You’re the client. Being polite, you offer to pay: 这怎么好意思? When he says you’re the guest, let him pay.'),
      lines: [
        W('这怎么好意思？', 'Zhè zěnme hǎoyìsi?', 'I couldn’t possibly!'),
        W('我来吧，你们太客气了。', 'Wǒ lái ba, nǐmen tài kèqi le.', 'Let me — you’re all too kind.'),
        W('那就谢谢了，下次到上海我请你。', 'Nà jiù xièxie le, xià cì dào Shànghǎi wǒ qǐng nǐ.', 'Thank you, then — next time in Shanghai, it’s on me.'),
      ],
      amount: 888,
    },
    {
      emoji: '🍢',
      title: W('和室友吃烧烤', 'hé shìyǒu chī shāokǎo', 'Barbecue skewers with your flatmate'),
      scene: W('你和室友吃烧烤。他最近没什么钱，但是他想请你。账单一百六十块。', 'Nǐ hé shìyǒu chī shāokǎo. Tā zuìjìn méi shénme qián, dànshì tā xiǎng qǐng nǐ. Zhàngdān yìbǎi liùshí kuài.', 'Barbecue skewers with your flatmate. They’re short of money lately but want to treat you. The bill is ¥160.'),
      goal: 'aa',
      goal_say: W('别让他一个人付，你们AA。', 'Bié ràng tā yí ge rén fù, nǐmen AA.', 'Don’t let them pay it all — split it (AA).'),
      strategies: ['aa', 'insist', 'grab'],
      stance: W('你是他的室友。你想请他，因为他上个月帮你搬家了。他说AA，你说两次“不用”，然后同意。', 'Nǐ shì tā de shìyǒu. Nǐ xiǎng qǐng tā, yīnwèi tā shàng ge yuè bāng nǐ bānjiā le. Tā shuō AA, nǐ shuō liǎng cì “bú yòng”, ránhòu tóngyì.', 'You’re the flatmate. You want to treat him — he helped you move last month. When he suggests AA, say 不用 twice, then agree.'),
      lines: [
        W('今天我请，别跟我抢！', 'Jīntiān wǒ qǐng, bié gēn wǒ qiǎng!', 'Today’s on me — don’t fight me for it!'),
        W('不用AA，这点儿钱算什么。', 'Bú yòng AA, zhè diǎnr qián suàn shénme.', 'No need to split — it’s nothing.'),
        W('好吧，那就AA。', 'Hǎo ba, nà jiù AA.', 'OK then, we’ll split it.'),
      ],
      amount: 160,
    },
  ],
  guest_phrases: [
    W('我来买单。', 'Wǒ lái mǎidān.', 'I’ll get the bill.'),
    W('这次我请。', 'Zhè cì wǒ qǐng.', 'This time it’s on me.'),
    W('服务员，买单！', 'Fúwùyuán, mǎidān!', 'Waiter, the bill please!'),
    W('不用不用。', 'Bú yòng bú yòng.', 'No need, no need.'),
    W('别客气。', 'Bié kèqi.', 'Don’t be so polite.'),
    W('那下次我请。', 'Nà xià cì wǒ qǐng.', 'Then next time it’s on me.'),
    W('太不好意思了。', 'Tài bù hǎoyìsi le.', 'That’s too kind — I feel bad.'),
    W('谢谢你的招待。', 'Xièxie nǐ de zhāodài.', 'Thank you for having me.'),
  ],
  host_phrases: [
    W('今天我请！', 'Jīntiān wǒ qǐng!', 'Today it’s on me!'),
    W('你别跟我抢。', 'Nǐ bié gēn wǒ qiǎng.', 'Don’t fight me for it.'),
    W('你是客人。', 'Nǐ shì kèrén.', 'You’re the guest.'),
    W('跟我客气什么！', 'Gēn wǒ kèqi shénme!', 'Why so polite with me!'),
    W('我已经付过了。', 'Wǒ yǐjīng fùguo le.', 'I’ve already paid.'),
    W('下次你请吧。', 'Xià cì nǐ qǐng ba.', 'You can pay next time.'),
    W('好吧好吧，听你的。', 'Hǎo ba hǎo ba, tīng nǐ de.', 'Fine, fine — have it your way.'),
    W('我们AA吧。', 'Wǒmen AA ba.', 'Let’s split it.'),
  ],
};
