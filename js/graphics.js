/* Canvas renderer: sprites, backgrounds, bitmap fonts, tinting. */
(function (GM) {
  'use strict';

  const G = {
    canvas: null, ctx: null, atlas: null,
    data: null,
    color: 0xFFFFFF, font: 1, alpha: 1,
    tintCache: new Map(), fontTintCache: new Map(),
    spriteFonts: [],   // fonts made via font_add_sprite

    css(c) {
      return 'rgb(' + (c & 255) + ',' + ((c >> 8) & 255) + ',' + ((c >> 16) & 255) + ')';
    },

    init(canvas, data, atlasImg) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.data = data;
      this.atlas = atlasImg;
      this.ctx.imageSmoothingEnabled = false;
    },

    resize(w, h) {
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w; this.canvas.height = h;
        this.ctx.imageSmoothingEnabled = false;
      }
    },

    /** Returns an image source (atlas or tinted canvas) and source rect for a TPAG region. */
    _region(tpIdx, color) {
      const tp = this.data.tpag[tpIdx];
      if (color === 0xFFFFFF || color === undefined) return { img: this.atlas, sx: tp.sx, sy: tp.sy, tp };
      const key = tpIdx + '_' + color;
      let c = this.tintCache.get(key);
      if (!c) {
        c = document.createElement('canvas'); c.width = tp.sw; c.height = tp.sh;
        const g = c.getContext('2d');
        g.drawImage(this.atlas, tp.sx, tp.sy, tp.sw, tp.sh, 0, 0, tp.sw, tp.sh);
        g.globalCompositeOperation = 'multiply';
        g.fillStyle = this.css(color); g.fillRect(0, 0, tp.sw, tp.sh);
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(this.atlas, tp.sx, tp.sy, tp.sw, tp.sh, 0, 0, tp.sw, tp.sh);
        this.tintCache.set(key, c);
      }
      return { img: c, sx: 0, sy: 0, tp };
    },

    /** draw_sprite_ext equivalent. */
    drawSprite(spr, sub, x, y, xs, ys, rot, color, alpha) {
      const s = this.data.sprites[spr];
      if (!s) return;
      const n = s.frames.length;
      if (!n) return;
      sub = Math.floor(sub) % n; if (sub < 0) sub += n;
      const r = this._region(s.frames[sub], color);
      const tp = r.tp;
      const ctx = this.ctx;
      ctx.globalAlpha = alpha < 0 ? 0 : (alpha > 1 ? 1 : alpha);
      if (xs === 1 && ys === 1 && !rot) {
        ctx.drawImage(r.img, r.sx, r.sy, tp.sw, tp.sh, Math.round(x) - s.ox + tp.tx, Math.round(y) - s.oy + tp.ty, tp.tw, tp.th);
      } else {
        ctx.save();
        ctx.translate(Math.round(x), Math.round(y));
        if (rot) ctx.rotate(-rot * Math.PI / 180);
        ctx.scale(xs, ys);
        ctx.drawImage(r.img, r.sx, r.sy, tp.sw, tp.sh, -s.ox + tp.tx, -s.oy + tp.ty, tp.tw, tp.th);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    },

    /** Tile a background image across the visible view area. */
    drawBackground(bgIdx, x, y, tileX, tileY, vx, vy, vw, vh, roomW, roomH) {
      const bg = this.data.bgs[bgIdx];
      if (!bg) return;
      const tp = this.data.tpag[bg.tpag];
      const w = tp.bw, h = tp.bh;
      const ctx = this.ctx;
      let x0 = x, y0 = y;
      if (tileX) { x0 = ((x - vx) % w + w) % w + vx - w; }
      if (tileY) { y0 = ((y - vy) % h + h) % h + vy - h; }
      const xEnd = tileX ? vx + vw : x0 + 1;
      const yEnd = tileY ? vy + vh : y0 + 1;
      for (let yy = y0; yy < yEnd; yy += h) {
        for (let xx = x0; xx < xEnd; xx += w) {
          ctx.drawImage(this.atlas, tp.sx, tp.sy, tp.sw, tp.sh, Math.round(xx) + tp.tx, Math.round(yy) + tp.ty, tp.tw, tp.th);
          if (!tileX) break;
        }
        if (!tileY) break;
      }
    },

    // ------------------------------------------------------------ fonts
    _fontTint(fontIdx, color) {
      const f = this.data.fonts[fontIdx];
      const tp = this.data.tpag[f.tpag];
      if (color === 0xFFFFFF) return { img: this.atlas, ox: tp.sx, oy: tp.sy };
      const key = fontIdx + '_' + color;
      let c = this.fontTintCache.get(key);
      if (!c) {
        c = document.createElement('canvas'); c.width = tp.sw; c.height = tp.sh;
        const g = c.getContext('2d');
        g.drawImage(this.atlas, tp.sx, tp.sy, tp.sw, tp.sh, 0, 0, tp.sw, tp.sh);
        g.globalCompositeOperation = 'source-in';
        g.fillStyle = this.css(color); g.fillRect(0, 0, tp.sw, tp.sh);
        this.fontTintCache.set(key, c);
      }
      return { img: c, ox: 0, oy: 0 };
    },

    _glyphIndex(f) {
      if (!f._map) { f._map = new Map(); for (const g of f.glyphs) f._map.set(g[0], g); }
      return f._map;
    },

    fontLineHeight(fontIdx) {
      const f = this.data.fonts[fontIdx];
      if (f) {
        if (f._lh === undefined) { let m = 0; for (const g of f.glyphs) if (g[4] > m) m = g[4]; f._lh = m; }
        return f._lh;
      }
      const sf = this.spriteFonts[fontIdx - this.data.fonts.length];
      return sf ? this.data.sprites[sf.sprite].h : 12;
    },

    addSpriteFont(sprite, first, prop, sep) {
      this.spriteFonts.push({ sprite, first, prop, sep });
      return this.data.fonts.length + this.spriteFonts.length - 1;
    },

    drawText(x, y, str) {
      str = String(str);
      const fontIdx = this.font;
      const ctx = this.ctx;
      ctx.globalAlpha = this.alpha;
      const lh = this.fontLineHeight(fontIdx);
      let px = x, py = y;
      const f = this.data.fonts[fontIdx];
      let t = null, map = null, sf = null;
      if (f) { t = this._fontTint(fontIdx, this.color); map = this._glyphIndex(f); }
      else sf = this.spriteFonts[fontIdx - this.data.fonts.length];
      for (let i = 0; i < str.length; i++) {
        let ch = str.charCodeAt(i);
        if (ch === 10 || (ch === 35 /* # */ && !(i > 0 && str[i - 1] === '\\'))) { px = x; py += lh; continue; }
        if (ch === 13) continue;
        if (f) {
          const g = map.get(ch) || map.get(63);
          if (!g) continue;
          const [, gx, gy, gw, gh, shift, off] = g;
          if (gw > 0 && gh > 0) {
            ctx.drawImage(t.img, t.ox + gx, t.oy + gy, gw, gh, Math.round(px + off), Math.round(py), gw, gh);
          }
          px += shift;
        } else if (sf) {
          const sp = this.data.sprites[sf.sprite];
          const idx = ch - sf.first;
          if (idx < 0 || idx >= sp.frames.length) { px += sp.w; continue; }
          const adv = (sf.prop ? (sp.r - sp.l + 1) : sp.w) + sf.sep;
          this.drawSprite(sf.sprite, idx, px + sp.ox - (sf.prop ? sp.l : 0), py + sp.oy, 1, 1, 0, this.color, this.alpha);
          px += adv;
        }
      }
      ctx.globalAlpha = 1;
    },
  };

  GM.Graphics = G;
})(window.GM = window.GM || {});
