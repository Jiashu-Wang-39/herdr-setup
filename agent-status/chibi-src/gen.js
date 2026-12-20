// Generates static SVGs of the ten chibi girls from the "herdr anime corner" idea board:
// one file per girl per state, as a round bust (A) and a tiny head (D).
// Run: node gen.js <outdir>
const fs = require('fs'), path = require('path');
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const S2='stroke="#2b1d33" stroke-width="2.5" stroke-linejoin="round"';
const OL='stroke="#1d1624" stroke-width="3" stroke-linejoin="round"';
const CH=[
 {n:'Sakura',iris:'#7b4bb3',
  back:'<path d="M60 24Q62 8 74 10" fill="none" stroke="#ff8fb6" stroke-width="4" stroke-linecap="round"/>',
  body:'<rect x="40" y="74" width="40" height="34" rx="15" fill="#3d4a7a"/><path d="M50 75L60 88L70 75Z" fill="#fff"/><path d="M53 80l7 5 7-5-1 8-6-3-6 3z" fill="#e64c6a"/>',
  head:'<circle cx="60" cy="54" r="31" fill="#ffe1d2"/><path d="M28 58Q26 22 60 21Q94 22 92 58Q88 44 80 40Q74 48 62 41Q52 49 42 42Q33 48 28 58Z M28 56Q27 72 33 82Q34 66 36 58Z M92 56Q93 72 87 82Q86 66 84 58Z" fill="#ff8fb6"/><path d="M80 30l12-7v15z M80 30l-6-10 -4 12z" fill="#e64c6a"/><circle cx="80" cy="30" r="2.5" fill="#b8325a"/>'},
 {n:'Neko',iris:'#8a5cf0',
  back:`<ellipse cx="25" cy="74" rx="9" ry="22" fill="#b79cff" ${S2} transform="rotate(12 25 74)"/><ellipse cx="95" cy="74" rx="9" ry="22" fill="#b79cff" ${S2} transform="rotate(-12 95 74)"/><path d="M33 40L35 10L54 28Z M87 40L85 10L66 28Z" fill="#b79cff" ${S2}/><path d="M37 32L38 18L47 27Z M83 32L82 18L73 27Z" fill="#ffb3c8"/>`,
  body:`<rect x="40" y="76" width="40" height="32" rx="14" fill="#fff4e8" ${S2}/><path d="M52 78L60 86L68 78" fill="#e64c6a" ${S2}/><circle cx="60" cy="89" r="3.5" fill="#ffcf4a" ${S2}/>`,
  head:`<circle cx="60" cy="54" r="31" fill="#ffe8dc" ${S2}/><path d="M29 56Q28 24 60 23Q92 24 91 56Q86 42 76 40L70 48L64 40L56 48L50 40Q38 42 29 56Z" fill="#b79cff" ${S2}/>`},
 {n:'Aoi',iris:'#2ad1c9',
  back:'<path d="M26 50Q18 90 30 106L42 102Q36 78 38 56Z M94 50Q102 90 90 106L78 102Q84 78 82 56Z" fill="#cfd8e6"/>',
  body:'<rect x="40" y="76" width="40" height="32" rx="12" fill="#1b2230" stroke="#6fe3c2" stroke-width="2"/><path d="M60 78V106M46 86h8M66 86h8" stroke="#6fe3c2" stroke-width="1.5"/>',
  head:'<circle cx="60" cy="54" r="31" fill="#ffe6dc"/><path d="M29 56Q28 22 60 22Q92 22 91 56L86 46L80 52L74 44L66 50L60 42L54 50L46 44L40 52L34 46Z" fill="#cfd8e6"/>',
  front:'<rect x="21" y="47" width="10" height="18" rx="4" fill="#1b2230" stroke="#6fe3c2" stroke-width="2"/><rect x="89" y="47" width="10" height="18" rx="4" fill="#1b2230" stroke="#6fe3c2" stroke-width="2"/><path d="M26 47V36M94 47V36" stroke="#6fe3c2" stroke-width="2"/><circle cx="26" cy="34" r="2.5" fill="#ff8fb6"/><circle cx="94" cy="34" r="2.5" fill="#ff8fb6"/>'},
 {n:'Hoshi',iris:'#2f8f8a',
  back:'<path d="M28 50Q20 90 32 106Q42 98 38 60Z M92 50Q100 90 88 106Q78 98 82 60Z" fill="#2f8f8a"/>',
  body:'<path d="M38 108Q40 76 60 74Q80 76 82 108Z" fill="url(#hrb)"/><circle cx="60" cy="82" r="3" fill="#ffcf4a"/>',
  head:'<circle cx="60" cy="54" r="31" fill="url(#hsk)"/><path d="M30 54Q30 30 60 30Q90 30 90 54Q82 44 70 44Q60 50 50 44Q38 44 30 54Z" fill="#2f8f8a"/><path d="M40 38L70 2L84 36Z" fill="url(#hrb)"/><path d="M20 40Q60 26 100 40Q60 50 20 40Z" fill="#3e2a85"/><path d="M70 0l2 4 4 1-3 3 1 4-4-2-4 2 1-4-3-3 4-1z" fill="#ffcf4a"/>'},
 {n:'Kaede',iris:'#d23a3a',noMouth:1,blush:'',arm:'#2e2a33',
  back:'<path d="M74 26Q106 18 108 50Q110 82 96 98Q100 70 93 52Q88 38 74 34Z" fill="#2e2a33"/><circle cx="78" cy="28" r="4" fill="#d23a3a"/>',
  body:'<rect x="40" y="76" width="40" height="32" rx="12" fill="#2e2a33"/><path d="M40 82Q60 92 80 82V88Q60 98 40 88Z" fill="#d23a3a"/>',
  head:'<circle cx="60" cy="54" r="31" fill="#ffe1d2"/><path d="M29 58Q28 22 60 22Q92 22 91 58Q86 44 76 42L70 48L64 40L56 48L50 40Q36 44 29 58Z" fill="#2e2a33"/><rect x="31" y="34" width="58" height="6" rx="3" fill="#d23a3a"/><rect x="53" y="32" width="14" height="10" rx="2" fill="#bfc3c9"/><path d="M31 64Q60 84 89 64V76Q60 96 31 76Z" fill="#2e2a33"/>'},
 {n:'Kitsu',iris:'#e07a1f',
  blush:'<path d="M37 67l6-1.5M77 65.5l6 1.5" stroke="#d23a3a" stroke-width="1.8" stroke-linecap="round"/>',
  back:'<path d="M28 52Q20 90 34 104L44 100Q36 78 38 58Z M92 52Q100 90 86 104L76 100Q84 78 82 58Z" fill="#ff9a4d"/><path d="M80 104Q122 100 114 56Q108 76 86 84Z" fill="#ff9a4d"/><path d="M114 56Q119 70 111 80Q106 70 108 61Z" fill="#fff"/><path d="M34 38L30 8L54 26Z M86 38L90 8L66 26Z" fill="#ff9a4d"/><path d="M30 8L32 19L38 14Z M90 8L88 19L82 14Z" fill="#fff"/>',
  body:'<rect x="40" y="76" width="40" height="32" rx="14" fill="#fff"/><path d="M41 94H79V100Q79 108 70 108H50Q41 108 41 100Z" fill="#d23a3a"/><path d="M48 77L60 90L72 77" fill="none" stroke="#d23a3a" stroke-width="3"/>',
  head:'<circle cx="60" cy="54" r="31" fill="#ffe6d6"/><path d="M29 58Q27 22 60 22Q93 22 91 58Q86 40 72 38Q66 46 60 40Q54 46 48 38Q34 40 29 58Z" fill="#ff9a4d"/>'},
 {n:'Momo',iris:'#e64c86',
  back:'<path d="M84 32Q116 36 110 68Q104 92 114 102Q90 98 96 70Q100 50 82 42Z" fill="#c9a2ff"/>',
  body:'<path d="M38 108Q40 78 60 76Q80 78 82 108Z" fill="#ffb3d1"/><path d="M38 108Q44 101 50 108Q56 101 62 108Q68 101 74 108Q80 101 82 108Z" fill="#fff"/><path d="M52 78l8 6 8-6-2 10-6-4-6 4z" fill="#e64c86"/>',
  head:'<circle cx="60" cy="54" r="31" fill="#ffe4da"/><path d="M29 58Q28 22 60 22Q92 22 91 58Q86 40 74 38Q68 46 60 40Q52 46 46 38Q34 40 29 58Z" fill="#c9a2ff"/><path d="M84 32l2 4 4 1-3 3 1 4-4-2-4 2 1-4-3-3 4-1z" fill="#ffcf4a"/>'},
 {n:'Yuki',iris:'#6f7fd6',arm:'#f4f1ff',
  blush:'<ellipse cx="41" cy="67" rx="5" ry="3" fill="#9fb4ff" opacity=".6"/><ellipse cx="79" cy="67" rx="5" ry="3" fill="#9fb4ff" opacity=".6"/>',
  back:'<path d="M14 50Q8 40 14 30Q16 38 20 36Q23 46 14 50Z" fill="#8fd3ff" opacity=".75"/><path d="M26 50Q20 96 30 108H44Q36 80 38 56Z M94 50Q100 96 90 108H76Q84 80 82 56Z" fill="#20202b"/>',
  body:'<path d="M38 108Q40 78 60 76Q80 78 82 108Z" fill="#f4f6ff"/><path d="M52 77L64 96M68 77L58 92" stroke="#9aa9d6" stroke-width="2"/>',
  head:'<circle cx="60" cy="54" r="31" fill="#f4f1ff"/><path d="M29 58Q28 22 60 22Q92 22 91 58Q90 44 86 43H34Q30 44 29 58Z" fill="#20202b"/><path d="M53 31H67L60 41Z" fill="#fff" stroke="#9aa9d6" stroke-width="1.2"/>'},
 {n:'Kuma',iris:'#7a4a2a',
  back:'<circle cx="32" cy="28" r="11" fill="#8a5a3c"/><circle cx="88" cy="28" r="11" fill="#8a5a3c"/><circle cx="32" cy="28" r="5.5" fill="#e8b98f"/><circle cx="88" cy="28" r="5.5" fill="#e8b98f"/><path d="M80 22l9-5v10z M80 22l-4-9-4 9z" fill="#ff8fb6"/>',
  body:'<rect x="38" y="74" width="44" height="34" rx="16" fill="#8a5a3c"/><ellipse cx="60" cy="95" rx="12" ry="10" fill="#e8b98f"/>',
  head:'<circle cx="60" cy="54" r="33" fill="#8a5a3c"/><circle cx="60" cy="60" r="26" fill="#ffe1d2"/><path d="M35 58Q36 36 60 35Q84 36 85 58Q80 46 70 44Q64 50 58 44Q48 48 35 58Z" fill="#e0a85c"/><path d="M36 70Q31 88 37 102M84 70Q89 88 83 102" stroke="#e0a85c" stroke-width="8" stroke-linecap="round" fill="none"/><circle cx="37" cy="102" r="3" fill="#ff8fb6"/><circle cx="83" cy="102" r="3" fill="#ff8fb6"/>'},
 {n:'Rin',iris:'#e64c86',
  back:`<path d="M28 50Q20 94 34 106L46 102Q36 78 38 56Z M92 50Q100 94 86 106L74 102Q84 78 82 56Z" fill="#2b3a67" ${OL}/><path d="M26 56Q26 13 60 13Q94 13 94 56" fill="none" stroke="#ff8fb6" stroke-width="6"/>`,
  body:`<rect x="40" y="76" width="40" height="32" rx="14" fill="#9aa3b5" ${OL}/><path d="M54 79V90M66 79V90" stroke="#ff8fb6" stroke-width="2.5"/>`,
  head:`<circle cx="60" cy="54" r="31" fill="#ffe1d2" ${OL}/><path d="M29 56Q28 22 60 22Q92 22 91 56Q86 42 74 40L68 48L62 40L54 48L48 40Q36 42 29 56Z" fill="#2b3a67" ${OL}/>`,
  front:`<g fill="none" stroke="#1d1624" stroke-width="2.5"><circle cx="48" cy="58" r="10.5"/><circle cx="72" cy="58" r="10.5"/><path d="M58.5 57h3"/></g><rect x="19" y="45" width="12" height="21" rx="5" fill="#ff8fb6" ${OL}/><rect x="89" y="45" width="12" height="21" rx="5" fill="#ff8fb6" ${OL}/>`}
];
const DEFS='<defs><radialGradient id="hsk" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#fff1e8"/><stop offset="1" stop-color="#f4c4b0"/></radialGradient><linearGradient id="hrb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7b5cd6"/><stop offset="1" stop-color="#3e2a85"/></linearGradient></defs>';
const SUN='#ffcf4a', RED='#ff6b6b', INK='#efe3ea';
// The board's chibiSvg, with only the given state's parts drawn (no CSS classes),
// and its text glyphs (z, !) drawn as paths so any SVG renderer shows them.
function chibi(c, s, vb, withFx) {
  const L=c.line||'#2b1d33',I=c.iris||L,A=c.arm||'#ffe1d2';
  const open=`<path d="M41.5 52.5Q48 47.5 54.5 51.5M65.5 51.5Q72 47.5 78.5 52.5M42 52.5l-3-1.5M78 52.5l3-1.5" fill="none" stroke="${L}" stroke-width="2.4" stroke-linecap="round"/><ellipse cx="48" cy="58" rx="5.5" ry="7.5" fill="${L}"/><ellipse cx="72" cy="58" rx="5.5" ry="7.5" fill="${L}"/><ellipse cx="48" cy="60.5" rx="4" ry="4.5" fill="${I}"/><ellipse cx="72" cy="60.5" rx="4" ry="4.5" fill="${I}"/><circle cx="50" cy="55" r="2.2" fill="#fff"/><circle cx="74" cy="55" r="2.2" fill="#fff"/><circle cx="46.5" cy="62" r="1" fill="#fff"/><circle cx="70.5" cy="62" r="1" fill="#fff"/>`;
  const blush=c.blush??'<ellipse cx="41" cy="67" rx="5" ry="3" fill="#ff6f9f" opacity=".45"/><ellipse cx="79" cy="67" rx="5" ry="3" fill="#ff6f9f" opacity=".45"/>';
  const eyes = (s==='working'||s==='blocked') ? open
    : `<g fill="none" stroke="${L}" stroke-width="2.5" stroke-linecap="round">${
      s==='idle'?'<path d="M43 59Q48 63 53 59M67 59Q72 63 77 59"/>'
      :s==='done'?'<path d="M43 60Q48 53 53 60M67 60Q72 53 77 60"/>'
      :'<path d="M44 54L52 62M52 54L44 62M68 54L76 62M76 54L68 62"/>'}</g>`;
  const mouth = c.noMouth ? '' : ({
    idle:`<path d="M57 71Q60 72 63 71" fill="none" stroke="${L}" stroke-width="2.5" stroke-linecap="round"/>`,
    working:`<path d="M56 72L64 72" fill="none" stroke="${L}" stroke-width="2.5" stroke-linecap="round"/>`,
    error:`<path d="M54 73Q57 70 60 73Q63 76 66 73" fill="none" stroke="${L}" stroke-width="2.5" stroke-linecap="round"/>`,
    blocked:`<circle cx="60" cy="73" r="3.2" fill="${L}"/>`,
    done:`<path d="M54 69Q60 78 66 69Z" fill="${c.tongue||'#a8324f'}"/>`})[s];
  const laptop = s==='working' ? `<path d="M93 34Q89 42 93 45Q97 42 93 34Z" fill="#8fd3ff"/><rect x="38" y="86" width="44" height="21" rx="3" fill="#cfc6d6"/><rect x="42" y="89" width="36" height="13" rx="1" fill="#2a2333"/><path d="M46 93h14M46 97h22" stroke="#6fe3c2" stroke-width="1.5"/><circle cx="45" cy="88" r="5" fill="${A}"/><circle cx="75" cy="88" r="5" fill="${A}"/>` : '';
  const fx = !withFx ? '' : ({
    idle:`<path d="M88 22h6l-6 7h6M96 10h8l-8 9h8" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    blocked:`<rect x="90" y="2" width="22" height="25" rx="8" fill="${SUN}"/><path d="M101 7v10" stroke="#1d1624" stroke-width="3.5" stroke-linecap="round"/><circle cx="101" cy="22" r="2" fill="#1d1624"/>`,
    done:`<path d="M102 12l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="${SUN}"/><path d="M15 24l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="${SUN}"/>`,
    error:`<path d="M60 4a7 7 0 1 1-7 7a3.5 3.5 0 1 1 3.5-3.5" fill="none" stroke="${RED}" stroke-width="2.5"/>`,
    working:''})[s];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="128" height="128">${DEFS}<g>${c.back||''}${c.body||''}${c.head}${blush}${eyes}${mouth}${c.front||''}${laptop}</g>${fx}</svg>`;
}
const STATES=['idle','working','blocked','done','error'];
CH.forEach((c,i)=>STATES.forEach(s=>{
  fs.writeFileSync(path.join(out,`${i}-${s}-bust.svg`), chibi(c,s,'4 0 112 112',true));
  fs.writeFileSync(path.join(out,`${i}-${s}-head.svg`), chibi(c,s,'26 8 68 68',false));
}));
fs.writeFileSync(path.join(out,'names.txt'), CH.map(c=>c.n).join('\n'));
console.log('wrote', CH.length*STATES.length*2, 'svgs');
