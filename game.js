class Game {
  constructor() {
    this.canvas = document.getElementById('c');
    this.ctx    = this.canvas.getContext('2d');
    this.W = 720;
    this.H = 460;

    this.running    = false;
    this.score      = 0;
    this.hiScore    = parseInt(localStorage.getItem('bkout_hi') || '0');
    this.lives      = 3;
    this.level      = 1;
    this.maxLevel   = 5;
    this.combo      = 0;
    this.comboTimer = 0;
    this.paused     = false;

    this.paddle    = { x: 310, y: 420, w: 110, h: 14, flash: 0 };
    this.balls     = [];
    this.bricks    = [];
    this.powerups  = [];
    this.lasers    = [];
    this.particles = [];
    this.activePU  = {}; // { key: framesRemaining }

    this.mouseX    = this.W / 2;
    this.ballReady = true;

    this.imgs   = {};
    this.sounds = {};

    this._initSounds();
    this._bindInput();
    this._loadAssets(() => {
      this._initBricks();
      this._resetBall();
      this._updateHUD();
      this._loop();
    });
  }

  // ────────────────────────────────────────────────────
  //  ASSETS
  // ────────────────────────────────────────────────────
  _loadAssets(cb) {
    const list = [
      ['ball',      'assets/ball.png'],
      ['paddle',    'assets/paddle.png'],
      ['brick1',    'assets/brick1.png'],
      ['brick2',    'assets/brick2.png'],
      ['brick3',    'assets/brick3.png'],
      ['brickGold', 'assets/brick_gold.png'],
      ['pu_expand', 'assets/pu_expand.png'],
      ['pu_slow',   'assets/pu_slow.png'],
      ['pu_laser',  'assets/pu_laser.png'],
      ['pu_multi',  'assets/pu_multi.png'],
      ['pu_catch',  'assets/pu_catch.png'],
      ['pu_life',   'assets/pu_life.png'],
    ];
    let done = 0;
    for (const [key, src] of list) {
      const img    = new Image();
      img.onload   = () => { this.imgs[key] = img; if (++done >= list.length) cb(); };
      img.onerror  = () => { this.imgs[key] = null; if (++done >= list.length) cb(); };
      img.src = src;
    }
  }

  _initSounds() {
    for (const n of ['hit', 'break', 'lose', 'win', 'power']) {
      const a = new Audio('assets/' + n + '.wav');
      a.preload = 'auto';
      this.sounds[n] = a;
    }
  }

  _play(name) {
    const s = this.sounds[name];
    if (!s) return;
    const c = s.cloneNode();
    c.volume = 0.45;
    c.play().catch(() => {});
  }

  // ────────────────────────────────────────────────────
  //  INPUT
  // ────────────────────────────────────────────────────
  _bindInput() {
    document.getElementById('startBtn').onclick = () => this.startGame();

    this.canvas.addEventListener('mousemove', e => {
      const r = this.canvas.getBoundingClientRect();
      this.mouseX = (e.clientX - r.left) * (this.W / r.width);
    });

    this.canvas.addEventListener('click', () => this._action());

    document.addEventListener('keydown', e => {
      if (e.code === 'Space') { e.preventDefault(); this._action(); }
      if (e.code === 'KeyP' && this.running) this._togglePause();
    });
  }

  _action() {
    if (!this.running || this.paused) return;
    if (this.ballReady) {
      this.ballReady = false;
      for (const b of this.balls) b.attached = false;
    } else if (this.activePU.laser) {
      this._fireLaser();
    }
  }

  // ────────────────────────────────────────────────────
  //  LEVELS
  // ────────────────────────────────────────────────────
  // 0=empty 1-3=colored(1hp each) 7=silver(2hp) 8=gold(∞)
  _getLayout(lvl) {
    const LAYOUTS = [
      // 1 – stripes
      [
        [0,1,1,1,1,1,1,1,1,0],
        [0,2,2,2,2,2,2,2,2,0],
        [0,3,3,3,3,3,3,3,3,0],
        [0,1,1,1,1,1,1,1,1,0],
        [0,2,2,2,2,2,2,2,2,0],
      ],
      // 2 – diamond
      [
        [0,0,0,0,1,1,0,0,0,0],
        [0,0,0,2,2,2,2,0,0,0],
        [0,0,3,3,7,7,3,3,0,0],
        [0,0,0,2,2,2,2,0,0,0],
        [0,0,0,0,1,1,0,0,0,0],
      ],
      // 3 – fortress
      [
        [8,1,1,1,8,8,1,1,1,8],
        [1,0,2,0,1,1,0,2,0,1],
        [1,2,0,2,7,7,2,0,2,1],
        [1,0,2,0,1,1,0,2,0,1],
        [8,3,3,3,8,8,3,3,3,8],
      ],
      // 4 – checkerboard
      [
        [1,0,2,0,3,0,1,0,2,0],
        [0,7,0,7,0,7,0,7,0,7],
        [2,0,3,0,1,0,2,0,3,0],
        [0,7,0,7,0,7,0,7,0,7],
        [3,0,1,0,2,0,3,0,1,0],
      ],
      // 5 – boss
      [
        [8,8,8,8,8,8,8,8,8,8],
        [8,1,1,1,7,7,1,1,1,8],
        [8,1,3,3,3,3,3,3,1,8],
        [8,7,3,8,8,8,8,3,7,8],
        [8,7,3,8,2,2,8,3,7,8],
      ],
    ];
    return LAYOUTS[Math.min(lvl - 1, LAYOUTS.length - 1)];
  }

  _initBricks() {
    this.bricks = [];
    const layout = this._getLayout(this.level);
    const cols   = layout[0].length;
    const bw = 60, bh = 22, gx = 6, gy = 5;
    const totalW = cols * bw + (cols - 1) * gx;
    const sx = (this.W - totalW) / 2;
    const sy = 50;

    for (let r = 0; r < layout.length; r++) {
      for (let c = 0; c < cols; c++) {
        const t = layout[r][c];
        if (!t) continue;
        this.bricks.push({
          x: sx + c * (bw + gx),
          y: sy + r * (bh + gy),
          w: bw, h: bh,
          type: t,
          hp: t === 7 ? 2 : (t === 8 ? Infinity : 1),
          flash: 0,
        });
      }
    }
  }

  // ────────────────────────────────────────────────────
  //  GAME FLOW
  // ────────────────────────────────────────────────────
  startGame() {
    this.score      = 0;
    this.lives      = 3;
    this.level      = 1;
    this.combo      = 0;
    this.activePU   = {};
    this.powerups   = [];
    this.lasers     = [];
    this.particles  = [];
    this.paddle.w   = 110;
    this._initBricks();
    this._resetBall();
    this._updateHUD();
    this._updatePUBar();
    this._hideOverlay();
    this.running = true;
    this.paused  = false;
  }

  _resetBall() {
    this.balls = [{
      x: this.paddle.x + this.paddle.w / 2,
      y: this.paddle.y - 10,
      r: 8,
      vx: 3.2 * (Math.random() > 0.5 ? 1 : -1),
      vy: -3.2,
      trail: [],
      attached: true,
    }];
    this.ballReady = true;
  }

  _togglePause() {
    this.paused = !this.paused;
    if (this.paused) {
      this._showOverlay('ПАУЗА', 'Нажми P чтобы продолжить');
    } else {
      this._hideOverlay();
    }
  }

  // ────────────────────────────────────────────────────
  //  UPDATE
  // ────────────────────────────────────────────────────
  _loop() {
    if (!this.paused) this._update();
    this._draw();
    requestAnimationFrame(() => this._loop());
  }

  _update() {
    if (!this.running) return;

    // Paddle
    const tx = this.mouseX - this.paddle.w / 2;
    this.paddle.x += (tx - this.paddle.x) * 0.28;
    this.paddle.x  = Math.max(0, Math.min(this.W - this.paddle.w, this.paddle.x));
    if (this.paddle.flash > 0) this.paddle.flash--;

    // Balls
    for (const b of this.balls) {
      if (b.attached) {
        b.x = this.paddle.x + this.paddle.w / 2;
        b.y = this.paddle.y - b.r - 1;
        continue;
      }
      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > 10) b.trail.shift();

      const spd = this.activePU.slow ? 0.55 : 1;
      b.x += b.vx * spd;
      b.y += b.vy * spd;

      if (b.x - b.r < 0)      { b.x = b.r;       b.vx =  Math.abs(b.vx); this._play('hit'); }
      if (b.x + b.r > this.W) { b.x = this.W-b.r; b.vx = -Math.abs(b.vx); this._play('hit'); }
      if (b.y - b.r < 0)      { b.y = b.r;        b.vy =  Math.abs(b.vy); }

      if (this._hitsP(b)) {
        b.y = this.paddle.y - b.r;
        const rel = (b.x - this.paddle.x) / this.paddle.w;
        const ang = (rel - 0.5) * 2.2;
        const s   = Math.min(Math.sqrt(b.vx*b.vx + b.vy*b.vy) * 1.005, 9);
        b.vx = Math.sin(ang) * s;
        b.vy = -Math.abs(Math.cos(ang) * s);
        if (Math.abs(b.vy) < 1.5) b.vy = -1.5;
        this.paddle.flash = 8;
        this._play('hit');
        if (this.activePU.catch) { b.attached = true; this.ballReady = true; }
      }

      this._brickCollide(b);
      if (b.y - b.r > this.H) b._dead = true;
    }

    this.balls = this.balls.filter(b => !b._dead);
    if (!this.balls.length) { this._loseLife(); return; }

    // Lasers
    for (const l of this.lasers) {
      l.y -= 7;
      if (l.y < 0) { l._dead = true; continue; }
      for (const br of this.bricks) {
        if (!br._dead && l.x >= br.x && l.x <= br.x+br.w && l.y >= br.y && l.y <= br.y+br.h) {
          l._dead = true; this._hitBrick(br, l.x, l.y); break;
        }
      }
    }
    this.lasers = this.lasers.filter(l => !l._dead);

    // Powerup capsules
    for (const p of this.powerups) {
      p.y += 2.5; p.rot += 0.04;
      if (p.y > this.H) { p._dead = true; continue; }
      if (p.x+14 > this.paddle.x && p.x-14 < this.paddle.x+this.paddle.w &&
          p.y+10 > this.paddle.y && p.y-10 < this.paddle.y+this.paddle.h) {
        p._dead = true; this._applyPU(p.key);
      }
    }
    this.powerups = this.powerups.filter(p => !p._dead);

    // Particles
    this.particles = this.particles.filter(p => {
      p.x += p.vx; p.y += p.vy; p.vy += 0.12; return --p.life > 0;
    });

    // PU timers
    let puChanged = false;
    for (const k of Object.keys(this.activePU)) {
      if (--this.activePU[k] <= 0) {
        delete this.activePU[k];
        if (k === 'expand') this.paddle.w = 110;
        puChanged = true;
      }
    }
    if (puChanged) this._updatePUBar();

    // Combo timeout
    if (this.combo > 0 && ++this.comboTimer > 90) { this.combo = 0; this.comboTimer = 0; }

    // Win?
    if (!this.bricks.some(b => !b._dead && b.type !== 8)) this._levelClear();
  }

  _hitsP(b) {
    return b.x+b.r > this.paddle.x && b.x-b.r < this.paddle.x+this.paddle.w &&
           b.y+b.r > this.paddle.y && b.y-b.r < this.paddle.y+this.paddle.h && b.vy > 0;
  }

  _brickCollide(b) {
    for (const br of this.bricks) {
      if (br._dead) continue;
      const cx = Math.max(br.x, Math.min(b.x, br.x+br.w));
      const cy = Math.max(br.y, Math.min(b.y, br.y+br.h));
      const dx = b.x-cx, dy = b.y-cy;
      if (dx*dx + dy*dy < b.r*b.r) {
        if (Math.abs(dx) > Math.abs(dy)) b.vx = -b.vx; else b.vy = -b.vy;
        this._hitBrick(br, b.x, b.y); break;
      }
    }
  }

  _hitBrick(br, bx, by) {
    if (br.type === 8) { br.flash = 12; this._spawnParts(bx, by, '#ffd700', 4); return; }
    br.flash = 10;
    if (--br.hp <= 0) {
      br._dead = true;
      this.bricks = this.bricks.filter(b => b !== br);
      this.combo++; this.comboTimer = 0;
      const pts = (br.type === 7 ? 70 : 50) * Math.max(1, this.combo);
      this.score += pts;
      this._updateHUD();
      this._scorePop(bx, by, pts);
      this._spawnParts(br.x+br.w/2, br.y+br.h/2, this._brickCol(br), 14);
      this._play('break');
      if (Math.random() < 0.25) this._dropPU(br);
    } else {
      this._spawnParts(bx, by, '#c0c0c0', 4); this._play('hit');
    }
  }

  _brickCol(br) {
    if (br.type === 8) return '#ffd700';
    if (br.type === 7) return '#c0c0c0';
    return ['#ff9800','#f44336','#9c27b0'][br.type-1] || '#fff';
  }

  // ────────────────────────────────────────────────────
  //  POWER-UPS
  // ────────────────────────────────────────────────────
  _dropPU(brick) {
    const keys = ['expand','slow','laser','multi','catch','life'];
    this.powerups.push({
      x: brick.x + brick.w/2,
      y: brick.y + brick.h,
      key: keys[Math.floor(Math.random()*keys.length)],
      rot: 0,
    });
  }

  _applyPU(key) {
    this._play('power');
    const D = 600; // ~10s
    switch (key) {
      case 'expand': this.paddle.w = 170; this.activePU.expand = D; break;
      case 'slow':   this.activePU.slow   = D; break;
      case 'laser':  this.activePU.laser  = D; break;
      case 'catch':  this.activePU.catch  = D; break;
      case 'multi':  this._multiball(); break;
      case 'life':
        this.lives = Math.min(5, this.lives + 1);
        this._updateHUD(); this._flash('rgba(255,68,136,0.25)'); break;
    }
    if (key !== 'life' && key !== 'multi') this._updatePUBar();
  }

  _multiball() {
    const alive = this.balls.filter(b => !b.attached);
    for (const b of alive) {
      const s = Math.sqrt(b.vx*b.vx + b.vy*b.vy);
      this.balls.push({ ...b, trail:[], vx: s*0.7,  vy: -s*0.7 });
      this.balls.push({ ...b, trail:[], vx: -s*0.7, vy: -s*0.7 });
    }
  }

  _fireLaser() {
    this.lasers.push({ x: this.paddle.x + 8,              y: this.paddle.y });
    this.lasers.push({ x: this.paddle.x + this.paddle.w - 8, y: this.paddle.y });
  }

  // ────────────────────────────────────────────────────
  //  PARTICLES / EFFECTS
  // ────────────────────────────────────────────────────
  _spawnParts(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.PI*2*i/n + Math.random()*0.5;
      const s = 1.5 + Math.random()*3;
      this.particles.push({ x, y, vx:Math.cos(a)*s, vy:Math.sin(a)*s-1,
        color, r:1.5+Math.random()*2, life:20+Math.random()*20 });
    }
  }

  _scorePop(x, y, pts) {
    const wr = document.getElementById('wrapper');
    const cr = this.canvas.getBoundingClientRect();
    const wR = wr.getBoundingClientRect();
    const sx = cr.width / this.W, sy = cr.height / this.H;
    const el = document.createElement('div');
    el.className   = 'score-pop';
    el.textContent = '+' + pts;
    el.style.left  = (cr.left - wR.left + x*sx - 12) + 'px';
    el.style.top   = (cr.top  - wR.top  + (y-8)*sy) + 'px';
    wr.appendChild(el);
    setTimeout(() => el.remove(), 900);
  }

  _flash(color) {
    const el = document.createElement('canvas');
    el.width = this.W; el.height = this.H;
    el.style.cssText = 'position:absolute;top:40px;left:0;pointer-events:none;z-index:18;transition:opacity .3s';
    el.getContext('2d').fillStyle = color;
    el.getContext('2d').fillRect(0, 0, this.W, this.H);
    document.getElementById('wrapper').appendChild(el);
    requestAnimationFrame(() => el.style.opacity = '0');
    setTimeout(() => el.remove(), 400);
  }

  // ────────────────────────────────────────────────────
  //  GAME EVENTS
  // ────────────────────────────────────────────────────
  _loseLife() {
    this.lives--;
    this._play('lose');
    this.activePU  = {};
    this.powerups  = [];
    this.lasers    = [];
    this.paddle.w  = 110;
    this._updateHUD();
    this._updatePUBar();
    this._flash('rgba(255,0,110,0.2)');

    if (this.lives <= 0) {
      this.running = false;
      this._saveHi();
      setTimeout(() => {
        // Title via textContent so emoji renders
        this._showOverlay(
          'GAME OVER 💀',
          `<div class="final-score">СЧЁТ</div>
           <div class="final-score-val">${String(this.score).padStart(6,'0')}</div>
           <div class="highscore-row">РЕКОРД: <span>${String(this.hiScore).padStart(6,'0')}</span></div>`
        );
        document.getElementById('title').className = 'title-lose';
        this._addBtn('↺ ЕЩЁ РАЗ',   () => this.startGame());
        this._addBtn('⌂ МЕНЮ',       () => location.reload(), true);
      }, 600);
    } else {
      setTimeout(() => { if (this.lives > 0) this._resetBall(); }, 500);
    }
  }

  _levelClear() {
    if (!this.running) return;
    this.running = false;
    this._play('win');
    const bonus = this.lives * 500;
    this.score += bonus;
    this._saveHi();
    this._updateHUD();
    this.level++;

    if (this.level > this.maxLevel) {
      setTimeout(() => {
        this._showOverlay(
          'ПОБЕДА 🎉',
          `<div class="final-score">ИТОГОВЫЙ СЧЁТ</div>
           <div class="final-score-val">${String(this.score).padStart(6,'0')}</div>
           <div class="highscore-row">РЕКОРД: <span>${String(this.hiScore).padStart(6,'0')}</span></div>
           <p style="font-size:9px;color:rgba(255,255,255,0.4);letter-spacing:1px;margin-top:4px">Ты уничтожил крепость!</p>`
        );
        document.getElementById('title').className = 'title-win';
        this._addBtn('↺ ИГРАТЬ СНОВА', () => this.startGame());
      }, 400);
    } else {
      setTimeout(() => {
        this._showOverlay(
          `УРОВЕНЬ ${this.level - 1} ПРОЙДЕН 🏆`,
          `<div class="final-score">БОНУС ЗА ЖИЗНИ: +${bonus}</div>
           <div class="level-clear-banner">СЛЕДУЮЩИЙ: ${this.level}</div>`
        );
        document.getElementById('title').className = 'title-win';
        this._addBtn('▶ ДАЛЬШЕ', () => {
          this.activePU  = {};
          this.powerups  = [];
          this.lasers    = [];
          this.paddle.w  = 110;
          this._initBricks();
          this._resetBall();
          this._updateHUD();
          this._updatePUBar();
          this._hideOverlay();
          this.running = true;
          this.paused  = false;
        });
      }, 300);
    }
  }

  _saveHi() {
    if (this.score > this.hiScore) {
      this.hiScore = this.score;
      localStorage.setItem('bkout_hi', this.hiScore);
    }
  }

  // ────────────────────────────────────────────────────
  //  OVERLAY HELPERS
  // ────────────────────────────────────────────────────
  _showOverlay(titleText, bodyHTML) {
    const o = document.getElementById('overlay');
    const t = document.getElementById('title');
    const s = document.getElementById('subtitle');

    // Remove previous extra buttons
    o.querySelectorAll('.extra-btns').forEach(el => el.remove());

    t.textContent = titleText; // textContent — emoji корректно!
    t.className   = '';
    s.innerHTML   = bodyHTML;
    o.classList.add('show');
  }

  _hideOverlay() {
    document.getElementById('overlay').classList.remove('show');
  }

  _addBtn(label, fn, secondary = false) {
    const o    = document.getElementById('overlay');
    let   wrap = o.querySelector('.extra-btns');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'extra-btns';
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-top:4px';
      o.querySelector('.panel').appendChild(wrap);
    }
    const btn = document.createElement('button');
    btn.textContent = label;
    if (secondary) btn.className = 'btn-secondary';
    btn.onclick = fn;
    wrap.appendChild(btn);
  }

  // ────────────────────────────────────────────────────
  //  HUD
  // ────────────────────────────────────────────────────
  _updateHUD() {
    document.getElementById('hud-score').textContent = String(this.score).padStart(6, '0');
    document.getElementById('hud-level').textContent = String(this.level).padStart(2, '0');
    // Emoji hearts via textContent
    document.getElementById('hud-lives').textContent =
      '❤️'.repeat(this.lives) + '🖤'.repeat(Math.max(0, 3 - this.lives));
  }

  _updatePUBar() {
    const bar = document.getElementById('powerup-bar');
    const entries = Object.entries(this.activePU);
    if (!entries.length) { bar.textContent = ''; return; }
    const D = 600;
    const COLS = { expand:'#39ff14', slow:'#00f5ff', laser:'#ff006e', catch:'#ffe600', life:'#ff4488' };
    bar.innerHTML = entries.map(([k, rem]) => {
      const c = COLS[k] || '#fff';
      const p = (rem / D * 100).toFixed(1);
      return `<span class="pu-active">
        <span style="color:${c}">${k.toUpperCase()}</span>
        <span class="pu-timer"><span class="pu-timer-fill" style="width:${p}%;background:${c}"></span></span>
      </span>`;
    }).join('');
  }

  // ────────────────────────────────────────────────────
  //  DRAW
  // ────────────────────────────────────────────────────
  _draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.W, this.H);

    // Grid
    ctx.strokeStyle = 'rgba(0,229,255,0.022)';
    ctx.lineWidth   = 1;
    for (let x = 0; x < this.W; x += 48) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,this.H); ctx.stroke(); }
    for (let y = 0; y < this.H; y += 48) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(this.W,y); ctx.stroke(); }

    this._drawBricks();
    this._drawPaddle();
    this._drawBalls();
    this._drawLasers();
    this._drawPowerups();
    this._drawParticles();
    this._drawCombo();
  }

  _drawBricks() {
    const ctx = this.ctx;
    for (const br of this.bricks) {
      if (br._dead) continue;
      ctx.save();
      if (br.flash > 0) { ctx.shadowBlur = 16; ctx.shadowColor = this._brickCol(br); }
      const img = br.type === 8 ? this.imgs.brickGold :
                  br.type === 7 ? this.imgs.brick3 :
                  this.imgs['brick' + br.type];
      if (img) {
        ctx.drawImage(img, br.x, br.y, br.w, br.h);
      } else {
        ctx.fillStyle = this._brickCol(br);
        ctx.fillRect(br.x, br.y, br.w, br.h);
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.fillRect(br.x+3, br.y+2, br.w-6, 3);
      }
      // Silver crack on second hit
      if (br.type === 7 && br.hp === 1) {
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(br.x+br.w*0.35, br.y+2);
        ctx.lineTo(br.x+br.w*0.45, br.y+br.h*0.55);
        ctx.lineTo(br.x+br.w*0.58, br.y+br.h-3);
        ctx.stroke();
      }
      ctx.restore();
      if (br.flash > 0) br.flash--;
    }
  }

  _drawPaddle() {
    const ctx = this.ctx;
    const p   = this.paddle;
    const col = this.activePU.laser ? '#ff006e' : this.activePU.expand ? '#39ff14' : '#00e5ff';
    ctx.save();
    ctx.shadowBlur  = p.flash ? 20 : 10;
    ctx.shadowColor = col;
    const img = this.imgs.paddle;
    if (img) {
      ctx.drawImage(img, p.x, p.y, p.w, p.h);
    } else {
      const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y+p.h);
      g.addColorStop(0, '#80f8ff'); g.addColorStop(1, col);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(p.x, p.y, p.w, p.h, 4); ctx.fill();
    }
    if (this.activePU.laser) {
      ctx.shadowColor = '#ff006e'; ctx.fillStyle = '#ff006e';
      ctx.fillRect(p.x+2, p.y-7, 7, 7);
      ctx.fillRect(p.x+p.w-9, p.y-7, 7, 7);
    }
    ctx.restore();
  }

  _drawBalls() {
    const ctx = this.ctx;
    const img = this.imgs.ball;
    for (const b of this.balls) {
      for (let i = 0; i < b.trail.length; i++) {
        const t = b.trail[i], a = i/b.trail.length;
        ctx.beginPath(); ctx.arc(t.x, t.y, b.r*a*0.65, 0, Math.PI*2);
        ctx.fillStyle = `rgba(0,229,255,${a*0.3})`; ctx.fill();
      }
      ctx.save();
      ctx.shadowBlur = 14; ctx.shadowColor = '#00e5ff';
      if (img) {
        ctx.drawImage(img, b.x-b.r, b.y-b.r, b.r*2, b.r*2);
      } else {
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI*2); ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawLasers() {
    const ctx = this.ctx;
    ctx.save(); ctx.shadowBlur = 8; ctx.shadowColor = '#ff006e'; ctx.fillStyle = '#ff006e';
    for (const l of this.lasers) ctx.fillRect(l.x-2, l.y-10, 4, 14);
    ctx.restore();
  }

  _drawPowerups() {
    const ctx  = this.ctx;
    const COLS = { expand:'#39ff14', slow:'#00f5ff', laser:'#ff006e',
                   multi:'#bf5fff', catch:'#ffe600', life:'#ff4488' };
    for (const p of this.powerups) {
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      const c = COLS[p.key] || '#fff';
      ctx.shadowBlur = 8; ctx.shadowColor = c;
      const img = this.imgs['pu_' + p.key];
      if (img) {
        ctx.drawImage(img, -14, -14, 28, 28);
      } else {
        ctx.fillStyle = c + '33'; ctx.strokeStyle = c; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.roundRect(-14,-10,28,20,4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = c; ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(p.key[0].toUpperCase(), 0, 0);
      }
      ctx.restore();
    }
  }

  _drawParticles() {
    const ctx = this.ctx;
    for (const p of this.particles) {
      ctx.save(); ctx.globalAlpha = p.life/40;
      ctx.shadowBlur = 5; ctx.shadowColor = p.color; ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
      ctx.restore();
    }
  }

  _drawCombo() {
    if (this.combo < 2) return;
    const ctx = this.ctx;
    const a   = this.comboTimer < 60 ? 1 : Math.max(0, 1-(this.comboTimer-60)/30);
    ctx.save(); ctx.globalAlpha = a;
    ctx.fillStyle = '#ffe600'; ctx.shadowBlur = 10; ctx.shadowColor = '#ffe600';
    ctx.font = 'bold 13px "Press Start 2P",monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`x${this.combo} COMBO!`, this.W/2, 28);
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => { window._game = new Game(); });
