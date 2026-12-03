// Smooth 60fps articulated SVG figure demonstrations for each ab exercise.
// Coordinate space: viewBox="0 0 360 200", mat surface at y = 166.

const SVG_NS = "http://www.w3.org/2000/svg";
const MAT_Y = 166;

function el(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpPt(p1, p2, t) {
  return [lerp(p1[0], p2[0], t), lerp(p1[1], p2[1], t)];
}

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function clamp01(t) {
  return Math.max(0, Math.min(1, t));
}

// 2-bone analytical inverse kinematics in 2D.
// Returns joint point (elbow/knee) bending in `bendDir` (+1 or -1).
function solveIK(root, target, l1, l2, bendDir = 1) {
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  const rawDist = Math.hypot(dx, dy) || 0.0001;
  const maxD = Math.max(0.001, l1 + l2 - 0.5);
  const minD = Math.abs(l1 - l2) + 0.5;
  const d = Math.min(maxD, Math.max(minD, rawDist));

  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));

  const ux = dx / rawDist;
  const uy = dy / rawDist;
  const mx = root[0] + a * ux;
  const my = root[1] + a * uy;

  return [mx - bendDir * h * uy, my + bendDir * h * ux];
}

function pathLine(...pts) {
  return pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`)
    .join(" ");
}

function quadArc(p0, ctrl, p1) {
  return `M${p0[0].toFixed(1)},${p0[1].toFixed(1)} Q${ctrl[0].toFixed(1)},${ctrl[1].toFixed(1)} ${p1[0].toFixed(1)},${p1[1].toFixed(1)}`;
}

// Color palette helper based on current phase
function palette(accent) {
  return {
    mat: "#292e38",
    matEdge: "#353c48",
    back: "#6d7585",
    front: "#f2f0ea",
    torso: "#e7e4dc",
    head: "#f2f0ea",
    accent,
    guide: "rgba(242, 240, 234, 0.14)",
  };
}

function buildScene(svg) {
  svg.innerHTML = "";

  const defs = el("defs");
  const glow = el("filter", { id: "core-glow", x: "-40%", y: "-40%", width: "180%", height: "180%" });
  glow.appendChild(el("feGaussianBlur", { stdDeviation: "5", result: "blur" }));
  const merge = el("feMerge");
  merge.appendChild(el("feMergeNode", { in: "blur" }));
  merge.appendChild(el("feMergeNode", { in: "SourceGraphic" }));
  glow.appendChild(merge);
  defs.appendChild(glow);
  svg.appendChild(defs);

  // Subtle floor grid / mat
  const bgLayer = el("g", { class: "layer-bg" });
  bgLayer.appendChild(
    el("rect", {
      x: 34,
      y: MAT_Y,
      width: 292,
      height: 7,
      rx: 3.5,
      fill: "#232730",
      stroke: "#323846",
      "stroke-width": 1,
    })
  );
  bgLayer.appendChild(
    el("line", {
      x1: 18,
      y1: MAT_Y + 7,
      x2: 342,
      y2: MAT_Y + 7,
      stroke: "#1d2129",
      "stroke-width": 1.5,
      "stroke-linecap": "round",
    })
  );
  svg.appendChild(bgLayer);

  const actor = el("g", { class: "actor" });
  svg.appendChild(actor);

  return actor;
}

function drawLimb(parent, pts, width, color, opacity = 1) {
  parent.appendChild(
    el("path", {
      d: pathLine(...pts),
      fill: "none",
      stroke: color,
      "stroke-width": width,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      opacity,
    })
  );
}

function drawHead(parent, center, r, color) {
  parent.appendChild(
    el("circle", {
      cx: center[0].toFixed(1),
      cy: center[1].toFixed(1),
      r,
      fill: color,
    })
  );
}

function drawCorePulse(parent, pt, accent, phase, rx = 18, ry = 10, angle = 0) {
  const pulse = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
  parent.appendChild(
    el("ellipse", {
      cx: pt[0].toFixed(1),
      cy: pt[1].toFixed(1),
      rx: (rx + pulse * 4).toFixed(1),
      ry: (ry + pulse * 2.5).toFixed(1),
      transform: `rotate(${angle.toFixed(1)} ${pt[0].toFixed(1)} ${pt[1].toFixed(1)})`,
      fill: accent,
      opacity: (0.16 + pulse * 0.18).toFixed(2),
      filter: "url(#core-glow)",
    })
  );
}

function drawArrowHead(parent, tip, angleRad, color, size = 6.5, opacity = 0.85) {
  const a1 = angleRad + Math.PI * 0.78;
  const a2 = angleRad - Math.PI * 0.78;
  const p1 = [tip[0] + Math.cos(a1) * size, tip[1] + Math.sin(a1) * size];
  const p2 = [tip[0] + Math.cos(a2) * size, tip[1] + Math.sin(a2) * size];
  parent.appendChild(
    el("path", {
      d: pathLine(p1, tip, p2),
      fill: "none",
      stroke: color,
      "stroke-width": 2,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      opacity,
    })
  );
}

// 1. REVERSE PLANK
function renderReversePlank(actor, t, colors) {
  const breath = Math.sin(t * 2.4) * 2.2;
  const footBack = [292, MAT_Y - 5];
  const footFront = [298, MAT_Y - 3];
  const hip = [202, 114 + breath * 0.7];
  const shoulder = [124, 92 + breath * 0.4];
  const head = [96, 84 + breath * 0.3];
  const handBack = [114, MAT_Y - 3];
  const handFront = [104, MAT_Y - 3];

  // Straight-line alignment guide
  actor.appendChild(
    el("line", {
      x1: shoulder[0],
      y1: shoulder[1] - 12,
      x2: footFront[0],
      y2: footFront[1] - 12,
      stroke: colors.guide,
      "stroke-width": 1.5,
      "stroke-dasharray": "4 5",
    })
  );

  drawCorePulse(actor, lerpPt(shoulder, hip, 0.58), colors.accent, (t * 0.45) % 1, 22, 10, 15);

  // Back arm & back leg
  drawLimb(actor, [[shoulder[0] + 7, shoulder[1] + 2], handBack], 8.5, colors.back);
  drawLimb(actor, [[hip[0] + 4, hip[1] - 2], footBack], 9.5, colors.back);

  // Torso (chest facing up)
  drawLimb(actor, [shoulder, hip], 14, colors.torso);
  // Front leg & foot
  drawLimb(actor, [hip, footFront, [footFront[0] + 3, footFront[1] - 11]], 10, colors.front);
  // Front arm
  drawLimb(actor, [shoulder, handFront], 9, colors.front);
  drawHead(actor, head, 12.5, colors.head);

  // Upward lift cue under hips
  const liftY = 148 - Math.sin(t * 2.4) * 3;
  actor.appendChild(
    el("line", {
      x1: hip[0],
      y1: liftY + 8,
      x2: hip[0],
      y2: liftY - 6,
      stroke: colors.accent,
      "stroke-width": 2,
      "stroke-linecap": "round",
      opacity: 0.75,
    })
  );
  drawArrowHead(actor, [hip[0], liftY - 6], -Math.PI / 2, colors.accent, 5.5, 0.8);
}

// 2. HIP DIPS (Forearm plank with alternating side-to-side hip rotation & dip)
function renderHipDips(actor, t, colors) {
  const cycle = Math.sin(t * 2.5); // -1 (left dip) .. 0 (center) .. +1 (right dip)
  const dipMag = Math.abs(cycle);
  const dipY = easeInOut(dipMag) * 28;

  const elbowBack = [118, MAT_Y - 5];
  const handBack = [82, MAT_Y - 5];
  const elbowFront = [106, MAT_Y - 3];
  const handFront = [69, MAT_Y - 3];

  const shoulderBack = [122, 104];
  const shoulderFront = [110, 108];
  const shoulderMid = [116, 106];
  const head = [82, 96];

  const hipCenter = [202, 114 + dipY];
  // Visual pelvis tilt: shows one hip dipping toward mat and the other rotating up
  const twistOffset = cycle * 10;
  const hipNear = [hipCenter[0] - 3, hipCenter[1] + twistOffset];
  const hipFar = [hipCenter[0] + 4, hipCenter[1] - twistOffset];

  const footBack = [292, MAT_Y - 5];
  const footFront = [298, MAT_Y - 3];

  // Motion arc beneath hips
  actor.appendChild(
    el("path", {
      d: quadArc([182, 148], [202, 160], [222, 148]),
      fill: "none",
      stroke: colors.accent,
      "stroke-width": 2,
      "stroke-dasharray": "3 4",
      opacity: 0.65,
    })
  );
  drawArrowHead(actor, [182, 148], Math.PI * 1.15, colors.accent, 5, 0.75);
  drawArrowHead(actor, [222, 148], -Math.PI * 0.15, colors.accent, 5, 0.75);

  drawCorePulse(actor, hipCenter, colors.accent, (t * 0.8) % 1, 18, 12, 0);

  // Far arm & far leg
  drawLimb(actor, [shoulderBack, elbowBack, handBack], 8.5, colors.back);
  drawLimb(actor, [hipFar, footBack], 9.5, colors.back);

  // Torso curving smoothly into the hip dip
  actor.appendChild(
    el("path", {
      d: quadArc(shoulderMid, [162, 108 + dipY * 0.35], hipCenter),
      fill: "none",
      stroke: colors.torso,
      "stroke-width": 13.5,
      "stroke-linecap": "round",
    })
  );

  // Pelvis twist bar (subtle highlight so the rotation is immediately legible)
  drawLimb(actor, [hipFar, hipNear], 7, colors.accent, 0.65);

  // Near leg & near forearm
  drawLimb(actor, [hipNear, footFront], 10, colors.front);
  drawLimb(actor, [shoulderFront, elbowFront, handFront], 9, colors.front);
  drawHead(actor, head, 12, colors.head);
}

// 3. SHOULDER TAPS (High plank, alternating hand lifting to tap opposite shoulder)
function renderShoulderTaps(actor, t, colors) {
  // 4-second full cycle: 0..2s near hand taps far shoulder; 2..4s far hand taps near shoulder
  const cyc = (t * 0.55) % 2;
  const isNearTurn = cyc < 1;
  const local = isNearTurn ? cyc : cyc - 1;

  // Bell curve with brief hold at shoulder tap
  let lift = 0;
  if (local < 0.35) {
    lift = easeInOut(local / 0.35);
  } else if (local < 0.52) {
    lift = 1;
  } else if (local < 0.88) {
    lift = 1 - easeInOut((local - 0.52) / 0.36);
  }

  const shoulderFar = [132, 84];
  const shoulderNear = [108, 92];
  const shoulderMid = [120, 88];
  const head = [86, 76];
  const hip = [206, 112];
  const footFar = [292, MAT_Y - 6];
  const footNear = [302, MAT_Y - 3];

  const handFarRest = [138, MAT_Y - 6];
  const handNearRest = [112, MAT_Y - 3];

  // Moving hand targets opposite shoulder
  const nearHand = isNearTurn
    ? [
        lerp(handNearRest[0], shoulderFar[0] - 4, lift),
        lerp(handNearRest[1], shoulderFar[1] + 2, lift) - Math.sin(lift * Math.PI) * 14,
      ]
    : handNearRest;

  const farHand = !isNearTurn
    ? [
        lerp(handFarRest[0], shoulderNear[0] + 4, lift),
        lerp(handFarRest[1], shoulderNear[1] + 2, lift) - Math.sin(lift * Math.PI) * 14,
      ]
    : handFarRest;

  const nearElbow = isNearTurn
    ? solveIK(shoulderNear, nearHand, 36, 36, -1)
    : lerpPt(shoulderNear, handNearRest, 0.5);
  const farElbow = !isNearTurn
    ? solveIK(shoulderFar, farHand, 36, 36, -1)
    : lerpPt(shoulderFar, handFarRest, 0.5);

  drawCorePulse(actor, lerpPt(shoulderMid, hip, 0.55), colors.accent, (t * 0.55) % 1, 20, 9, 15);

  // Far leg & far arm
  drawLimb(actor, [[hip[0] + 6, hip[1] - 4], footFar], 9.5, colors.back);
  drawLimb(actor, [shoulderFar, farElbow, farHand], 8.5, !isNearTurn && lift > 0.15 ? colors.accent : colors.back);

  // Torso & near leg
  drawLimb(actor, [shoulderMid, hip], 14, colors.torso);
  drawLimb(actor, [hip, footNear], 10, colors.front);

  // Near arm
  drawLimb(actor, [shoulderNear, nearElbow, nearHand], 9, isNearTurn && lift > 0.15 ? colors.accent : colors.front);
  drawHead(actor, head, 12, colors.head);

  // Crisp tap ring at peak of tap
  if (lift > 0.88) {
    const tapPt = isNearTurn ? shoulderFar : shoulderNear;
    const ringProgress = clamp01((local - 0.32) / 0.22);
    actor.appendChild(
      el("circle", {
        cx: tapPt[0],
        cy: tapPt[1],
        r: (7 + ringProgress * 12).toFixed(1),
        fill: "none",
        stroke: colors.accent,
        "stroke-width": 2,
        opacity: (0.9 * (1 - ringProgress * 0.7)).toFixed(2),
      })
    );
  }
}

// 4. PLANK PUSH UPS (Forearm plank -> high plank -> forearm plank)
function renderPlankPushUps(actor, t, colors) {
  // Smooth cycle: 0..0.15 hold low, 0.15..0.48 push up, 0.48..0.65 hold high, 0.65..0.98 lower
  const cyc = (t * 0.42) % 1;
  let u = 0;
  if (cyc < 0.15) u = 0;
  else if (cyc < 0.48) u = easeInOut((cyc - 0.15) / 0.33);
  else if (cyc < 0.65) u = 1;
  else if (cyc < 0.98) u = 1 - easeInOut((cyc - 0.65) / 0.33);
  else u = 0;

  // Stagger the two arms slightly so it reads as real commando/plank push-ups
  const uLead = clamp01(u * 1.18);
  const uTrail = clamp01((u - 0.15) / 0.85);

  const footBack = [292, MAT_Y - 5];
  const footFront = [298, MAT_Y - 3];

  const shoulderY = lerp(116, 80, u);
  const shoulderX = lerp(112, 118, u);
  const shoulder = [shoulderX, shoulderY];
  const shoulderBack = [shoulderX + 10, shoulderY - 3];
  const head = [shoulderX - 30, shoulderY - 12];
  const hip = [lerp(200, 204, u), lerp(126, 108, u)];

  // Front arm interpolates between planted forearm and straight planted hand
  const handFront = [lerp(74, 118, uLead), MAT_Y - 3];
  const elbowFrontLow = [110, MAT_Y - 4];
  const elbowFrontHigh = [118, lerp(shoulderY, MAT_Y - 3, 0.5)];
  const elbowFront = lerpPt(elbowFrontLow, elbowFrontHigh, uLead);

  // Back arm trails slightly
  const handBack = [lerp(84, 130, uTrail), MAT_Y - 5];
  const elbowBackLow = [120, MAT_Y - 6];
  const elbowBackHigh = [129, lerp(shoulderY - 3, MAT_Y - 5, 0.5)];
  const elbowBack = lerpPt(elbowBackLow, elbowBackHigh, uTrail);

  // Vertical motion indicator beside head/shoulder
  const arrowX = 52;
  actor.appendChild(
    el("line", {
      x1: arrowX,
      y1: 84,
      x2: arrowX,
      y2: 122,
      stroke: colors.accent,
      "stroke-width": 1.8,
      "stroke-dasharray": "3 4",
      opacity: 0.6,
    })
  );
  drawArrowHead(actor, [arrowX, 82], -Math.PI / 2, colors.accent, 5, 0.75);
  drawArrowHead(actor, [arrowX, 124], Math.PI / 2, colors.accent, 5, 0.75);

  drawCorePulse(actor, lerpPt(shoulder, hip, 0.55), colors.accent, (t * 0.42) % 1, 20, 9, 12);

  // Back arm & back leg
  drawLimb(actor, [shoulderBack, elbowBack, handBack], 8.5, colors.back);
  drawLimb(actor, [[hip[0] + 4, hip[1] - 3], footBack], 9.5, colors.back);

  // Torso & front leg
  drawLimb(actor, [shoulder, hip], 14, colors.torso);
  drawLimb(actor, [hip, footFront], 10, colors.front);

  // Front arm
  drawLimb(actor, [shoulder, elbowFront, handFront], 9, colors.front);
  drawHead(actor, head, 12, colors.head);
}

// 5. PLANK (Classic forearm plank hold)
function renderPlank(actor, t, colors) {
  const breath = Math.sin(t * 2.2) * 1.8;

  const elbowBack = [118, MAT_Y - 5];
  const handBack = [82, MAT_Y - 5];
  const elbowFront = [108, MAT_Y - 3];
  const handFront = [70, MAT_Y - 3];

  const shoulder = [112, 108 + breath * 0.4];
  const shoulderBack = [120, 105 + breath * 0.4];
  const head = [82, 98 + breath * 0.3];
  const hip = [200, 114 + breath * 0.7];
  const footBack = [292, MAT_Y - 5];
  const footFront = [298, MAT_Y - 3];

  // Alignment guide line
  actor.appendChild(
    el("line", {
      x1: shoulder[0] - 8,
      y1: shoulder[1] - 13,
      x2: footFront[0],
      y2: footFront[1] - 16,
      stroke: colors.guide,
      "stroke-width": 1.5,
      "stroke-dasharray": "4 5",
    })
  );

  drawCorePulse(actor, lerpPt(shoulder, hip, 0.56), colors.accent, (t * 0.45) % 1, 24, 10, 6);

  drawLimb(actor, [shoulderBack, elbowBack, handBack], 8.5, colors.back);
  drawLimb(actor, [[hip[0] + 4, hip[1] - 2], footBack], 9.5, colors.back);

  drawLimb(actor, [shoulder, hip], 14, colors.torso);
  drawLimb(actor, [hip, footFront], 10, colors.front);
  drawLimb(actor, [shoulder, elbowFront, handFront], 9, colors.front);
  drawHead(actor, head, 12.5, colors.head);
}

// Shared helper to mirror actor horizontally when side === 'right'
function applySideTransform(actor, side) {
  if (side === "right") {
    actor.setAttribute("transform", "translate(360, 0) scale(-1, 1)");
  } else {
    actor.removeAttribute("transform");
  }
}

// 6. SIDE PLANK (Left / Right)
function renderSidePlank(actor, t, colors, side) {
  applySideTransform(actor, side);
  const breath = Math.sin(t * 2.2) * 1.8;

  // Bottom supporting forearm on left side of mat, feet stacked on right
  const elbow = [116, MAT_Y - 3];
  const hand = [80, MAT_Y - 3];
  const shoulder = [116, 108 + breath * 0.4];
  const head = [88, 94 + breath * 0.3];
  const hip = [194, 126 + breath * 0.6];
  const footBottom = [288, MAT_Y - 3];
  const footTop = [285, MAT_Y - 12];

  // Top arm reaching straight up toward ceiling
  const topShoulder = [122, 102 + breath * 0.4];
  const topHand = [124, 34 + breath * 0.5];

  // Straight alignment guide
  actor.appendChild(
    el("line", {
      x1: shoulder[0],
      y1: shoulder[1] - 12,
      x2: footTop[0],
      y2: footTop[1] - 12,
      stroke: colors.guide,
      "stroke-width": 1.5,
      "stroke-dasharray": "4 5",
    })
  );

  // Core / oblique pulse underneath waist
  drawCorePulse(actor, [158, 124], colors.accent, (t * 0.45) % 1, 22, 9, 13);

  // Bottom leg slightly darker for stacked depth
  drawLimb(actor, [hip, footBottom], 9.5, colors.back);
  // Supporting bottom arm
  drawLimb(actor, [shoulder, elbow, hand], 9, colors.front);
  // Torso
  drawLimb(actor, [shoulder, hip], 14, colors.torso);
  // Top stacked leg
  drawLimb(actor, [[hip[0], hip[1] - 4], footTop], 10, colors.front);
  // Top arm skyward
  drawLimb(actor, [topShoulder, topHand], 8.5, colors.accent);
  drawHead(actor, head, 12.5, colors.head);
}

// 7. SIDE HIP DIPS (Left / Right)
function renderSideHipDips(actor, t, colors, side) {
  applySideTransform(actor, side);

  // Smooth up-and-down dip cycle
  const wave = 0.5 - 0.5 * Math.cos(t * 2.8); // 0 (high) -> 1 (low dip) -> 0 (high)
  const dip = easeInOut(wave);

  const elbow = [116, MAT_Y - 3];
  const hand = [80, MAT_Y - 3];
  const shoulder = [116, lerp(105, 114, dip)];
  const head = [88, lerp(90, 102, dip)];
  const hip = [194, lerp(112, 152, dip)];
  const footBottom = [288, MAT_Y - 3];
  const footTop = [285, MAT_Y - 12];

  // Top hand resting on top hip
  const topShoulder = [shoulder[0] + 4, shoulder[1] - 5];
  const topHand = [hip[0] - 2, hip[1] - 8];
  const topElbow = solveIK(topShoulder, topHand, 42, 40, 1);

  // Vertical hip motion cue
  const cueX = 194;
  actor.appendChild(
    el("line", {
      x1: cueX,
      y1: 118,
      x2: cueX,
      y2: 158,
      stroke: colors.accent,
      "stroke-width": 1.8,
      "stroke-dasharray": "3 4",
      opacity: 0.65,
    })
  );
  drawArrowHead(actor, [cueX, 116], -Math.PI / 2, colors.accent, 5, 0.8);
  drawArrowHead(actor, [cueX, 160], Math.PI / 2, colors.accent, 5, 0.8);

  drawCorePulse(actor, [162, lerp(116, 146, dip)], colors.accent, (t * 0.45) % 1, 20, 9, 15);

  // Bottom leg
  drawLimb(actor, [hip, footBottom], 9.5, colors.back);
  // Supporting forearm
  drawLimb(actor, [shoulder, elbow, hand], 9, colors.front);
  // Torso hinging smoothly
  drawLimb(actor, [shoulder, hip], 14, colors.torso);
  // Top leg
  drawLimb(actor, [[hip[0], hip[1] - 4], footTop], 10, colors.front);
  // Top arm bent on hip
  drawLimb(actor, [topShoulder, topElbow, topHand], 8.5, colors.accent);
  drawHead(actor, head, 12.5, colors.head);
}

// 8. REACH THROUGHS (Left / Right)
function renderReachThroughs(actor, t, colors, side) {
  applySideTransform(actor, side);

  // Smooth cycle: reach high -> curl & thread underneath torso -> open back up
  const cyc = (t * 0.42) % 1;
  let reach = 0;
  if (cyc < 0.14) reach = 0;
  else if (cyc < 0.5) reach = easeInOut((cyc - 0.14) / 0.36);
  else if (cyc < 0.64) reach = 1;
  else reach = 1 - easeInOut((cyc - 0.64) / 0.36);

  const elbow = [116, MAT_Y - 3];
  const hand = [80, MAT_Y - 3];
  const shoulder = [116, 104];
  const head = [lerp(88, 94, reach), lerp(90, 96, reach)];
  const hip = [196, 122];
  const footBottom = [288, MAT_Y - 3];
  const footTop = [285, MAT_Y - 12];

  // Top shoulder rolls slightly forward as arm threads under
  const topShoulder = [lerp(122, 130, reach), lerp(98, 110, reach)];

  // Sweeping arc from ceiling (124, 34) forward & down under waist (178, 154)
  const highPt = [124, 34];
  const midPt = [184, 96];
  const underPt = [166, 152];

  // Quadratic bezier point along reach arc
  const inv = 1 - reach;
  const topHand = [
    inv * inv * highPt[0] + 2 * inv * reach * midPt[0] + reach * reach * underPt[0],
    inv * inv * highPt[1] + 2 * inv * reach * midPt[1] + reach * reach * underPt[1],
  ];
  const topElbow = solveIK(topShoulder, topHand, 38, 38, -1);

  // Dotted motion arc showing the reach-through trajectory
  actor.appendChild(
    el("path", {
      d: quadArc(highPt, midPt, underPt),
      fill: "none",
      stroke: colors.accent,
      "stroke-width": 1.8,
      "stroke-dasharray": "4 5",
      opacity: 0.45,
    })
  );
  drawArrowHead(actor, underPt, Math.PI * 0.78, colors.accent, 5, 0.65);

  drawCorePulse(actor, [158, 118], colors.accent, (t * 0.42) % 1, 20, 9, 12);

  // When threading underneath (reach > 0.65), draw moving arm BEHIND torso for true under-body depth!
  const drawUnder = reach > 0.62;

  if (drawUnder) {
    drawLimb(actor, [topShoulder, topElbow, topHand], 8.5, colors.accent, 0.72);
  }

  drawLimb(actor, [hip, footBottom], 9.5, colors.back);
  drawLimb(actor, [shoulder, elbow, hand], 9, colors.front);
  drawLimb(actor, [shoulder, hip], 14, colors.torso);
  drawLimb(actor, [[hip[0], hip[1] - 4], footTop], 10, colors.front);

  if (!drawUnder) {
    drawLimb(actor, [topShoulder, topElbow, topHand], 8.5, colors.accent, 0.96);
  }

  drawHead(actor, head, 12.5, colors.head);
}

const RENDERERS = {
  "reverse-plank": renderReversePlank,
  "hip-dips": renderHipDips,
  "shoulder-taps": renderShoulderTaps,
  "plank-push-ups": renderPlankPushUps,
  plank: renderPlank,
  "side-plank": renderSidePlank,
  "side-hip-dips": renderSideHipDips,
  "reach-throughs": renderReachThroughs,
};

export function createDemoRenderer(svg) {
  let actor = buildScene(svg);
  let currentType = "reverse-plank";
  let currentSide = null;
  let currentAccent = "#52c48a";
  let rafId = null;
  const startTime = performance.now();

  function frame(now) {
    const t = (now - startTime) / 1000;
    actor.innerHTML = "";
    actor.removeAttribute("transform");
    const render = RENDERERS[currentType] || renderPlank;
    render(actor, t, palette(currentAccent), currentSide);
    rafId = requestAnimationFrame(frame);
  }

  function start() {
    if (rafId == null) {
      rafId = requestAnimationFrame(frame);
    }
  }

  function setExercise(type, side = null) {
    currentType = type;
    currentSide = side;
  }

  function setAccent(accentHex) {
    currentAccent = accentHex;
  }

  function stop() {
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  start();
  return { setExercise, setAccent, stop };
}
