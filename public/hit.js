/**
 * Geometria do acerto: dado o corpo encontrado na imagem, onde a mira caiu?
 * Script clássico: roda no worker (importScripts) e nos testes.
 * Tudo em pixels do recorte quadrado; a mira é sempre o centro dele.
 */
(() => {
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function toSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }
  /** Distância ao polígono; 0 dentro dele. */
  function toPoly(p, pts) {
    let inside = false, d = Infinity;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
      d = Math.min(d, toSegment(p, a, b));
    }
    return inside ? 0 : d;
  }
  const LIMBS = [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];

  /**
   * Pelos 33 pontos da pose. `box` é a caixa da pessoa, `assist` a folga em
   * fração da altura dela. Devolve "head" | "body" | "limb" | null.
   */
  function zoneFromPose(lm, aim, box, assist) {
    const H = Math.max(box.h, 1);
    const pad = assist * H;
    const ls = lm[11], rs = lm[12], lh = lm[23], rh = lm[24];
    const mid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
    const hip = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
    const torso = dist(mid, hip);
    const head = { x: (lm[0].x + lm[7].x + lm[8].x) / 3, y: (lm[0].y + lm[7].y + lm[8].y) / 3 - H * 0.02 };
    const headR = Math.max(dist(lm[7], lm[8]) * 0.85, dist(ls, rs) * 0.33, torso * 0.24, H * 0.06);
    const candidates = [
      ["head", dist(aim, head) - headR],
      ["body", toPoly(aim, [ls, rs, rh, lh]) - torso * 0.13],
      ["limb", Math.min(...LIMBS.map(([a, b]) => toSegment(aim, lm[a], lm[b]))) - H * 0.035],
    ];
    // Dentro de alguma parte: vale a mais valiosa. Só na folga: a mais próxima.
    for (const [z, d] of candidates) if (d <= 0) return z;
    candidates.sort((a, b) => a[1] - b[1]);
    const [z, d] = candidates[0];
    if (d > pad) return null;
    return z === "head" ? "body" : z; // cabeça só com mira de verdade
  }

  /** Sem pose (perto demais, borrado): decide pela caixa. */
  function zoneFromBox(box, aim, assist, trim = 0.12) {
    const pad = assist * box.h * 0.6;
    const in_ = box.w * trim;
    if (aim.x < box.x + in_ - pad || aim.x > box.x + box.w - in_ + pad) return null;
    if (aim.y < box.y - pad || aim.y > box.y + box.h + pad) return null;
    const fy = (aim.y - box.y) / box.h, fx = Math.abs((aim.x - box.x) / box.w - 0.5);
    const tall = box.h > box.w * 1.5;
    if (tall && fy >= 0 && fy < 0.13 && fx < 0.18) return "head";
    if (tall && fy > 0.58) return "limb";
    return "body";
  }

  /** Quão longe a mira está da caixa (0 dentro), para escolher o alvo. */
  function toBox(box, p) {
    const dx = Math.max(box.x - p.x, 0, p.x - box.x - box.w);
    const dy = Math.max(box.y - p.y, 0, p.y - box.y - box.h);
    return Math.hypot(dx, dy);
  }
  /**
   * Distância aproximada em metros, pelo tamanho do corpo na imagem: 1,70 m em
   * pé, 50 cm de ombro a quadril. Vale a medida que der mais perto, porque quem
   * está agachado ou cortado pela borda parece menor, nunca maior.
   * `n` é a altura da imagem; 0,63 vem da abertura comum da câmera deitada.
   */
  function metres(box, lm, n, zoom = 1) {
    let k = box.h / n / 1.7;
    if (lm) {
      const mid = (a, b) => ({ x: (lm[a].x + lm[b].x) / 2, y: (lm[a].y + lm[b].y) / 2 });
      k = Math.max(k, dist(mid(11, 12), mid(23, 24)) / n / 0.5);
    }
    return zoom / (0.63 * Math.max(k, 1e-3));
  }
  self.Hit = { metres, zoneFromPose, zoneFromBox, toBox };
})();
