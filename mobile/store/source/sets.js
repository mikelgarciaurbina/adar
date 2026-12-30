// What each picture says and shows.
const lanes = [
  { color: 'fern', at: [[-.1, .72], [7.02, .72], [7.2, .805], [7.5, .805]], nodes: [[.035, .72, 1], [.965, .72], [2.03, .72, 1], [2.965, .72], [4.04, .72, 1], [4.96, .72], [6.035, .72, 1], [6.965, .72]] },
  { color: 'moss', at: [[.86, .72], [1.13, .60], [2.9, .60], [3.12, .72]], nodes: [[1.04, .6385], [1.965, .60, 1], [2.88, .60]] },
  { color: 'heather', at: [[1.87, .72], [2.13, .84], [3.87, .84], [4.13, .72]], nodes: [[2.965, .84, 1], [3.035, .84]] },
  { color: 'sea', at: [[2.87, .60], [3.13, .47], [4.87, .47], [5.13, .60], [6.87, .60], [7.2, .805]], nodes: [[3.965, .47, 1], [4.035, .47], [5.965, .60], [6.04, .60, 1]] },
  { color: 'ember', at: [[4.87, .72], [5.13, .84], [6.87, .84], [7.2, .805]], nodes: [[5.965, .84, 1], [6.035, .84]] }
]
const iphone = {
  size: 134, sub: 46, pad: 84, top: 172, subTop: 466, align: 'center', lanes,
  pictures: [
    { title: 'Your agents,<br><em>in your pocket</em>', size: 146, sub: 'See who works, who is done<br>and who needs you.', subTop: 494, top: 168,
      glows: ['1000px 800px at 50% 38%, rgba(150,200,80,.26), transparent 70%', '900px 700px at 50% 100%, rgba(70,226,180,.10), transparent 70%'],
      art: [{ src: 'antlers', w: 1420, y: 530 }], phones: [{ shot: 'i-agents', w: 890, y: 1150 }] },
    { theme: 'fern', title: 'They ask.<br>You answer.', size: 158, sub: 'Allow a command, or say no, with one tap.', subTop: 516, top: 160,
      phones: [{ shot: 'i-card', w: 868, y: 660 }], pops: [{ shot: 'i-card', crop: [0, 1699, 1206, 651], size: 1206, w: 1090, y: 1790, radius: 56 }] },
    { title: 'The real terminal,<br>live.', sub: 'Not a summary. The same session as on your Mac.',
      glows: ['1000px 900px at 50% 70%, rgba(70,226,180,.13), transparent 70%'], phones: [{ shot: 'i-done', w: 900, y: 640 }] },
    { title: 'Every branch,<br>one graph.', sub: 'Commits, merges and pushes, drawn as they are.',
      glows: ['1000px 1000px at 50% 60%, rgba(108,180,255,.14), transparent 70%'], phones: [{ shot: 'i-graph', w: 900, y: 640 }] },
    { theme: 'day', title: 'Read every line<br>they changed.', sub: 'Stage a file, or only the part you trust.', phones: [{ shot: 'i-diff-l', w: 900, y: 640 }], pops: [{ shot: 'i-diff-l-lines', crop: [0, 0, 1248, 567], size: 1248, w: 1096, y: 1634, radius: 44 }] },
    { theme: 'day', title: 'Commit it<br>from the sofa.', sub: 'Write the message, commit and push.', phones: [{ shot: 'i-commit', w: 900, y: 640 }] },
    { title: 'Approve it on<br>the way home.', sub: 'Checks, threads and files of every pull request.',
      glows: ['1000px 1000px at 50% 60%, rgba(181,149,255,.15), transparent 70%'], phones: [{ shot: 'i-review', w: 900, y: 640 }] },
    { title: 'Your code stays<br>on your Mac.', sub: 'A private link between your devices.<br>No Adar account, no Adar server.',
      glows: ['1100px 1100px at 50% 46%, rgba(70,226,180,.2), transparent 70%'], art: [{ src: 'tree', w: 1580, y: 572, x: -234 }],
      pops: [{ shot: 'i-code', crop: [94, 1130, 1018, 366], size: 1206, w: 1010, y: 1930, radius: 60 }],
      html: [{ style: { left: '84px', right: '84px', top: '2356px', textAlign: 'center', fontSize: '40px', letterSpacing: '-.018em', color: '#A7ABA4', fontWeight: 450 }, html: 'The same code on both screens, and you are linked.' }] }
  ]
}
const G = { fern: '1100px 900px at 50% 40%, rgba(150,200,80,.24), transparent 70%', moss: '1100px 1000px at 50% 60%, rgba(70,226,180,.13), transparent 70%', sea: '1100px 1000px at 50% 60%, rgba(108,180,255,.14), transparent 70%', heather: '1100px 1000px at 50% 60%, rgba(181,149,255,.15), transparent 70%' }
const wide = g => g.replace(/^\d+px \d+px/, '2200px 1500px')

// iPad 13", lying down.
const onPad = (shot, more = {}) => ({ shot, w: 2030, y: 462, ratio: 2064 / 2752, kind: 'ipad', ...more })
const ipad = {
  size: 156, sub: 54, pad: 160, top: 112, subTop: 306, align: 'center', lanes, lane: 11,
  pictures: [
    { title: 'Every agent, <em>on one screen</em>', glows: [wide(G.fern)], art: [{ src: 'antlers', w: 3420, x: -334, y: 40 }], sub: 'Who works, who is done and who needs you.', phones: [onPad('p-done')] },
    { theme: 'fern', title: 'They ask. You answer.', sub: 'Allow a command, or say no, with one tap.', phones: [onPad('p-card')], pops: [{ shot: 'p-card', crop: [800, 1476, 1208, 442], size: 2752, w: 1560, y: 1370, radius: 54 }] },
    { title: 'Every branch, one graph.', sub: 'Commits, merges and pushes, drawn as they are.', glows: [wide(G.sea)], phones: [onPad('p-graph')] },
    { theme: 'day', title: 'Read every line they changed.', sub: 'Side by side, and stage only the part you trust.', phones: [onPad('p-diff-l')] },
    { title: 'Approve it on the way home.', sub: 'Checks, threads and files of every pull request.', glows: [wide(G.heather)], phones: [onPad('p-review')] }
  ]
}

// iPhone Duo, closed: the outer screen.
const onDuo = (shot, more = {}) => ({ shot, w: 1010, y: 500, ratio: 2034 / 1398, kind: 'duo', ...more })
const duo = {
  size: 128, sub: 45, pad: 90, top: 106, subTop: 388, align: 'center', lanes,
  pictures: [
    { title: 'Your agents,<br><em>in your pocket</em>', glows: [G.fern], art: [{ src: 'antlers', w: 1700, x: -151, y: 176 }], phones: [onDuo('d-agents', { y: 560 })] },
    { theme: 'fern', title: 'They ask.<br>You answer.', sub: 'Allow a command, or say no, with one tap.', phones: [onDuo('d-card')], pops: [{ shot: 'd-card', crop: [0, 1111, 1146, 661], size: 1398, w: 1130, y: 1180, radius: 56 }] },
    { title: 'The real terminal,<br>live.', sub: 'Not a summary. The same session as on your Mac.', glows: [G.moss], phones: [onDuo('d-done')] },
    { title: 'Every branch,<br>one graph.', sub: 'Commits, merges and pushes, drawn as they are.', glows: [G.sea], phones: [onDuo('d-graph')] },
    { theme: 'day', title: 'Read every line<br>they changed.', sub: 'Stage a file, or only the part you trust.', phones: [onDuo('d-diff-l')] }
  ]
}

// Google Play, phone: the app's screen first, no device around it, few words.
const onPlay = (shot, more = {}) => ({ shot, w: 930, y: 478, size: 1440, ratio: 3120 / 1440, ...more })
const play = {
  size: 138, sub: 48, pad: 90, top: 118, align: 'center', lanes, lane: 10,
  pictures: [
    { title: 'Your agents,<br><em>in your pocket</em>', glows: [G.fern], art: [{ src: 'antlers', w: 1560, x: -60, y: 196 }], sheets: [onPlay('a-agents', { y: 890, w: 960 })] },
    { theme: 'fern', title: 'They ask.<br>You answer.', sheets: [onPlay('a-card')], pops: [{ shot: 'a-card', crop: [0, 2054, 1440, 780], size: 1440, w: 1250, y: 1760, radius: 58 }] },
    { title: 'The real terminal,<br>live.', glows: [G.moss], sheets: [onPlay('a-done')] },
    { title: 'Every branch,<br>one graph.', glows: [G.sea], sheets: [onPlay('a-graph')] },
    { theme: 'day', title: 'Read every line<br>they changed.', sheets: [onPlay('a-diff-l')], pops: [{ shot: 'a-diff-l-lines', crop: [0, 0, 1490, 662], size: 1490, w: 1240, y: 1470, radius: 46 }] },
    { theme: 'day', title: 'Commit it<br>from the sofa.', sheets: [onPlay('a-commit')] },
    { title: 'Approve it on<br>the way home.', glows: [G.heather], sheets: [onPlay('a-review')] },
    { title: 'Your code stays<br>on your Mac.', glows: [G.moss], art: [{ src: 'tree', w: 1860, x: -276, y: 420 }], pops: [{ shot: 'a-code', crop: [112, 1298, 1216, 420], size: 1440, w: 1180, y: 1990, radius: 64 }] }
  ]
}

// The wide pictures. Their lanes meet in the antlers, in the middle.
const haze = (w, h, y, a = .2) => [`${w}px ${h}px at 50% ${y}%, rgba(150,200,80,${a}), transparent 70%`, `${w * 1.7}px ${h * 1.5}px at 50% ${y}%, rgba(70,226,180,${a * .32}), transparent 70%`]
const river = (mid, spread) => {
  const y = v => mid + v * spread
  return [
    { color: 'heather', at: [[-.02, y(-.9)], [.15, y(-.9)], [.31, mid], [.4, mid]], nodes: [[.05, 0, 1], [.12, 0], [.232, 0]] },
    { color: 'ember', at: [[-.02, y(.8)], [.08, y(.8)], [.22, mid], [.4, mid]], nodes: [[.045, 0, 1], [.15, 0]] },
    { color: 'sea', at: [[.6, mid], [.69, mid], [.85, y(-.9)], [1.02, y(-.9)]], nodes: [[.768, 0], [.88, 0], [.95, 0, 1]] },
    { color: 'moss', at: [[.6, mid], [.78, mid], [.92, y(.8)], [1.02, y(.8)]], nodes: [[.85, 0], [.955, 0, 1]] },
    { color: 'fern', at: [[-.02, mid], [1.02, mid]], nodes: [[.025, 0], [.10, 0, 1], [.19, 0], [.265, 0, 1], [.345, 0], [.655, 0], [.735, 0, 1], [.81, 0], [.90, 0, 1], [.975, 0]] }
  ]
}
const header = { lanes: river(.586, .42), lane: 11, pictures: [{ glows: haze(1000, 700, 50), art: [{ src: 'antlers', w: 880, y: 378 }] }] }
// Universal: safe area 1402 x 962 at 1921, 660 in 5244 x 2950.
const universal = { lanes: [
  { color: 'sun', at: [[-.02, .80], [.20, .80], [.36, .93], [1.02, .93]], nodes: [[.06, 0, 1], [.15, 0], [.42, 0, 1], [.58, 0], [.74, 0, 1], [.92, 0]] },
  { color: 'sea', at: [[-.02, .93], [.30, .93], [.46, .80], [1.02, .80]], nodes: [[.10, 0, 1], [.24, 0], [.52, 0, 1], [.66, 0], [.86, 0, 1]] },
  ...river(.449, .28)], lane: 15, pictures: [{ glows: haze(1400, 1000, 39), art: [{ src: 'antlers', w: 1140, y: 565 }] }] }
// Search results: safe area 2168 x 1030 in the middle of 3840 x 2560.
const search = { size: 186, pad: 0, align: 'left', lanes: [
  { color: 'heather', at: [[-.02, .20], [.26, .20], [.42, -.03]], nodes: [[.06, 0, 1], [.15, 0], [.24, 0, 1]] },
  { color: 'moss', at: [[-.02, .87], [.30, .87], [.46, .74], [.6, .74]], nodes: [[.09, 0, 1], [.19, 0], [.29, 0, 1]] },
  { color: 'sea', at: [[.7, .74], [.79, .74], [.94, .54], [1.02, .54]], nodes: [[.87, 0], [.96, 0, 1]] },
  { color: 'fern', at: [[-.02, .74], [1.02, .74]], nodes: [[.05, 0], [.14, 0, 1], [.24, 0], [.34, 0, 1], [.44, 0], [.83, 0, 1], [.92, 0]] }
], lane: 14, pictures: [{ title: 'Your agents,<br><em>in your pocket</em>', titleStyle: { left: '836px', top: '1040px', right: 'auto', whiteSpace: 'nowrap' }, glows: ['1500px 1300px at 64% 40%, rgba(150,200,80,.24), transparent 70%'],
  art: [{ src: 'antlers', w: 1640, x: 1622, y: 60 }], phones: [{ shot: 'i-agents', w: 960, x: 1962, y: 790 }] }] }
// Google Play's feature graphic. Drawn at twice its size.
const feature = { size: 132, pad: 0, align: 'left', lane: 9, lanes: [
  { color: 'fern', at: [[-.02, .80], [1.02, .80]], nodes: [[.05, 0, 1], [.16, 0], [.30, 0, 1], [.42, 0], [.965, 0, 1]] },
  { color: 'moss', at: [[.1, .80], [.2, .80], [.32, .93], [.72, .93], [.86, .80], [.9, .80]], nodes: [[.36, 0, 1], [.46, 0], [.62, 0, 1]] },
  { color: 'heather', at: [[.40, .80], [.46, .80], [.60, .12], [1.02, .12]], nodes: [[.965, 0]] }
], pictures: [{ theme: 'fern', title: 'Your agents,<br>in your pocket', titleStyle: { left: '120px', top: '330px', right: 'auto', whiteSpace: 'nowrap' },
  html: [{ style: { left: '118px', top: '168px' }, html: '<img src="brand/mark-ink.svg" style="height:104px;display:block">' }],
  pops: [{ shot: 'a-card', crop: [0, 2054, 1440, 780], size: 1440, w: 850, x: 1090, y: 250, radius: 44 }] }] }
export const SETS = { iphone, ipad, duo, play, header, search, universal, feature }
