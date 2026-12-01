const toastEl = document.getElementById('toast');
const bannerEl = document.getElementById('actBanner');
const qteEl = document.getElementById('qte');
const qteFill = qteEl.querySelector('.fill');
const resultEl = document.getElementById('result');
const helpEl = document.getElementById('help');
const hpPlayerEl = document.getElementById('hpPlayer');
const hpFoeEl = document.getElementById('hpFoe');
const hitsEl = document.getElementById('hits');
const hitsNum = hitsEl.querySelector('.num');
const reticleEl = document.getElementById('reticle');
const dmgLayer = document.getElementById('dmgLayer');
const vsSplash = document.getElementById('vsSplash');
const vsLeft = document.getElementById('vsLeft');
const vsRight = document.getElementById('vsRight');

let toastTimer = null;
let bannerTimer = null;
let resultTimer = null;
let hitsTimer = null;

const NAMES = { gojo: 'GOJO SATORU', sukuna: 'RYOMEN SUKUNA' };
const PORTRAITS = {};

// Retratos estilizados desenhados em canvas (arte própria, sem assets)
function drawPortrait(kind) {
  const S = 96;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');

  const bg = g.createLinearGradient(0, 0, S, S);
  if (kind === 'gojo') {
    bg.addColorStop(0, '#16294e');
    bg.addColorStop(1, '#060a18');
  } else {
    bg.addColorStop(0, '#4e1616');
    bg.addColorStop(1, '#180606');
  }
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  const cx = S / 2;
  if (kind === 'gojo') {
    // rosto
    g.fillStyle = '#f2ddc8';
    g.beginPath();
    g.ellipse(cx, 56, 19, 23, 0, 0, Math.PI * 2);
    g.fill();
    // cabelo branco espetado
    g.fillStyle = '#eef2ff';
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI * 0.92 + (i / 8) * Math.PI * 0.84;
      const bx = cx + Math.cos(a) * 20;
      const by = 54 + Math.sin(a) * 24;
      const tx = cx + Math.cos(a) * 38;
      const ty = 54 + Math.sin(a) * 44;
      const w = 7;
      g.beginPath();
      g.moveTo(bx - w / 2, by + 4);
      g.lineTo(bx + w / 2, by + 4);
      g.lineTo(tx, ty);
      g.closePath();
      g.fill();
    }
    // venda preta
    g.fillStyle = '#101018';
    g.beginPath();
    g.roundRect(cx - 20, 47, 40, 13, 6);
    g.fill();
    // sorriso confiante
    g.strokeStyle = '#c89878';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx + 1, 68, 7, 0.25, Math.PI - 0.45);
    g.stroke();
  } else {
    // rosto
    g.fillStyle = '#e8b09a';
    g.beginPath();
    g.ellipse(cx, 55, 20, 24, 0, 0, Math.PI * 2);
    g.fill();
    // cabelo rosa-escuro espetado
    g.fillStyle = '#3a1418';
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI * 0.92 + (i / 8) * Math.PI * 0.84;
      const bx = cx + Math.cos(a) * 21;
      const by = 53 + Math.sin(a) * 25;
      const tx = cx + Math.cos(a) * 40;
      const ty = 53 + Math.sin(a) * 46;
      g.beginPath();
      g.moveTo(bx - 3.5, by + 4);
      g.lineTo(bx + 3.5, by + 4);
      g.lineTo(tx, ty);
      g.closePath();
      g.fill();
    }
    // marcações negras
    g.strokeStyle = '#241014';
    g.lineWidth = 2.4;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(cx + s * 7, 38);
      g.lineTo(cx + s * 10, 47);
      g.stroke();
      g.beginPath();
      g.moveTo(cx + s * 6, 62);
      g.lineTo(cx + s * 12, 68);
      g.stroke();
    }
    // quatro olhos vermelhos
    g.fillStyle = '#ff2a2a';
    for (const [ex, ey] of [[-7, 50], [7, 50], [-8, 58], [8, 58]]) {
      g.beginPath();
      g.arc(cx + ex, ey, 2.2, 0, Math.PI * 2);
      g.fill();
    }
    // sorriso maligno
    g.strokeStyle = '#5a1818';
    g.lineWidth = 2.2;
    g.beginPath();
    g.arc(cx, 66, 8, 0.3, Math.PI - 0.3);
    g.stroke();
  }
  return cv.toDataURL();
}

function initPortraits() {
  PORTRAITS.gojo = drawPortrait('gojo');
  PORTRAITS.sukuna = drawPortrait('sukuna');
  document.querySelectorAll('.card').forEach((card) => {
    const face = card.querySelector('.face');
    face.textContent = '';
    face.style.backgroundImage = `url(${PORTRAITS[card.dataset.char]})`;
  });
}
initPortraits();

const HELP_COMMON = [
  '<span class="k">WASD</span> mover · <span class="k">Mouse</span> câmera · <span class="k">Espaço</span> pular ×2',
  '<span class="k">Shift</span> dash · <span class="k">G</span> guardar (segura)',
  '<span class="k">F</span> combo corpo a corpo — no flash vermelho: BLACK FLASH',
  '<span class="k">E</span> avançar ato · <span class="k">C</span> Domain Clash (ato 3)',
];

const HELP_KITS = {
  gojo: [
    '<span class="k">1</span> Azul — Lapse: atração máxima',
    '<span class="k">2</span> Vermelho — Reversal: repulsão',
    '<span class="k">3</span> Roxo — Hollow: massa imaginária',
    '<span class="k">4</span> Domínio: Unlimited Void',
    '<span class="k">T</span> Infinity ligar/desligar · <span class="k">Q</span> teleporte',
  ],
  sukuna: [
    '<span class="k">1</span> Dismantle — teia de cortes',
    '<span class="k">2</span> Cleave — corte pesado no alvo',
    '<span class="k">3</span> Fuga — flecha de fogo',
    '<span class="k">4</span> Domínio: Malevolent Shrine',
    '<span class="k">Q</span> Spiderweb — cratera de cortes',
  ],
};

function setBar(root, value) {
  const pct = Math.max(0, Math.min(100, value));
  const lag = root.querySelector('.hpfill.lag');
  const main = root.querySelector('.hpfill.main');
  main.style.width = `${pct}%`;
  setTimeout(() => { lag.style.width = `${pct}%`; }, 120);
}

export const ui = {
  toast(msg, ms = 2600) {
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, ms);
  },
  actBanner(title, subtitle = '', ms = 3200) {
    bannerEl.innerHTML = `${title}${subtitle ? `<small>${subtitle}</small>` : ''}`;
    bannerEl.style.opacity = '1';
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { bannerEl.style.opacity = '0'; }, ms);
  },
  showQTE() { qteEl.style.opacity = '1'; },
  hideQTE() { qteEl.style.opacity = '0'; },
  setQTEFill(v) { qteFill.style.width = `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`; },
  showResult(text, color = '#fff', sub = '', ms = 5000) {
    resultEl.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    resultEl.style.color = color;
    resultEl.style.opacity = '1';
    clearTimeout(resultTimer);
    resultTimer = setTimeout(() => { resultEl.style.opacity = '0'; }, ms);
  },
  setHelp(kind) {
    helpEl.innerHTML = `<h3>Controles — ${kind === 'gojo' ? 'Gojo' : 'Sukuna'}</h3>` +
      [...HELP_KITS[kind], ...HELP_COMMON].map((l) => `<div>${l}</div>`).join('');
  },
  setHP(playerKind, playerHP, foeHP) {
    const foeKind = playerKind === 'gojo' ? 'sukuna' : 'gojo';
    hpPlayerEl.querySelector('.pname').textContent = NAMES[playerKind];
    hpFoeEl.querySelector('.pname').textContent = NAMES[foeKind];
    hpPlayerEl.querySelector('.portrait').innerHTML = '';
    hpPlayerEl.querySelector('.portrait').style.backgroundImage = `url(${PORTRAITS[playerKind]})`;
    hpFoeEl.querySelector('.portrait').innerHTML = '';
    hpFoeEl.querySelector('.portrait').style.backgroundImage = `url(${PORTRAITS[foeKind]})`;
    setBar(hpPlayerEl, playerHP);
    setBar(hpFoeEl, foeHP);
  },
  setKi(v) {
    hpPlayerEl.querySelector('.kifill').style.width = `${Math.max(0, Math.min(100, v))}%`;
  },
  hits(n) {
    if (n <= 0) {
      hitsEl.style.opacity = '0';
      return;
    }
    hitsNum.textContent = n;
    hitsEl.style.opacity = '1';
    clearTimeout(hitsTimer);
    hitsTimer = setTimeout(() => { hitsEl.style.opacity = '0'; }, 2200);
  },
  reticle(x, y, scale = 1) {
    reticleEl.style.display = 'block';
    reticleEl.style.left = `${x}px`;
    reticleEl.style.top = `${y}px`;
    reticleEl.style.transform = `scale(${scale})`;
  },
  hideReticle() { reticleEl.style.display = 'none'; },
  blackFlashCue(on) {
    reticleEl.classList.toggle('bf', on);
  },
  damageNumber(x, y, amount, color = '#ffe23a', crit = false) {
    const el = document.createElement('div');
    el.className = crit ? 'dmgnum crit' : 'dmgnum';
    el.textContent = Math.round(amount);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.color = color;
    dmgLayer.appendChild(el);
    setTimeout(() => el.remove(), crit ? 1300 : 950);
  },
  showVS(playerKind, round = 1) {
    const foeKind = playerKind === 'gojo' ? 'sukuna' : 'gojo';
    vsLeft.textContent = playerKind === 'gojo' ? 'GOJO' : 'SUKUNA';
    vsRight.textContent = foeKind === 'gojo' ? 'GOJO' : 'SUKUNA';
    document.getElementById('vsRound').textContent = `ROUND ${round}`;
    vsSplash.classList.remove('show');
    void vsSplash.offsetWidth; // reinicia a animação CSS
    vsSplash.style.display = 'flex';
    vsSplash.classList.add('show');
  },
  hideVS() {
    vsSplash.classList.remove('show');
    vsSplash.style.display = 'none';
  },
};
