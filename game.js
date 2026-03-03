(() => {
  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");

  const elHp = document.getElementById("hp");
  const elLv = document.getElementById("lv");
  const elXp = document.getElementById("xp");
  const elXpNeed = document.getElementById("xpNeed");
  const elKills = document.getElementById("kills");
  const elDmg = document.getElementById("dmg");
  const elFr = document.getElementById("fr");
  const elSpd = document.getElementById("spd");

  const overlay = document.getElementById("overlay");
  const choicesEl = document.getElementById("choices");

  const startScreen = document.getElementById("start");
  const btnStart = document.getElementById("btnStart");

  const joystick = document.getElementById("joystick");
  const stick = joystick.querySelector(".stick");

  const DPR = Math.min(2, window.devicePixelRatio || 1);

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.floor(w * DPR);
    canvas.height = Math.floor(h * DPR);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const len = (x, y) => Math.hypot(x, y);
  const norm = (x, y) => {
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };

  // --- Game state ---
  let running = false;
  let paused = false;
  let time = 0;

  const world = {
    w: 4000,
    h: 4000,
  };

  const player = {
    x: world.w / 2,
    y: world.h / 2,
    r: 14,
    hp: 100,
    hpMax: 100,
    spd: 260, // px/s
    dmg: 10,
    fireRate: 4.0, // per second
    bulletSpeed: 720,
    bulletLife: 1.2,
    knock: 70,
    magnet: 120,
    multi: 1,
    spread: 0.18,
    crit: 0.06,
    critMul: 2.0,
    iFrame: 0,
  };

  const cam = { x: player.x, y: player.y };
  const bullets = [];
  const enemies = [];
  const drops = [];

  let kills = 0;
  let xp = 0;
  let level = 1;
  let xpNeed = 10;

  let fireCd = 0;
  let spawnT = 0;
  let spawnEvery = 0.75; // seconds
  let diff = 1;

  // Input
  const keys = new Set();
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      paused = !paused;
      e.preventDefault();
    }
    keys.add(e.code);
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));

  // Touch joystick
  let touchOn = false;
  let joyActive = false;
  let joyId = null;
  let joyCx = 0, joyCy = 0;
  let joyDx = 0, joyDy = 0;

  function isTouchDevice() {
    return "ontouchstart" in window || navigator.maxTouchPoints > 0;
  }

  function showJoystick(show) {
    joystick.style.display = show ? "block" : "none";
  }

  if (isTouchDevice()) {
    touchOn = true;
    showJoystick(true);
  }

  function setStick(dx, dy) {
    const max = 46;
    const d = Math.hypot(dx, dy);
    const s = d > max ? max / d : 1;
    stick.style.transform = `translate(${dx * s}px, ${dy * s}px)`;
  }

  function joyPointerDown(e) {
    if (!touchOn) return;
    const rect = joystick.getBoundingClientRect();
    const x = (e.clientX ?? e.touches?.[0]?.clientX) - rect.left;
    const y = (e.clientY ?? e.touches?.[0]?.clientY) - rect.top;
    const cx = rect.width / 2, cy = rect.height / 2;
    const dx = x - cx, dy = y - cy;
    if (Math.hypot(dx, dy) <= rect.width / 2 + 10) {
      joyActive = true;
      joyId = e.pointerId ?? e.changedTouches?.[0]?.identifier ?? null;
      joyCx = cx; joyCy = cy;
      joyDx = dx; joyDy = dy;
      setStick(joyDx, joyDy);
      e.preventDefault?.();
    }
  }

  function joyPointerMove(e) {
    if (!joyActive) return;
    const rect = joystick.getBoundingClientRect();
    const x = (e.clientX ?? e.touches?.[0]?.clientX) - rect.left;
    const y = (e.clientY ?? e.touches?.[0]?.clientY) - rect.top;
    joyDx = x - joyCx;
    joyDy = y - joyCy;
    setStick(joyDx, joyDy);
    e.preventDefault?.();
  }

  function joyPointerUp(e) {
    if (!joyActive) return;
    joyActive = false;
    joyId = null;
    joyDx = 0; joyDy = 0;
    setStick(0, 0);
    e.preventDefault?.();
  }

  // Pointer events preferred, fallback touch
  joystick.addEventListener("pointerdown", joyPointerDown);
  window.addEventListener("pointermove", joyPointerMove);
  window.addEventListener("pointerup", joyPointerUp);
  window.addEventListener("pointercancel", joyPointerUp);

  joystick.addEventListener("touchstart", joyPointerDown, { passive: false });
  window.addEventListener("touchmove", joyPointerMove, { passive: false });
  window.addEventListener("touchend", joyPointerUp, { passive: false });

  // --- Helpers ---
  function worldToScreen(x, y) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    return [x - cam.x + w / 2, y - cam.y + h / 2];
  }

  function screenToWorld(x, y) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    return [x + cam.x - w / 2, y + cam.y - h / 2];
  }

  function spawnEnemy() {
    const w = window.innerWidth, h = window.innerHeight;
    const margin = 260;
    // spawn around camera rectangle edges
    const side = Math.floor(rand(0, 4));
    let sx, sy;
    if (side === 0) { sx = rand(-margin, w + margin); sy = -margin; }
    if (side === 1) { sx = w + margin; sy = rand(-margin, h + margin); }
    if (side === 2) { sx = rand(-margin, w + margin); sy = h + margin; }
    if (side === 3) { sx = -margin; sy = rand(-margin, h + margin); }
    [sx, sy] = screenToWorld(sx, sy);

    const type = Math.random() < Math.min(0.18, 0.06 + diff * 0.015) ? "brute" : "grunt";
    const e = {
      x: sx,
      y: sy,
      r: type === "brute" ? 18 : 14,
      hp: type === "brute" ? 45 + diff * 8 : 22 + diff * 5,
      spd: type === "brute" ? 110 + diff * 6 : 150 + diff * 8,
      type,
      hitFlash: 0,
    };
    enemies.push(e);
  }

  function nearestEnemy() {
    let best = null;
    let bestD = Infinity;
    for (const e of enemies) {
      const d = Math.hypot(e.x - player.x, e.y - player.y);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  function fireAt(target) {
    if (!target) return;
    const baseAng = Math.atan2(target.y - player.y, target.x - player.x);
    const count = player.multi;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : (i - (count - 1) / 2);
      const ang = baseAng + t * player.spread;
      const vx = Math.cos(ang) * player.bulletSpeed;
      const vy = Math.sin(ang) * player.bulletSpeed;
      bullets.push({
        x: player.x,
        y: player.y,
        vx, vy,
        life: player.bulletLife,
        r: 4.2,
        dmg: player.dmg,
      });
    }
  }

  function addDrop(x, y, amt = 1) {
    drops.push({ x, y, r: 6, amt, t: 0 });
  }

  function giveXP(amount) {
    xp += amount;
    while (xp >= xpNeed) {
      xp -= xpNeed;
      level += 1;
      xpNeed = Math.floor(10 + (level - 1) * 6 + Math.pow(level - 1, 1.25));
      openLevelUp();
    }
  }

  function openLevelUp() {
    paused = true;
    overlay.classList.remove("hidden");
    choicesEl.innerHTML = "";

    const pool = [
      {
        t: "+伤害",
        s: "子弹更疼，割草更爽",
        apply: () => { player.dmg = Math.round(player.dmg * 1.18 + 2); },
      },
      {
        t: "+射速",
        s: "更快开火（上限挺高）",
        apply: () => { player.fireRate = Math.min(14, player.fireRate + 0.9); },
      },
      {
        t: "+移速",
        s: "走位更丝滑",
        apply: () => { player.spd = Math.min(520, player.spd + 40); },
      },
      {
        t: "+多重射击",
        s: "一次多发（霓虹弹幕来了）",
        apply: () => { player.multi = Math.min(6, player.multi + 1); },
      },
      {
        t: "+子弹速度",
        s: "更远更快命中",
        apply: () => { player.bulletSpeed = Math.min(1200, player.bulletSpeed + 120); },
      },
      {
        t: "+子弹寿命",
        s: "射程更长",
        apply: () => { player.bulletLife = Math.min(2.2, player.bulletLife + 0.2); },
      },
      {
        t: "+吸附范围",
        s: "经验球更爱你",
        apply: () => { player.magnet = Math.min(280, player.magnet + 30); },
      },
      {
        t: "回血",
        s: "立刻恢复一截血",
        apply: () => { player.hp = Math.min(player.hpMax, player.hp + Math.floor(player.hpMax * 0.28)); },
      },
      {
        t: "+暴击",
        s: "偶尔爆个大的",
        apply: () => { player.crit = Math.min(0.35, player.crit + 0.04); },
      },
    ];

    // pick 3 random distinct
    const picks = [];
    while (picks.length < 3) {
      const c = pool[Math.floor(Math.random() * pool.length)];
      if (!picks.includes(c)) picks.push(c);
    }

    for (const c of picks) {
      const div = document.createElement("div");
      div.className = "choice";
      div.innerHTML = `<div class="t">${c.t}</div><div class="s">${c.s}</div>`;
      div.onclick = () => {
        c.apply();
        overlay.classList.add("hidden");
        paused = false;
        syncHud();
      };
      choicesEl.appendChild(div);
    }
    syncHud();
  }

  function syncHud() {
    elHp.textContent = Math.max(0, Math.floor(player.hp));
    elLv.textContent = level;
    elXp.textContent = Math.floor(xp);
    elXpNeed.textContent = xpNeed;
    elKills.textContent = kills;
    elDmg.textContent = player.dmg;
    elFr.textContent = player.fireRate.toFixed(1);
    elSpd.textContent = Math.floor(player.spd);
  }

  // Background neon grid
  function drawBg() {
    const w = window.innerWidth;
    const h = window.innerHeight;

    ctx.fillStyle = "#05060a";
    ctx.fillRect(0, 0, w, h);

    // glow blobs
    const [cx, cy] = worldToScreen(player.x, player.y);
    const g1 = ctx.createRadialGradient(cx, cy, 0, cx, cy, 380);
    g1.addColorStop(0, "rgba(80,220,255,0.12)");
    g1.addColorStop(1, "rgba(80,220,255,0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(cx+220, cy+140, 0, cx+220, cy+140, 420);
    g2.addColorStop(0, "rgba(255,80,220,0.10)");
    g2.addColorStop(1, "rgba(255,80,220,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);

    // grid
    const grid = 70;
    const ox = (cam.x % grid);
    const oy = (cam.y % grid);

    ctx.lineWidth = 1;
    for (let x = -grid; x < w + grid; x += grid) {
      const xx = x - ox + w / 2;
      ctx.strokeStyle = "rgba(80,220,255,0.06)";
      ctx.beginPath();
      ctx.moveTo(xx, 0);
      ctx.lineTo(xx, h);
      ctx.stroke();
    }
    for (let y = -grid; y < h + grid; y += grid) {
      const yy = y - oy + h / 2;
      ctx.strokeStyle = "rgba(255,80,220,0.05)";
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.lineTo(w, yy);
      ctx.stroke();
    }
  }

  function drawEntityCircle(x, y, r, fill, glow, stroke) {
    const [sx, sy] = worldToScreen(x, y);
    // glow
    if (glow) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 3.2);
      g.addColorStop(0, glow);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // body
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();

    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function draw() {
    drawBg();

    // drops
    for (const d of drops) {
      const t = (Math.sin((time + d.t) * 6) + 1) * 0.5;
      drawEntityCircle(d.x, d.y, d.r + t * 1.5, "rgba(120,255,210,0.85)", "rgba(120,255,210,0.18)", "rgba(120,255,210,0.35)");
    }

    // bullets
    for (const b of bullets) {
      drawEntityCircle(b.x, b.y, b.r, "rgba(255,255,255,0.92)", "rgba(80,220,255,0.22)");
    }

    // enemies
    for (const e of enemies) {
      const fill = e.type === "brute" ? "rgba(255,120,120,0.85)" : "rgba(255,80,220,0.82)";
      const glow = e.type === "brute" ? "rgba(255,120,120,0.18)" : "rgba(255,80,220,0.18)";
      const stroke = e.hitFlash > 0 ? "rgba(255,255,255,0.75)" : "rgba(255,80,220,0.25)";
      drawEntityCircle(e.x, e.y, e.r, fill, glow, stroke);

      // hp bar
      const [sx, sy] = worldToScreen(e.x, e.y);
      const bw = 34, bh = 5;
      const p = clamp(e.hp / (e.type === "brute" ? (45 + diff * 8) : (22 + diff * 5)), 0, 1);
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(sx - bw / 2, sy - e.r - 12, bw, bh);
      ctx.fillStyle = "rgba(80,220,255,0.85)";
      ctx.fillRect(sx - bw / 2, sy - e.r - 12, bw * p, bh);
    }

    // player
    const shield = player.iFrame > 0 ? "rgba(80,220,255,0.22)" : "rgba(80,220,255,0.14)";
    drawEntityCircle(player.x, player.y, player.r, "rgba(80,220,255,0.92)", shield, "rgba(255,80,220,0.22)");

    // HP ring
    const [px, py] = worldToScreen(player.x, player.y);
    ctx.strokeStyle = "rgba(255,80,220,0.25)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(px, py, player.r + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (player.hp / player.hpMax));
    ctx.stroke();

    // pause overlay
    if (!running) return;
    if (paused && overlay.classList.contains("hidden")) {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.font = "700 22px system-ui";
      ctx.fillText("暂停（空格继续）", 18, 40);
    }
  }

  function update(dt) {
    time += dt;

    // difficulty ramp
    diff = 1 + time / 18;
    spawnEvery = Math.max(0.22, 0.75 - time / 120);

    // camera follow
    cam.x += (player.x - cam.x) * (1 - Math.pow(0.0001, dt));
    cam.y += (player.y - cam.y) * (1 - Math.pow(0.0001, dt));

    // input direction
    let ix = 0, iy = 0;
    if (keys.has("KeyW") || keys.has("ArrowUp")) iy -= 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) iy += 1;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) ix -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) ix += 1;

    // joystick override (normalize)
    if (touchOn && joyActive) {
      const [nx, ny] = norm(joyDx, joyDy);
      const mag = clamp(Math.hypot(joyDx, joyDy) / 46, 0, 1);
      ix = nx * mag;
      iy = ny * mag;
    }

    // move
    if (ix || iy) {
      const [nx, ny] = norm(ix, iy);
      player.x += nx * player.spd * dt;
      player.y += ny * player.spd * dt;
      player.x = clamp(player.x, 0, world.w);
      player.y = clamp(player.y, 0, world.h);
    }

    // spawn
    spawnT -= dt;
    if (spawnT <= 0) {
      const batch = 1 + Math.floor(diff / 4);
      for (let i = 0; i < batch; i++) spawnEnemy();
      spawnT = spawnEvery;
    }

    // auto fire
    fireCd -= dt;
    if (fireCd <= 0) {
      const t = nearestEnemy();
      fireAt(t);
      fireCd = 1 / player.fireRate;
    }

    // bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      if (b.life <= 0) {
        bullets.splice(i, 1);
        continue;
      }

      // hit test
      for (let j = enemies.length - 1; j >= 0; j--) {
        const e = enemies[j];
        const d = Math.hypot(e.x - b.x, e.y - b.y);
        if (d < e.r + b.r) {
          // damage
          let dmg = b.dmg;
          if (Math.random() < player.crit) dmg = Math.round(dmg * player.critMul);
          e.hp -= dmg;
          e.hitFlash = 0.08;

          // knockback
          const [nx, ny] = norm(e.x - player.x, e.y - player.y);
          e.x += nx * player.knock * dt;
          e.y += ny * player.knock * dt;

          // bullet vanish
          bullets.splice(i, 1);
          if (e.hp <= 0) {
            enemies.splice(j, 1);
            kills += 1;
            addDrop(e.x, e.y, e.type === "brute" ? 3 : 1);
            giveXP(e.type === "brute" ? 4 : 1);
          }
          break;
        }
      }
    }

    // enemies move + damage
    player.iFrame = Math.max(0, player.iFrame - dt);
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.hitFlash = Math.max(0, e.hitFlash - dt);

      const [nx, ny] = norm(player.x - e.x, player.y - e.y);
      e.x += nx * e.spd * dt;
      e.y += ny * e.spd * dt;

      const d = Math.hypot(player.x - e.x, player.y - e.y);
      if (d < player.r + e.r) {
        if (player.iFrame <= 0) {
          player.hp -= (e.type === "brute" ? 14 : 9);
          player.iFrame = 0.35;
          if (player.hp <= 0) {
            player.hp = 0;
            gameOver();
            return;
          }
        }
      }
    }

    // magnet drops
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.t += dt;
      const dd = Math.hypot(player.x - d.x, player.y - d.y);
      if (dd < player.magnet) {
        const [nx, ny] = norm(player.x - d.x, player.y - d.y);
        d.x += nx * (420 + (player.magnet - dd) * 4) * dt;
        d.y += ny * (420 + (player.magnet - dd) * 4) * dt;
      }
      if (dd < player.r + d.r + 8) {
        drops.splice(i, 1);
        // already gave xp on kill, keep this as tiny bonus / feel
        giveXP(d.amt * 0.4);
      }
    }

    syncHud();
  }

  function gameOver() {
    paused = true;
    overlay.classList.remove("hidden");
    choicesEl.innerHTML = "";
    document.getElementById("ovTitle").textContent = "寄了 😵";
    document.getElementById("ovDesc").textContent = `坚持了 ${time.toFixed(1)} 秒｜击杀 ${kills} 个`;
    const c1 = document.createElement("div");
    c1.className = "choice";
    c1.innerHTML = `<div class="t">再来一局</div><div class="s">重新开始（更强更快更爽）</div>`;
    c1.onclick = () => location.reload();
    choicesEl.appendChild(c1);
  }

  // Loop
  let last = 0;
  function loop(ts) {
    if (!running) return;
    const now = ts / 1000;
    const dt = Math.min(0.033, now - last || 0);
    last = now;

    if (!paused) update(dt);
    draw();

    requestAnimationFrame(loop);
  }

  btnStart.onclick = () => {
    running = true;
    paused = false;
    startScreen.style.display = "none";
    overlay.classList.add("hidden");
    syncHud();
    requestAnimationFrame(loop);
  };

  // Prevent scrolling on mobile while playing
  window.addEventListener("touchmove", (e) => {
    if (running) e.preventDefault();
  }, { passive: false });

  syncHud();
})();