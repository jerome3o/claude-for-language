import type { Browser } from '@playwright/test';

/**
 * A kitchen drawn by hand as SVG (no photo of anyone's in a public repo): the things and their places are the ones the
 * worker's stand-in "finds" (worker/src/services/picture-hunt-fake.ts). 1200 × 900.
 */
export const KITCHEN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900" width="1200" height="900">
<defs>
  <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7dfba"/><stop offset="1" stop-color="#f2cf9d"/></linearGradient>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd0f2"/><stop offset="1" stop-color="#d9f1fb"/></linearGradient>
  <radialGradient id="glow"><stop offset="0" stop-color="#fff3b8" stop-opacity=".9"/><stop offset="1" stop-color="#fff3b8" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1200" height="900" fill="url(#wall)"/>
<g stroke="#eac48d" stroke-width="3">${Array.from({ length: 12 }, (_, i) => `<path d="M${50 + i * 100} 0V640"/>`).join('')}</g>
<rect y="640" width="1200" height="260" fill="#b9794a"/><rect y="640" width="1200" height="14" fill="#8f5932"/>
<g stroke="#a5683c" stroke-width="4">${[720, 790, 850].map((y) => `<path d="M0 ${y}H1200"/>`).join('')}</g>
<!-- window -->
<rect x="72" y="72" width="288" height="306" rx="10" fill="#fff"/><rect x="92" y="92" width="248" height="266" fill="url(#sky)"/>
<circle cx="285" cy="145" r="28" fill="#ffd95a"/><path d="M92 358V300Q150 250 210 300T340 280V358Z" fill="#7cc27a"/><path d="M216 92V358M92 225H340" stroke="#fff" stroke-width="14"/>
<!-- clock -->
<circle cx="552" cy="117" r="69" fill="#d9483b"/><circle cx="552" cy="117" r="55" fill="#fffdf5"/><path d="M552 117V78M552 117L580 132" stroke="#333" stroke-width="8" stroke-linecap="round"/>
<g fill="#333"><circle cx="552" cy="69" r="5"/><circle cx="600" cy="117" r="5"/><circle cx="552" cy="165" r="5"/><circle cx="504" cy="117" r="5"/></g>
<!-- lamp -->
<circle cx="816" cy="200" r="150" fill="url(#glow)"/><path d="M816 0V80" stroke="#444" stroke-width="6"/><path d="M724 170L772 78H860L908 170Z" fill="#2f8f8b"/><ellipse cx="816" cy="172" rx="40" ry="22" fill="#fff6c9"/>
<!-- shelf + book -->
<rect x="404" y="314" width="216" height="16" rx="4" fill="#8f5932"/><g><rect x="436" y="262" width="150" height="26" rx="4" fill="#3f6fd1"/><rect x="446" y="286" width="138" height="28" rx="4" fill="#e6a52b"/><rect x="452" y="268" width="60" height="5" fill="#fff" opacity=".8"/><rect x="462" y="297" width="70" height="5" fill="#fff" opacity=".8"/></g>
<!-- plant -->
<path d="M1060 480Q990 420 985 340Q1050 350 1062 440Q1040 330 1085 275Q1120 350 1080 440Q1110 360 1150 350Q1145 430 1080 480Z" fill="#3f9b57"/><path d="M1000 470H1130L1112 592H1018Z" fill="#d0683a"/><rect x="990" y="458" width="150" height="26" rx="6" fill="#e07c4b"/>
<!-- chair -->
<g fill="#c98b4e"><rect x="30" y="455" width="24" height="385" rx="6"/><rect x="190" y="650" width="22" height="190" rx="6"/><rect x="30" y="640" width="190" height="34" rx="10"/><rect x="40" y="470" width="150" height="34" rx="10"/><rect x="40" y="540" width="150" height="26" rx="10"/><rect x="164" y="470" width="22" height="180" rx="6"/></g>
<!-- table -->
<rect x="266" y="524" width="644" height="40" rx="12" fill="#e2a765"/><rect x="266" y="552" width="644" height="16" rx="6" fill="#c0844a"/><rect x="306" y="566" width="34" height="274" rx="6" fill="#c0844a"/><rect x="836" y="566" width="34" height="274" rx="6" fill="#c0844a"/>
<!-- cups -->
${[330, 462].map((x) => `<g><path d="M${x + 6} 432H${x + 88}V494Q${x + 88} 522 ${x + 60} 522H${x + 34}Q${x + 6} 522 ${x + 6} 494Z" fill="#fff"/><path d="M${x + 88} 448Q${x + 116} 450 ${x + 110} 476Q${x + 106} 496 ${x + 86} 494" fill="none" stroke="#fff" stroke-width="11"/><path d="M${x + 6} 462H${x + 88}" stroke="#4d8dff" stroke-width="9"/></g>`).join('')}
<!-- apple -->
<path d="M636 456Q606 440 598 472Q594 512 624 522Q636 526 648 522Q678 512 674 472Q666 440 636 456Z" fill="#d93a34"/><path d="M636 456Q636 440 648 434" stroke="#5b3a1e" stroke-width="6" fill="none"/><path d="M644 444Q664 430 672 444Q658 454 644 444Z" fill="#4b9e4b"/>
<!-- bottle -->
<path d="M708 318H732V372Q750 384 750 410V514Q750 522 740 522H700Q690 522 690 514V410Q690 384 708 372Z" fill="#2f7d4a"/><rect x="694" y="430" width="52" height="54" fill="#f6ecd0"/><rect x="706" y="312" width="28" height="18" rx="4" fill="#9b2f3f"/>
<!-- bread -->
<path d="M764 500Q760 448 828 446Q896 448 892 500Q890 522 870 522H786Q766 522 764 500Z" fill="#d79445"/><g stroke="#f4cf93" stroke-width="7" stroke-linecap="round"><path d="M792 466L806 490M822 460L836 486M852 464L866 488"/></g>
<!-- cat -->
<g fill="#5f5b6e"><ellipse cx="1062" cy="790" rx="86" ry="62"/><circle cx="1002" cy="712" r="46"/><path d="M964 690L962 640L998 672ZM1040 688L1046 640L1008 670Z"/><path d="M1140 800Q1182 770 1160 720" fill="none" stroke="#5f5b6e" stroke-width="20" stroke-linecap="round"/><ellipse cx="1010" cy="844" rx="24" ry="13"/></g>
<g fill="#ffd95a"><ellipse cx="985" cy="708" rx="8" ry="10"/><ellipse cx="1019" cy="708" rx="8" ry="10"/></g><path d="M996 728L1002 734L1008 728" stroke="#ffb0b8" stroke-width="5" fill="none"/>
</svg>`;

/** The drawing as a picture file, made by the browser. */
export async function kitchenPicture(browser: Browser, type: 'png' | 'jpeg' = 'jpeg'): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  try {
    await page.setContent(`<style>body{margin:0}svg{display:block}</style>${KITCHEN_SVG}`);
    return await page.screenshot({ type, ...(type === 'jpeg' ? { quality: 88 } : {}) });
  } finally {
    await page.close();
  }
}
