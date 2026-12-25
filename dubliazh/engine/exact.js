/* ZONOS3-Mini, reference encoder in parts. Built from https://github.com/Zyphra/zonos3-mini (servers/web/src) with changes, MIT License, Copyright (c) 2026 Zyphra, Inc. */
var xt=new Float32Array(1),Nt=new Uint32Array(xt.buffer);function kt(i){return(i&2147483647)>2139095040?i:(i+32767+(i>>>16&1)&4294901760)>>>0}function Ue(i){let t=new Uint32Array(i.buffer,i.byteOffset,i.length);for(let n=0;n<t.length;n++)t[n]=kt(t[n])}var $e=`struct P {
  T: u32, O: u32, IC: u32, K: u32, d: u32,
  x_stride: u32, x_off: u32, y_stride: u32, y_off: u32, r_stride: u32, r_off: u32,
  nb_bias: u32, flags: u32, act: u32, alpha: f32, cap: f32, rows_dyn: u32, rnd: u32,
}
@group(0) @binding(0) var<storage, read> X: array<f32>;
@group(0) @binding(1) var<storage, read> Wt: array<u32>;
@group(0) @binding(2) var<storage, read> bias: array<f32>;
@group(0) @binding(3) var<storage, read> scl: array<f32>;
@group(0) @binding(4) var<storage, read> shf: array<f32>;
@group(0) @binding(5) var<storage, read> res: array<f32>;
@group(0) @binding(6) var<storage, read_write> Y: array<f32>;
@group(0) @binding(14) var<uniform> dyn: Dyn;
@group(0) @binding(15) var<uniform> p: P;

var<workgroup> Xs: array<array<f32, 64>, 16>;
var<workgroup> Ws: array<array<f32, 64>, 16>;

@compute @workgroup_size(16, 16)
fn main(@builtin(workgroup_id) wid: vec3u, @builtin(local_invocation_id) l3: vec3u,
        @builtin(local_invocation_index) lid: u32) {
  let o0 = wid.x * 64u;
  let t0 = wid.y * 64u;
  let nv = select(p.T, min(p.T, dyn.b * p.rows_dyn), p.rows_dyn != 0u);
  if (t0 >= nv) { return; }
  let tx = l3.x;
  let ty = l3.y;
  var acc: array<array<f32, 4>, 4>;
  for (var a = 0u; a < 4u; a++) { for (var b = 0u; b < 4u; b++) { acc[a][b] = 0.0; } }
  let RR = p.K * p.IC;
  let xt = lid >> 2u;
  let xr = (lid & 3u) * 4u;
  let wo = lid >> 3u;
  let wr = (lid & 7u) * 2u;
  for (var r0 = 0u; r0 < RR; r0 += 16u) {
    let k = r0 / p.IC;
    let i0 = r0 - k * p.IC;
    let t = t0 + xt;
    if (t < p.T) {
      let base = p.x_off + (t + k * p.d) * p.x_stride + i0 + xr;
      Xs[xr][xt] = bf16r(X[base]);
      Xs[xr + 1u][xt] = bf16r(X[base + 1u]);
      Xs[xr + 2u][xt] = bf16r(X[base + 2u]);
      Xs[xr + 3u][xt] = bf16r(X[base + 3u]);
    } else {
      Xs[xr][xt] = 0.0; Xs[xr + 1u][xt] = 0.0; Xs[xr + 2u][xt] = 0.0; Xs[xr + 3u][xt] = 0.0;
    }
    for (var h = 0u; h < 2u; h++) {
      let oo = wo + h * 32u;
      let o = o0 + oo;
      var v = vec2f(0.0);
      if (o < p.O) {
        let w = Wt[((k * p.O + o) * p.IC + i0 + wr) >> 1u];
        v = vec2f(bitcast<f32>(w << 16u), bitcast<f32>(w & 0xffff0000u));
      }
      Ws[wr][oo] = v.x;
      Ws[wr + 1u][oo] = v.y;
    }
    workgroupBarrier();
    for (var r = 0u; r < 16u; r++) {
      let x0 = Xs[r][ty]; let x1 = Xs[r][ty + 16u]; let x2 = Xs[r][ty + 32u]; let x3 = Xs[r][ty + 48u];
      let w0 = Ws[r][tx]; let w1 = Ws[r][tx + 16u]; let w2 = Ws[r][tx + 32u]; let w3 = Ws[r][tx + 48u];
      acc[0][0] += x0 * w0; acc[0][1] += x0 * w1; acc[0][2] += x0 * w2; acc[0][3] += x0 * w3;
      acc[1][0] += x1 * w0; acc[1][1] += x1 * w1; acc[1][2] += x1 * w2; acc[1][3] += x1 * w3;
      acc[2][0] += x2 * w0; acc[2][1] += x2 * w1; acc[2][2] += x2 * w2; acc[2][3] += x2 * w3;
      acc[3][0] += x3 * w0; acc[3][1] += x3 * w1; acc[3][2] += x3 * w2; acc[3][3] += x3 * w3;
    }
    workgroupBarrier();
  }
  for (var a = 0u; a < 4u; a++) {
    let t = t0 + ty + 16u * a;
    if (t >= p.T) { continue; }
    for (var b = 0u; b < 4u; b++) {
      let o = o0 + tx + 16u * b;
      if (o >= p.O) { continue; }
      var y = acc[a][b];
      if ((p.rnd & 1u) != 0u) { y = bf16r(y); }
      if ((p.flags & 1u) != 0u) { y += bias[o % p.nb_bias]; }
      if ((p.rnd & 2u) != 0u) { y = bf16r(y); }
      y = act(y, p.act, p.cap);
      if ((p.rnd & 4u) != 0u) { y = bf16r(y); }
      if ((p.flags & 2u) != 0u) { y *= scl[o]; }
      if ((p.flags & 4u) != 0u) { y += shf[o]; }
      y *= p.alpha;
      if ((p.rnd & 8u) != 0u) { y = bf16r(y); }
      if ((p.flags & 8u) != 0u) { y += res[p.r_off + t * p.r_stride + o]; }
      if ((p.rnd & 16u) != 0u) { y = bf16r(y); }
      Y[p.y_off + t * p.y_stride + o] = y;
    }
  }
}
`;var Re=`struct P { op: u32, n: u32, C: u32, a_off: u32, y_off: u32 }
@group(0) @binding(0) var<storage, read> a: array<f32>;
@group(0) @binding(1) var<storage, read> b: array<f32>;
@group(0) @binding(2) var<storage, read> c: array<f32>;
@group(0) @binding(3) var<storage, read_write> y: array<f32>;
@group(0) @binding(15) var<uniform> p: P;
fn sin2(v: f32) -> f32 {
  let q = round(v * 0.63661977236758134);
  var r = v - q * 1.5703125;
  r -= q * 4.837512969970703125e-4;
  r -= q * 7.54978995489188216e-8;
  let r2 = r * r;
  let s = r + r * r2 * ((-1.9515295891e-4 * r2 + 8.3321608736e-3) * r2 - 1.6666654611e-1);
  let cc = 1.0 - 0.5 * r2 + r2 * r2 * ((2.443315711809948e-5 * r2 - 1.388731625493765e-3) * r2 + 4.166664568298827e-2);
  let t = select(s, cc, (i32(q) & 1) != 0);
  return t * t;
}

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3u, @builtin(num_workgroups) nwg: vec3u,
        @builtin(local_invocation_index) lid: u32) {
  let i = (wid.x + wid.y * nwg.x) * 256u + lid;
  if (i >= p.n) { return; }
  var v = 0.0;
  switch p.op {
    case 0u: { v = a[p.a_off + i] * silu(b[i]); }
    case 1u, 4u: {
      let r = i / p.C; let ch = i - r * p.C;
      let base = p.a_off + r * 2u * p.C;
      v = a[base + ch] * sigmoid(a[base + p.C + ch]);
      if (p.op == 4u) { v = bf16r(v); }
    }
    case 2u: { v = a[p.a_off + i] + b[i]; }
    default: {
      let ch = i % p.C;
      let xv = a[p.a_off + i];
      v = xv + sin2(b[ch] * xv) * c[ch];
    }
  }
  y[p.y_off + i] = v;
}
`;var je=`struct P { T: u32, C: u32, K: u32, has_bias: u32, act: u32, rnd: u32, rows_dyn: u32 }
@group(0) @binding(0) var<storage, read> Xf: array<f32>;
@group(0) @binding(1) var<storage, read> w: array<f32>;
@group(0) @binding(2) var<storage, read> b: array<f32>;
@group(0) @binding(3) var<storage, read_write> y: array<f32>;
@group(0) @binding(14) var<uniform> dyn: Dyn;
@group(0) @binding(15) var<uniform> p: P;

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3u, @builtin(num_workgroups) nwg: vec3u,
        @builtin(local_invocation_index) lid: u32) {
  let i = (wid.x + wid.y * nwg.x) * 256u + lid;
  if (i >= p.T * p.C) { return; }
  let t = i / p.C;
  if (p.rows_dyn != 0u && t >= dyn.b * p.rows_dyn) { return; }
  let ch = i - t * p.C;
  var s = 0.0;
  let rin = (p.rnd & 1u) != 0u;
  for (var k = 0u; k < p.K; k++) {
    let xv = Xf[(t + k) * p.C + ch];
    s += w[k * p.C + ch] * select(xv, bf16r(xv), rin);
  }
  if ((p.rnd & 2u) != 0u) { s = bf16r(s); }
  if (p.has_bias != 0u) { s += b[ch]; }
  var o = act(s, p.act, 0.0);
  if ((p.rnd & 4u) != 0u) { o = bf16r(o); }
  y[i] = o;
}
`;var ze=`struct P { N: u32, eps: f32, act: u32, rows_dyn: u32 }
@group(0) @binding(0) var<storage, read> x: array<f32>;
@group(0) @binding(1) var<storage, read> w: array<f32>;
@group(0) @binding(2) var<storage, read> b: array<f32>;
@group(0) @binding(3) var<storage, read_write> y: array<f32>;
@group(0) @binding(14) var<uniform> dyn: Dyn;
@group(0) @binding(15) var<uniform> p: P;

var<workgroup> red: array<f32, 256>;

fn reduce(v: f32, lid: u32) -> f32 {
  red[lid] = v;
  workgroupBarrier();
  for (var st = 128u; st > 0u; st >>= 1u) {
    if (lid < st) { red[lid] += red[lid + st]; }
    workgroupBarrier();
  }
  let r = red[0];
  workgroupBarrier();
  return r;
}

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3u, @builtin(num_workgroups) nwg: vec3u,
        @builtin(local_invocation_index) lid: u32) {
  let row = wid.x + wid.y * nwg.x;
  if (p.rows_dyn != 0u && row >= dyn.b * p.rows_dyn) { return; }
  let rb = row * p.N;
  var s = 0.0;
  for (var c = lid; c < p.N; c += 256u) { s += x[rb + c]; }
  let mean = reduce(s, lid) / f32(p.N);
  var s2 = 0.0;
  for (var c = lid; c < p.N; c += 256u) { let d = x[rb + c] - mean; s2 += d * d; }
  let scale = inverseSqrt(reduce(s2, lid) / f32(p.N) + p.eps);
  for (var c = lid; c < p.N; c += 256u) {
    y[rb + c] = act((x[rb + c] - mean) * scale * w[c] + b[c], p.act, 0.0);
  }
}
`;var We=`struct P { n: u32, C: u32, h: u32 }
@group(0) @binding(0) var<storage, read> x: array<f32>;
@group(0) @binding(1) var<storage, read_write> y: array<f32>;
@group(0) @binding(15) var<uniform> p: P;

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3u, @builtin(num_workgroups) nwg: vec3u,
        @builtin(local_invocation_index) lid: u32) {
  let i = (wid.x + wid.y * nwg.x) * 256u + lid;
  if (i >= p.n) { return; }
  let row = p.C * p.h;
  let t = i / row;
  let k = i - t * row;
  let ch = k / p.h;
  let j = k - ch * p.h;
  y[i] = x[(t * p.h + j) * p.C + ch];
}
`;var Le=`struct P {
  n: u32, nh: u32, nkv: u32, in_stride: u32, qk_norm: u32, has_temp: u32, eps: f32, ring: u32,
  pos_dyn: u32, pos0: u32, n_dyn: u32, hd: u32, pos_mul: u32, rnd: u32,
}
@group(0) @binding(0) var<storage, read> qkv: array<f32>;
@group(0) @binding(1) var<storage, read> temp: array<f32>;
@group(0) @binding(2) var<storage, read> rope: array<f32>;
@group(0) @binding(3) var<storage, read_write> qo: array<f32>;
@group(0) @binding(4) var<storage, read_write> kc: array<f32>;
@group(0) @binding(5) var<storage, read_write> vc: array<f32>;
@group(0) @binding(14) var<uniform> dyn: Dyn;
@group(0) @binding(15) var<uniform> p: P;

var<workgroup> xs: array<f32, 64>;
var<workgroup> red: array<f32, 64>;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wid: vec3u, @builtin(num_workgroups) nwg: vec3u,
        @builtin(local_invocation_index) d: u32) {
  let slots = p.nh + 2u * p.nkv;
  let id = wid.x + wid.y * nwg.x;
  if (id >= p.n * slots) { return; }
  let i = id / slots;
  let sl = id - i * slots;
  let nvalid = select(p.n, dyn.b * p.pos_mul, p.n_dyn != 0u);
  if (i >= nvalid) { return; }
  let hd = p.hd;
  let live = d < hd;
  let pos = select(p.pos0, dyn.a * p.pos_mul, p.pos_dyn != 0u) + i;
  let row = pos % p.ring;
  let base = i * p.in_stride + sl * hd;
  var x = select(0.0, qkv[base + min(d, hd - 1u)], live);
  if (sl >= p.nh + p.nkv) {
    if (live) { vc[(row * p.nkv + (sl - p.nh - p.nkv)) * hd + d] = x; }
    return;
  }
  if (p.qk_norm != 0u) {
    red[d] = x * x;
    workgroupBarrier();
    for (var st = 32u; st > 0u; st >>= 1u) {
      if (d < st) { red[d] += red[d + st]; }
      workgroupBarrier();
    }
    x = x * inverseSqrt(red[0] / f32(hd) + p.eps);
  }
  if (sl < p.nh && p.has_temp != 0u) { x *= temp[sl]; }
  xs[d] = x;
  workgroupBarrier();
  if (!live) { return; }
  let pr = d >> 1u;
  let c = rope[pos * hd + 2u * pr];
  let sn = rope[pos * hd + 2u * pr + 1u];
  let x0 = xs[2u * pr];
  let x1 = xs[2u * pr + 1u];
  var o = select(x1 * c + x0 * sn, x0 * c - x1 * sn, (d & 1u) == 0u);
  if (p.rnd != 0u) { o = bf16r(o); }
  if (sl < p.nh) {
    qo[(i * p.nh + sl) * hd + d] = o;
  } else {
    kc[(row * p.nkv + (sl - p.nh)) * hd + d] = o;
  }
}
`;var Ne=`struct P { n: u32, nh: u32, window: u32, ring: u32, scale: f32, pos_mul: u32 }
@group(0) @binding(0) var<storage, read> q: array<f32>;
@group(0) @binding(1) var<storage, read> kc: array<f32>;
@group(0) @binding(2) var<storage, read> vc: array<f32>;
@group(0) @binding(3) var<storage, read_write> outp: array<f32>;
@group(0) @binding(14) var<uniform> dyn: Dyn;
@group(0) @binding(15) var<uniform> p: P;

const BQ = 16u;
const BK = 16u;
const HD = 64u;
var<workgroup> Qs: array<f32, 1024>;   // [BQ][HD]
var<workgroup> Ks: array<f32, 1040>;   // [BK][HD + 1], padded against bank conflicts
var<workgroup> Vs: array<f32, 1024>;   // [BK][HD]
var<workgroup> Ss: array<f32, 272>;    // [BQ][BK + 1]

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3u, @builtin(local_invocation_index) lid: u32) {
  let h = wid.y;
  let i0 = wid.x * BQ;
  if (i0 >= dyn.b * p.pos_mul) { return; }
  let pos0 = dyn.a * p.pos_mul;
  for (var e = lid; e < BQ * HD; e += 256u) {
    let i = i0 + e / HD;
    Qs[e] = select(0.0, q[(i * p.nh + h) * HD + e % HD], i < p.n);
  }
  let r = lid >> 4u;      // query row within the tile (scores and outputs)
  let c = lid & 15u;      // key column within the tile (scores)
  let od = c * 4u;        // output dims od..od+3
  let qpos = pos0 + i0 + r;
  let first = pos0 + i0;
  let last = first + BQ - 1u;
  var jlo = 0u;
  if (first + 1u > p.window) { jlo = first + 1u - p.window; }
  var o = vec4f(0.0);
  var m = -3.0e38;
  var l = 0.0;
  workgroupBarrier();
  for (var j0 = jlo; j0 <= last; j0 += BK) {
    for (var e = lid; e < BK * HD; e += 256u) {
      let kk = e / HD;
      let d = e % HD;
      let slot = (((j0 + kk) % p.ring) * p.nh + h) * HD + d;
      Ks[kk * (HD + 1u) + d] = kc[slot];
      Vs[e] = vc[slot];
    }
    workgroupBarrier();
    let j = j0 + c;
    var s = -3.0e38;
    if (j <= qpos && qpos - j < p.window) {
      var acc = 0.0;
      for (var d = 0u; d < HD; d++) { acc += Qs[r * HD + d] * Ks[c * (HD + 1u) + d]; }
      s = acc * p.scale;
    }
    Ss[r * (BK + 1u) + c] = s;
    workgroupBarrier();
    var mt = m;
    for (var k = 0u; k < BK; k++) { mt = max(mt, Ss[r * (BK + 1u) + k]); }
    let cr = exp(m - mt);
    var ls = 0.0;
    var acc4 = vec4f(0.0);
    for (var k = 0u; k < BK; k++) {
      let sv = Ss[r * (BK + 1u) + k];
      let pe = select(0.0, exp(sv - mt), sv > -1.0e38);
      ls += pe;
      acc4 += pe * vec4f(Vs[k * HD + od], Vs[k * HD + od + 1u], Vs[k * HD + od + 2u], Vs[k * HD + od + 3u]);
    }
    o = o * cr + acc4;
    l = l * cr + ls;
    m = mt;
    workgroupBarrier();
  }
  let i = i0 + r;
  if (i < p.n) {
    let ob = (i * p.nh + h) * HD + od;
    let inv = 1.0 / l;
    outp[ob] = o.x * inv; outp[ob + 1u] = o.y * inv; outp[ob + 2u] = o.z * inv; outp[ob + 3u] = o.w * inv;
  }
}
`;var Ke=`struct P { T: u32, scale: f32 }
@group(0) @binding(0) var<storage, read> qb: array<f32>;
@group(0) @binding(1) var<storage, read> kb: array<f32>;
@group(0) @binding(2) var<storage, read> vb: array<f32>;
@group(0) @binding(3) var<storage, read> dist: array<f32>;
@group(0) @binding(4) var<storage, read_write> outp: array<f32>;
@group(0) @binding(15) var<uniform> p: P;

var<workgroup> qs: array<f32, 64>;
var<workgroup> rb: array<f32, 73>;
var<workgroup> sc: array<f32, 1024>;
var<workgroup> red: array<f32, 64>;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wid: vec3u, @builtin(num_workgroups) nwg: vec3u,
        @builtin(local_invocation_index) s: u32) {
  let id = wid.x + wid.y * nwg.x;
  if (id >= p.T * 16u) { return; }
  let qi = id / 16u;
  let h = id - qi * 16u;
  let qo = qi * 1024u + h * 64u;
  qs[s] = qb[qo + s];
  workgroupBarrier();
  for (var r = s; r < 73u; r += 64u) {
    var d = 0.0;
    for (var c = 0u; c < 64u; c++) { d += dist[r * 64u + c] * qs[c]; }
    rb[r] = bf16r(bf16r(d) * p.scale);
  }
  workgroupBarrier();
  var mx = -3.0e38;
  for (var j = s; j < p.T; j += 64u) {
    let base = j * 1024u + h * 64u;
    var qk = 0.0;
    for (var d = 0u; d < 64u; d++) { qk += qs[d] * kb[base + d]; }
    let ri = u32(clamp(i32(j) - i32(qi), -64, 8) + 64);
    let v = bf16r(bf16r(bf16r(qk) * p.scale) + rb[ri]);
    sc[j] = v;
    mx = max(mx, v);
  }
  red[s] = mx;
  workgroupBarrier();
  for (var st = 32u; st > 0u; st >>= 1u) {
    if (s < st) { red[s] = max(red[s], red[s + st]); }
    workgroupBarrier();
  }
  let M = red[0];
  workgroupBarrier();
  var sum = 0.0;
  for (var j = s; j < p.T; j += 64u) {
    let e = exp(sc[j] - M);
    sc[j] = e;
    sum += e;
  }
  red[s] = sum;
  workgroupBarrier();
  for (var st = 32u; st > 0u; st >>= 1u) {
    if (s < st) { red[s] += red[s + st]; }
    workgroupBarrier();
  }
  let inv = 1.0 / red[0];
  for (var j = s; j < p.T; j += 64u) { sc[j] = bf16r(sc[j] * inv); }
  workgroupBarrier();
  var o = 0.0;
  for (var j = 0u; j < p.T; j++) { o += sc[j] * vb[j * 1024u + h * 64u + s]; }
  outp[qo + s] = bf16r(o);
}
`;var He=`struct Dyn { a: u32, b: u32, c: u32, d: u32 }

fn erf_as(x: f32) -> f32 {
  let a = abs(x);
  let t = 1.0 / (1.0 + 0.3275911 * a);
  let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * exp(-a * a);
  return select(y, -y, x < 0.0);
}

fn tanh_c(x: f32) -> f32 {
  let c = clamp(x, -15.0, 15.0);
  let e = exp(-2.0 * abs(c));
  let t = (1.0 - e) / (1.0 + e);
  return select(t, -t, c < 0.0);
}

fn silu(x: f32) -> f32 { return x / (1.0 + exp(-x)); }
fn sigmoid(x: f32) -> f32 { return 1.0 / (1.0 + exp(-x)); }
fn gelu_erf(x: f32) -> f32 { return 0.5 * x * (1.0 + erf_as(x * 0.70710678118654752)); }
fn new_gelu(x: f32) -> f32 { return 0.5 * x * (1.0 + tanh_c(0.7978845608028654 * (x + 0.044715 * (x * x * x)))); }

fn act(x: f32, code: u32, cap: f32) -> f32 {
  switch code {
    case 1u: { return silu(x); }
    case 2u: { return gelu_erf(x); }
    case 3u: { return max(x, 0.0); }
    case 4u: { return tanh_c(x); }
    case 5u: { return cap * tanh_c(x / cap); }
    case 6u: { return new_gelu(x); }
    default: { return x; }
  }
}
fn bf16r(x: f32) -> f32 {
  let u = bitcast<u32>(x);
  return bitcast<f32>((u + 0x7fffu + ((u >> 16u) & 1u)) & 0xffff0000u);
}

fn unpack_i8(w: u32) -> vec4<f32> {
  return vec4<f32>(
    f32(bitcast<i32>(w << 24u) >> 24u),
    f32(bitcast<i32>(w << 16u) >> 24u),
    f32(bitcast<i32>(w << 8u) >> 24u),
    f32(bitcast<i32>(w) >> 24u));
}
fn unpack_q4_lo(w: u32) -> vec4<f32> {
  return vec4<f32>(f32(w & 15u), f32((w >> 8u) & 15u), f32((w >> 16u) & 15u), f32((w >> 24u) & 15u)) - vec4<f32>(8.0);
}
fn unpack_q4_hi(w: u32) -> vec4<f32> {
  return vec4<f32>(f32((w >> 4u) & 15u), f32((w >> 12u) & 15u), f32((w >> 20u) & 15u), f32(w >> 28u)) - vec4<f32>(8.0);
}
`;var Dt={"./kernels/gemm_bf16.wgsl":$e,"./kernels/elementwise.wgsl":Re,"./kernels/dwconv.wgsl":je,"./kernels/layernorm.wgsl":ze,"./kernels/patch_down.wgsl":We,"./kernels/rope_kv.wgsl":Le,"./kernels/attention_win.wgsl":Ne,"./kernels/ssl_attention_bf16.wgsl":Ke},Xe=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST;async function Ve(i){if(typeof navigator>"u"||!navigator.gpu)throw new Error("WebGPU is not available in this browser");let t=await navigator.gpu.requestAdapter({powerPreference:"high-performance"});if(!t)throw new Error("No WebGPU adapter found");let n=await t.requestDevice({requiredLimits:{maxStorageBufferBindingSize:t.limits.maxStorageBufferBindingSize,maxBufferSize:t.limits.maxBufferSize}});return n.lost.then(r=>{r.reason!=="destroyed"&&i?.("GPU device lost: "+r.message+"; reload the page")}),n.addEventListener("uncapturederror",r=>console.error("WebGPU error:",r.error.message)),n}var Ye=/^gemm_h8_r(\d+)_(\d+)x(\d+)$/,Qe=/^gemm_h8_ks(\d+)$/;function Tt(i){let t=Ye.exec(i);return t?{base:"gemm_h8",header:`const R = ${t[1]}u;
const LX = ${t[2]}u;
const LY = ${t[3]}u;
`}:(t=Qe.exec(i),t?{base:"gemm_h8_ks",header:`const S = ${t[1]}u;
`}:{base:i,header:""})}function Je(i,t,n){let r=Math.ceil(n/8),e=Ye.exec(i);if(e){let[o,s,u]=[Number(e[1]),Number(e[2]),Number(e[3])];return[Math.ceil(r/s),Math.ceil(Math.ceil(t/o)/u),1]}if(e=Qe.exec(i),e)return[Math.ceil(r/8),1,Math.ceil(t/4)];throw new Error(`h8Grid: ${i} is not a gemm_h8 kernel`)}var de=class{constructor(t){this.device=t}device;kernels=new Map;dummies=new Map;staging=new Map;kernel(t){let n=this.kernels.get(t);if(n)return n;let{base:r,header:e}=Tt(t),o=Dt[`./kernels/${r}.wgsl`];if(o===void 0)throw new Error(`unknown kernel ${t}`);let s=He+`
`+e+o,u=this.device.createShaderModule({code:s,label:t}),a=this.device.createComputePipeline({layout:"auto",compute:{module:u,entryPoint:"main"},label:t}),l=[];for(let f of o.matchAll(/@binding\((\d+)\)\s+var(<[^>]+>)?\s+(\w+)/g)){let d=f[2]??"";l.push({binding:Number(f[1]),name:f[3],writable:d.includes("read_write"),uniform:d.includes("uniform")})}let m=[],b=/struct P\s*\{([^}]*)\}/.exec(o);if(b)for(let f of b[1].matchAll(/(\w+)\s*:\s*(u32|f32|i32)/g))m.push({name:f[1],type:f[2]});return n={name:t,pipeline:a,bindings:l,fields:m},this.kernels.set(t,n),n}dummy(t){let n=this.dummies.get(t);return n||(n=this.device.createBuffer({size:256,usage:Xe,label:`dummy${t}`}),this.dummies.set(t,n)),n}dummyU=null;dummyUniform(){return this.dummyU||(this.dummyU=this.uniform(16,"dyn0")),this.dummyU}buffer(t,n){return this.device.createBuffer({size:Math.max(16,Math.ceil(t/16)*16),usage:Xe,label:n})}uniform(t=16,n){return this.device.createBuffer({size:Math.max(16,Math.ceil(t/16)*16),usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,label:n})}write(t,n,r){this.device.queue.writeBuffer(t,n,r.buffer,r.byteOffset,Math.ceil(r.byteLength/4)*4)}upload(t,n){let r=this.buffer(t.byteLength,n);return this.write(r,0,t),r}takeStaging(t){let n=this.staging.get(t);return n&&n.length?n.pop():this.device.createBuffer({size:t,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})}async submitRead(t,n=[]){let r=this.device.createCommandEncoder();t(r);let e=n.map(s=>{let u=Math.ceil(s.bytes/4)*4,a=this.takeStaging(Math.max(16,Math.ceil(u/16)*16));return r.copyBufferToBuffer(s.buf,s.offset,a,0,u),a});if(this.device.queue.submit([r.finish()]),!e.length)return await this.device.queue.onSubmittedWorkDone(),[];await Promise.all(e.map(s=>s.mapAsync(GPUMapMode.READ)));let o=[];for(let s=0;s<e.length;s++){o.push(new Float32Array(e[s].getMappedRange(0,Math.ceil(n[s].bytes/4)*4).slice(0))),e[s].unmap();let u=this.staging.get(e[s].size)??[];u.push(e[s]),this.staging.set(e[s].size,u)}return o}async read(t,n=0,r=t.size){return(await this.submitRead(()=>{},[{buf:t,offset:n,bytes:r}]))[0]}};function ue(i,t){let n=null;for(let r of t){if(r.k==="d"){n||(n=i.beginComputePass()),n.setPipeline(r.pipeline),n.setBindGroup(0,r.bindGroup),n.dispatchWorkgroups(r.wg[0],r.wg[1],r.wg[2]);continue}n&&(n.end(),n=null),r.k==="c"?i.copyBufferToBuffer(r.src,r.srcOff,r.dst,r.dstOff,r.size):r.k==="clear"&&i.clearBuffer(r.buf,r.off,r.size)}n&&n.end()}var qe=class{constructor(t,n){this.steps=t;this.owned=n}steps;owned;segments=null;encode(t){ue(t,this.steps)}run(t,n=[],r){if(!this.segments){this.segments=[[]];for(let o of this.steps)o.k==="split"?this.segments.push([]):this.segments[this.segments.length-1].push(o)}let e=this.segments;for(let o=0;o<e.length-1;o++){let s=t.device.createCommandEncoder();o===0&&r?.(s),ue(s,e[o]),t.device.queue.submit([s.finish()])}return t.submitRead(o=>{e.length===1&&r?.(o),ue(o,e[e.length-1])},n)}destroy(){for(let t of this.owned)t.destroy();this.owned=[]}},Fe=65535;function re(i){return i<=Fe?[Math.max(1,i),1,1]:[Fe,Math.ceil(i/Fe),1]}var J=class{constructor(t){this.gpu=t}gpu;steps=[];uniforms=[];dispatch(t,n,r,e){let o=this.gpu.kernel(t),s=this.gpu.device,u=[],a=new Set,l=new Set;for(let b of o.bindings){if(b.name==="p"){let d=new ArrayBuffer(Math.max(16,Math.ceil(o.fields.length*4/16)*16)),w=new DataView(d);for(let p of Object.keys(r))if(!o.fields.some(h=>h.name===p))throw new Error(`${t}: unknown param ${p}`);o.fields.forEach((p,h)=>{let y=r[p.name]??0;p.type==="f32"?w.setFloat32(h*4,y,!0):p.type==="i32"?w.setInt32(h*4,y,!0):w.setUint32(h*4,y>>>0,!0)});let c=s.createBuffer({size:d.byteLength,usage:GPUBufferUsage.UNIFORM,mappedAtCreation:!0,label:t+".p"});new Uint8Array(c.getMappedRange()).set(new Uint8Array(d)),c.unmap(),this.uniforms.push(c),u.push({binding:b.binding,resource:{buffer:c}});continue}let f=n[b.name];if(b.uniform){if(!f)throw new Error(`${t}: missing uniform ${b.name}`)}else if(!f)f=this.gpu.dummy(b.binding);else{if(b.writable&&l.has(f)||a.has(f))throw new Error(`${t}: buffer bound twice with a writable alias (${b.name})`);(b.writable?a:l).add(f)}u.push({binding:b.binding,resource:{buffer:f}})}for(let b of Object.keys(n))if(!o.bindings.some(f=>f.name===b))throw new Error(`${t}: unknown binding ${b}`);let m=s.createBindGroup({layout:o.pipeline.getBindGroupLayout(0),entries:u,label:t});this.steps.push({k:"d",pipeline:o.pipeline,bindGroup:m,wg:e,label:t})}freeBySize=new Map;buf(t,n){let r=this.gpu.buffer(t,n);return this.uniforms.push(r),r}tmp(t,n){let r=Math.max(16,Math.ceil(t/16)*16);return this.freeBySize.get(r)?.pop()??this.buf(r,n)}release(t){let n=this.freeBySize.get(t.size)??[];n.push(t),this.freeBySize.set(t.size,n)}copy(t,n,r,e,o){o>0&&this.steps.push({k:"c",src:t,srcOff:n,dst:r,dstOff:e,size:o})}clear(t,n,r){r>0&&this.steps.push({k:"clear",buf:t,off:n,size:r})}split(){this.steps.push({k:"split"})}finish(){let t=new qe(this.steps,this.uniforms);return this.steps=[],this.uniforms=[],t}};var ne={none:0,silu:1,gelu:2,relu:3,tanh:4,softcap:5,newgelu:6};var G={acc:1,bias:2,act:4,alpha:8,out:16};function R(i,t,n,r,e,o={}){if(e.IC%16)throw new Error(`gemm: IC=${e.IC} must be a multiple of 16`);if(e.rowsDyn&&!o.dyn)throw new Error("gemm: rowsDyn requires ex.dyn");let s=n.dtype==="q8",u=n.dtype==="bf16";if(n.dtype==="h8"){let f=e.x_stride??e.IC,d=e.x_off??0;if(!e.kernel||f%4||d%4)throw new Error(`gemm: h8 needs a kernel and x_stride, x_off multiples of 4 (x_stride=${f}, x_off=${d})`);let w=/^gemm_h8_ks(\d+)$/.exec(e.kernel);if(w&&(e.T>32||e.IC%(4*Number(w[1]))))throw new Error(`gemm: h8 needs T <= 32 and IC % ${4*Number(w[1])} == 0 for ${e.kernel} (T=${e.T}, IC=${e.IC})`)}else if(e.kernel)throw new Error("gemm: kernel needs h8 weights");if(s&&(e.IC%32||!n.scales))throw new Error(`gemm: q8 weights need IC % 32 == 0 (IC=${e.IC}) and scales`);if(!s&&!u&&n.dtype!=="f16"&&n.dtype!=="h8")throw new Error(`gemm: unsupported weight dtype ${n.dtype}`);if(e.rnd&&!u)throw new Error("gemm: rnd needs bf16 weights");let a=(o.bias?1:0)|(o.scale?2:0)|(o.shift?4:0)|(o.res?8:0),l=!u&&e.T<=32&&e.IC%32===0,m={X:t,bias:o.bias,scl:o.scale,shf:o.shift,res:o.res,Y:r,dyn:o.dyn??i.gpu.dummyUniform()},b={T:e.T,O:e.O,IC:e.IC,K:e.K??1,d:e.d??1,x_stride:e.x_stride??e.IC,x_off:e.x_off??0,y_stride:e.y_stride??e.O,y_off:e.y_off??0,r_stride:e.r_stride??e.O,r_off:e.r_off??0,nb_bias:e.nb_bias??e.O,flags:a,act:e.act??0,alpha:e.alpha??1,cap:e.cap??0,rows_dyn:e.rowsDyn??0};if(u){i.dispatch("gemm_bf16",{...m,Wt:n.buf},{...b,rnd:e.rnd??0},[Math.ceil(e.O/64),Math.ceil(e.T/64),1]);return}if(n.dtype==="h8"){i.dispatch(e.kernel,{...m,W:n.buf},b,Je(e.kernel,e.T,e.O));return}i.dispatch((l?"gemm_skinny":"gemm")+(s?"_q8":""),s?{...m,Wq:n.buf,Wsc:n.scales}:{...m,Wt:n.buf},b,l?[Math.ceil(e.O/64),Math.ceil(e.T/16),1]:[Math.ceil(e.O/64),Math.ceil(e.T/64),1])}function Ce(i,t,n,r,e,o){let s=r*o*e;i.dispatch("patch_down",{x:t,y:n},{n:s,C:e,h:o},re(Math.ceil(s/256)))}function se(i,t,n,r,e,o,s,u,a=0,l={}){i.dispatch("layernorm",{x:t,w:n,b:r,y:e,dyn:l.dyn??i.gpu.dummyUniform()},{N:s,eps:u,act:a,rows_dyn:l.rowsDyn??0},re(o))}var pe={siluMul:0,gluSplit:1,add:2,snake:3,gluSplitBf16:4};function me(i,t,n,r,e,o={},s,u){i.dispatch("elementwise",{a:r,b:s,c:u,y:e},{op:t,n,C:o.C??1,a_off:o.a_off??0,y_off:o.y_off??0},re(Math.ceil(n/256)))}function he(i,t,n,r,e,o,s,u=0){me(i,pe.snake,o*s,t,e,{C:s,y_off:u},n,r)}function be(i,t,n,r,e,o,s,u,a=0,l=0,m={}){i.dispatch("dwconv",{Xf:t,w:n,b:u,y:r,dyn:m.dyn??i.gpu.dummyUniform()},{T:e,C:o,K:s,has_bias:u?1:0,act:a,rnd:l,rows_dyn:m.rowsDyn??0},re(Math.ceil(e*o/256)))}function Ze(i,t,n,r,e,o,s){i.dispatch("attention_win",{q:t,kc:n,vc:r,outp:e,dyn:s},{n:o.n,nh:o.nh,window:o.window,ring:o.ring,scale:o.scale,pos_mul:o.posMul},[Math.ceil(o.n/16),o.nh,1])}function et(i,t,n,r,e,o,s,u={}){if(s.hd>64||s.hd%2)throw new Error(`ropeKv: hd=${s.hd} must be even and <= 64`);i.dispatch("rope_kv",{qkv:t,temp:u.temp,rope:n,qo:r,kc:e,vc:o,dyn:u.dyn??i.gpu.dummyUniform()},{n:s.n,nh:s.nh,nkv:s.nkv,in_stride:s.in_stride,qk_norm:s.qkNorm?1:0,has_temp:u.temp?1:0,eps:s.eps??0,ring:s.ring,pos_dyn:s.posDyn?1:0,pos0:s.pos0??0,n_dyn:s.nDyn?1:0,hd:s.hd,pos_mul:s.posMul??1,rnd:s.bf16?1:0},re(s.n*(s.nh+2*s.nkv)))}function tt(i,t,n){let r=Math.fround,e=new Float32Array(i*n),o=r(Math.pow(t,-2/n));for(let s=0;s<i;s++){let u=r(s);for(let a=0;a<n/2;a++)e[s*n+2*a]=Math.cos(u),e[s*n+2*a+1]=Math.sin(u),u=r(u*o)}return e}var oe=class{constructor(t,n=736,r=735,e=17){this.kernel=t;this.orig=n;this.nw=r;this.width=e;if(this.kl=2*e+n,t.length!==r*this.kl)throw new Error(`resampler: kernel has ${t.length} taps, expected ${r*this.kl}`);this.lo=new Int32Array(r),this.hi=new Int32Array(r);for(let o=0;o<r;o++){let s=o*this.kl,u=0;for(;u<this.kl&&t[s+u]===0;)u++;let a=this.kl;for(;a>u&&t[s+a-1]===0;)a--;this.lo[o]=u,this.hi[o]=a}}kernel;orig;nw;width;buf=new Float32Array(0);len=0;base=0;inCount=0;nextBlock=0;kl;lo;hi;push(t){if(this.len+t.length>this.buf.length){let n=new Float32Array(Math.max(this.len+t.length,2*this.buf.length));n.set(this.buf.subarray(0,this.len)),this.buf=n}return this.buf.set(t,this.len),this.len+=t.length,this.inCount+=t.length,this.run(!1)}flush(){return this.run(!0)}reset(){this.len=0,this.base=0,this.inCount=0,this.nextBlock=0}run(t){let{orig:n,nw:r,width:e,kl:o,kernel:s,lo:u,hi:a}=this,l=t?Math.floor((r*this.inCount+n-1)/n):-1,m=[],b=new Float32Array(o);for(;;this.nextBlock++){let c=this.nextBlock,p=c*n-e;if(t?c*r>=l:p+o>this.inCount)break;for(let g=0;g<o;g++){let x=p+g;b[g]=x<0||x>=this.inCount?0:this.buf[x-this.base]}let h=t?Math.min(r,l-c*r):r,y=new Float32Array(h);for(let g=0;g<h;g++){let x=g*o,_=0;for(let k=u[g];k<a[g];k++)_+=s[x+k]*b[k];y[g]=_}m.push(y)}let f=Math.min(this.inCount,Math.max(0,this.nextBlock*n-e));if(f>this.base){let c=f-this.base;this.buf.copyWithin(0,c,this.len),this.len-=c,this.base=f}let d=new Float32Array(m.reduce((c,p)=>c+p.length,0)),w=0;for(let c of m)d.set(c,w),w+=c.length;return d}};var B=Math.fround,Y=300,It=1024;function rt(i,t,n=2){let r=It,e=new Float32Array((t+1)*r);for(let a=0;a<t;a++)for(let l=0;l<r;l++)e[(a+1)*r+l]=e[a*r+l]+i[a*r+l];let o=new Float32Array(Y*r),s=B(t/Y),u=B(B(.5*B(n))*s);for(let a=0;a<Y;a++){let l=B(B(a+.5)*s),m=Math.min(Math.max(B(l-u),0),t),b=Math.min(Math.max(B(l+u),0),t),f=Math.floor(m),d=Math.floor(b),w=B(m-f),c=B(b-d),p=B(b-m),h=Math.min(f,t-1)*r,y=Math.min(d,t-1)*r;for(let g=0;g<r;g++){let x=B(e[f*r+g]+B(i[h+g]*w)),_=B(e[d*r+g]+B(i[y+g]*c));o[a*r+g]=B(B(_-x)/p)}}return o}var ge=class{inputDim;codeDim=8;size=4096;inW;inB;outW;outB;codebook;normalized;normSquared;constructor(t,n){let r=o=>{let s=t.get(`rvq.${n}.${o}`);if(!s)throw new Error(`encoder: missing rvq.${n}.${o}; re-export with npm run export`);return s};this.inputDim=n===0?768:1024,this.inW=r("in_proj.weight"),this.inB=r("in_proj.bias"),this.outW=r("out_proj.weight"),this.outB=r("out_proj.bias"),this.codebook=r("codebook");let e=this.codeDim;this.normalized=new Float32Array(this.codebook.length),this.normSquared=new Float32Array(this.size);for(let o=0;o<this.size;o++){let s=0;for(let a=0;a<e;a++){let l=this.codebook[o*e+a];s=B(s+B(l*l))}s=Math.max(B(Math.sqrt(s)),B(1e-12));let u=0;for(let a=0;a<e;a++){let l=B(this.codebook[o*e+a]/s);this.normalized[o*e+a]=l,u=B(u+B(l*l))}this.normSquared[o]=u}}quantize(t,n){let r=this.inputDim,e=this.codeDim,o=new Int32Array(n),s=new Float32Array(n*r),u=new Float32Array(e),a=new Float32Array(e),l=new Float32Array(e);for(let m=0;m<n;m++){let b=0;for(let c=0;c<e;c++){let p=0;for(let h=0;h<r;h++)p=B(p+B(t[m*r+h]*this.inW[c*r+h]));p=B(p+this.inB[c]),u[c]=p,b=B(b+B(p*p))}b=Math.max(B(Math.sqrt(b)),B(1e-12));let f=0;for(let c=0;c<e;c++)a[c]=B(u[c]/b),f=B(f+B(a[c]*a[c]));let d=1/0,w=0;for(let c=0;c<this.size;c++){let p=0;for(let y=0;y<e;y++)p=B(p+B(a[y]*this.normalized[c*e+y]));let h=B(B(f-B(2*p))+this.normSquared[c]);h<d&&(d=h,w=c)}o[m]=w;for(let c=0;c<e;c++){let p=u[c];l[c]=B(p+B(this.codebook[w*e+c]-p))}for(let c=0;c<r;c++){let p=0;for(let h=0;h<e;h++)p=B(p+B(l[h]*this.outW[c*e+h]));s[m*r+c]=B(p+this.outB[c])}}return{ids:o,quantized:s}}};var nt=new Float64Array(256),st=new Float64Array(256);for(let i=0;i<256;i++){let t=-2*Math.acos(-1)*i/512;nt[i]=Math.cos(t),st[i]=Math.sin(t)}function ot(i,t){for(let r=1,e=0;r<512;r++){let o=256;for(;e&o;o>>=1)e^=o;if(e^=o,r<e){let s=i[r];i[r]=i[e],i[e]=s,s=t[r],t[r]=t[e],t[e]=s}}for(let r=2;r<=512;r<<=1){let e=512/r,o=r/2;for(let s=0;s<512;s+=r)for(let u=0;u<o;u++){let a=nt[u*e],l=st[u*e],m=s+u,b=m+o,f=i[b]*a-t[b]*l,d=i[b]*l+t[b]*a;i[b]=i[m]-f,t[b]=t[m]-d,i[m]+=f,t[m]+=d}}}var D=Math.fround,Z=400,it=160,Ee=512,N=80,at=2,ut=.97,Ot=11920928955078125e-23;var De=999,ft=882e3;function we(i,t,n,r,e,o){let s=a=>{let l=i[t+a*r];if(!e)return l;let m=D(l-o);return D(m*m)};if(n<8){let a=-0;for(let l=0;l<n;l++)a=D(a+s(l));return a}if(n<=128){let a=new Float32Array(8);for(let f=0;f<8;f++)a[f]=s(f);let l=n-n%8,m=8;for(;m<l;m+=8)for(let f=0;f<8;f++)a[f]=D(a[f]+s(m+f));let b=D(D(D(a[0]+a[1])+D(a[2]+a[3]))+D(D(a[4]+a[5])+D(a[6]+a[7])));for(;m<n;m++)b=D(b+s(m));return b}let u=Math.floor(n/2);return u-=u%8,D(we(i,t,u,r,e,o)+we(i,t+u*r,n-u,r,e,o))}function ct(i,t,n){let r=i.length,e=r<Z?0:1+Math.floor((r-Z)/it);if(e<2)throw new Error("ssl: audio too short for normalized fbank");let o=Ee/2+1,s=new Float32Array(e*N),u=new Float64Array(Ee),a=new Float64Array(Ee),l=new Float64Array(o);for(let w=0;w<e;w++){let c=w*it,p=0;for(let h=0;h<Z;h++)p+=i[c+h]*32768;p/=Z;for(let h=0;h<Z;h++)u[h]=i[c+h]*32768-p;for(let h=Z-1;h>0;h--)u[h]-=ut*u[h-1];u[0]*=1-ut;for(let h=0;h<Z;h++)u[h]*=t[h];u.fill(0,Z),a.fill(0),ot(u,a);for(let h=0;h<o;h++){let y=D(u[h]),g=D(a[h]);l[h]=y*y+g*g}for(let h=0;h<N;h++){let y=0;for(let g=0;g<o;g++)y+=l[g]*n[g*N+h];s[w*N+h]=Math.log(Math.max(y,Ot))}}let m=new Float32Array(N),b=new Float32Array(N);for(let w=0;w<N;w++)m[w]=D(we(s,w,e,N,!1,0)/e),b[w]=D(Math.sqrt(D(D(we(s,w,e,N,!0,m[w])/(e-1))+D(1e-7))));let f=Math.ceil(e/at),d=new Float32Array(f*at*N).fill(1);for(let w=0;w<e;w++)for(let c=0;c<N;c++)d[w*N+c]=D(D(s[w*N+c]-m[c])/b[c]);return{feats:d,T:f}}var ht="zonos3-web-models-v6",Te=2940,_e=2944,lt=150,fe=10,St=1<<20,bt=Y*_e,Be=10,ee=bt/Be,te=ee/2/4/23,ce=1024,z=768,Ie=2048,Oe=64,dt=1e-5,$t=1e-6,ie=G.acc|G.bias,Q=[4800,2400,1200,600,300],M=1024,ye=4096,ve=31,Rt=globalThis.__budget??420*St,gt=i=>new Promise(t=>setTimeout(t,i)),le=0,ke=1,Se=0;function xe(i){le+=i;let t=performance.now();t-Se<120&&le<ke||(Se=t,postMessage({type:"progress",p:Math.min(1,le/ke)}))}async function pt(i,t){let n=`${i}${t}/manifest.json`,r=await(await caches.open(ht)).match(n)??await fetch(n);if(!r.ok)throw new Error(`failed to fetch ${n}: ${r.status}`);let e=await r.json();if(e.format!=="zonos3-web-v1")throw new Error(`bad manifest format for ${t}`);return e}async function ae(i,t,n,r){let e=new Map,o=new Map,s=new Map,u=await caches.open(ht);for(let a of Object.entries(n.tensors))r(a[0])&&e.set(a[1].shard,[...e.get(a[1].shard)??[],a]);for(let[a,l]of[...e].sort((m,b)=>m[0]-b[0])){let m=t+n.shards[a],b=await u.match(m);if(!b)throw new Error(`failed to fetch ${m}: not in the phone`);let f=Math.min(...l.map(([,c])=>c.offset)),d=Math.max(...l.map(([,c])=>c.offset+c.nbytes)),w=await(await b.blob()).slice(f,d).arrayBuffer();if(w.byteLength!==d-f)throw new Error(`failed to fetch ${m}: truncated`);for(let[c,p]of l){if(p.host){s.set(c,new Float32Array(w.slice(p.offset-f,p.offset-f+p.nbytes)));continue}let h=i.device.createBuffer({size:Math.max(16,Math.ceil(p.nbytes/16)*16),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC,label:c});i.device.queue.writeBuffer(h,0,w,p.offset-f,Math.ceil(p.nbytes/4)*4),o.set(c,{buf:h,dtype:p.dtype,shape:p.shape})}await i.device.queue.onSubmittedWorkDone()}return{t:o,host:s,get(a){let l=o.get(a);if(!l)throw new Error(`missing tensor '${a}'`);return l}}}var Me=i=>{for(let t of i.t.values())t.buf.destroy();i.t.clear()};async function Pe(i,t,n,r){let e=[[]];for(let s of t.steps)s.k==="split"?e.push([]):e[e.length-1].push(s);let o=e.filter(s=>s.length);for(let s of o){let u=i.device.createCommandEncoder();ue(u,s),i.device.queue.submit([u.finish()]),await i.device.queue.onSubmittedWorkDone(),xe(r/o.length),await gt(3)}return i.submitRead(()=>{},n)}function wt(i){let t=[],n=0,r=0;return i.forEach((e,o)=>{o>n&&r+e>Rt&&(t.push([n,o]),n=o,r=0),r+=e}),t.push([n,i.length]),t}var yt=(i,t)=>Object.entries(i.tensors).reduce((n,[r,e])=>n+(t(r)&&!e.host?e.nbytes:0),0),vt=780,_t=330;async function jt(i,t,n,r){let e=t+"teacher/",o=Number(n.meta.n_layer),s=Number(n.meta.eps??1e-5),u=De;if(n.meta.n_embd!==M||n.meta.n_ff!==ye)throw new Error("ssl: unsupported teacher");let a=await ae(i,e,n,f=>f.startsWith("frontend.")),l=r.map(f=>{let d=new oe(a.host.get("frontend.resample_44100"),441,160,17),w=d.push(f),c=d.flush(),p=new Float32Array(w.length+c.length);p.set(w),p.set(c,w.length);let{feats:h,T:y}=ct(p,a.host.get("frontend.window"),a.host.get("frontend.mel_filters"));if(y!==u)throw new Error("ssl: unexpected frame count");let g=h.slice();return Ue(g),g}),m=f=>d=>d.startsWith(`enc.${f}.`),b=wt(Array.from({length:o},(f,d)=>yt(n,m(d))));for(let[f,d]of b){let w=await ae(i,e,n,q=>f===0&&q.startsWith("fp.")||Array.from({length:d-f},(U,K)=>m(f+K)).some(U=>U(q))),c=q=>w.get(q).buf,p=new J(i),h=(q,U,K,v=M,$=0)=>se(p,q,c(U+".weight"),c(U+".bias"),K,u,v,s,$),y=(q,U,K,v,$,E,A={})=>R(p,q,w.get(U+".weight"),K,{T:u,O:v,IC:$,act:A.act,alpha:A.alpha,rnd:E},{bias:A.bias===!1?void 0:c(U+".bias"),res:A.res}),g=[p.buf(u*M*4,"ssl.x0"),p.buf(u*M*4,"ssl.x1")],x=0,_=g[0];if(f===0){_=p.buf(u*160*4,"ssl.in");let q=p.buf(u*160*4,"ssl.fpn");h(_,"fp.ln",q,160),y(q,"fp.proj",g[0],M,160,G.bias)}let k=p.buf(u*M*4,"ssl.xn"),T=p.buf(u*ye*4,"ssl.hff"),P=p.buf(u*M*4,"ssl.q"),F=p.buf(u*M*4,"ssl.k"),j=p.buf(u*M*4,"ssl.v"),H=p.buf(u*M*4,"ssl.att"),X=p.buf(u*2*M*4,"ssl.pw1"),I=p.buf((u+ve-1)*M*4,"ssl.xf"),W=p.buf(u*M*4,"ssl.dw");for(let q=f;q<d;q++){let U=`enc.${q}.`,K=q===0?G.out:0,v=E=>{E(g[x],g[x^1]),x^=1},$=E=>v((A,L)=>{h(A,U+E+"_ln",k),y(k,U+E+".up",T,ye,M,G.bias|G.act,{act:ne.silu}),y(T,U+E+".down",L,M,ye,G.bias|G.alpha|K,{alpha:.5,res:A})});$("ffn1"),v((E,A)=>{h(E,U+"attn_ln",k),y(k,U+"attn.q",P,M,M,G.bias),y(k,U+"attn.k",F,M,M,G.bias),y(k,U+"attn.v",j,M,M,G.bias),p.dispatch("ssl_attention_bf16",{qb:P,kb:F,vb:j,dist:c(U+"attn.dist"),outp:H},{T:u,scale:.125},[u*16,1,1]),y(H,U+"attn.o",A,M,M,G.bias|K,{res:E})}),p.split(),v((E,A)=>{h(E,U+"conv_ln",k),y(k,U+"conv.pw1",X,2*M,M,G.acc,{bias:!1}),p.clear(I,0,(ve-1)*M*4),me(p,pe.gluSplitBf16,u*M,X,I,{C:M,y_off:(ve-1)*M}),be(p,I,c(U+"conv.dw.weight"),W,u,M,ve,void 0,0,4),h(W,U+"conv.dw_ln",k,M,ne.silu),y(k,U+"conv.pw2",A,M,M,G.acc|K,{bias:!1,res:E})}),$("ffn2"),v((E,A)=>h(E,U+"final_ln",A)),p.split()}let C=g[x],O=p.finish(),S=[];for(let q of l)i.write(_,0,q),S.push((await Pe(i,O,[{buf:C,offset:0,bytes:u*M*4}],vt*(d-f)/o))[0]);l=S,O.destroy(),Me(w)}return l}async function zt(i,t,n,r,e){let o=await ae(i,t,n,g=>g.startsWith("enc.")||g==="stage.0.in.weight"),s=g=>o.get(g).buf,u=g=>o.get(g),a=new J(i),l=[],m=a.buf((ee/16+1)*16*4,"enc.xin"),b=a.tmp(ee*64*4,"enc.act");R(a,m,u("enc.in.weight"),b,{T:ee/16,O:1024,IC:16,K:2,d:1,nb_bias:64,rnd:ie},{bias:s("enc.in.bias")});let f=ee,d=(g,x,_)=>{let k=a.tmp((x+_)*g*4,"enc.xf"),T=a.buf(x*g*4,"enc.hist");return l.push(T),a.copy(T,0,k,0,x*g*4),{xf:k,hist:T}};for(let g=0;g<2;g++){let x=`enc.b${g}`,_=64<<g,k=g===0?2:4;[1,3,9].forEach((H,X)=>{let I=`${x}.res${X}`,W=6*H,C=d(_,W,f);he(a,b,s(I+".snake1.alpha"),s(I+".snake1.inv_alpha"),C.xf,f,_,W*_);let O=a.tmp(f*_*4,"enc.act");R(a,C.xf,u(I+".conv1.weight"),O,{T:f,O:_,IC:_,K:7,d:H,rnd:ie},{bias:s(I+".conv1.bias")}),a.copy(C.xf,f*_*4,C.hist,0,W*_*4),a.release(C.xf);let S=a.tmp(f*_*4,"enc.act");he(a,O,s(I+".snake2.alpha"),s(I+".snake2.inv_alpha"),S,f,_),a.release(O);let q=a.tmp(f*_*4,"enc.act");R(a,S,u(I+".conv2.weight"),q,{T:f,O:_,IC:_,rnd:ie|G.out},{bias:s(I+".conv2.bias"),res:b}),a.release(S),a.release(b),b=q});let T=f/k,P=k*_,F=d(P,1,T);he(a,b,s(x+".snake.alpha"),s(x+".snake.inv_alpha"),F.xf,f,_,P),a.release(b);let j=a.tmp(T*2*_*4,"enc.act");R(a,F.xf,u(x+".conv.weight"),j,{T,O:2*_,IC:P,K:2,d:1,rnd:ie},{bias:s(x+".conv.bias")}),a.copy(F.xf,T*P*4,F.hist,0,P*4),a.release(F.xf),b=j,f=T,a.split()}let w=a.buf(te*r.inDim*4,"enc.pd");Ce(a,b,w,te,256,r.patch);let c=a.buf(te*r.d*4,"enc.tileOut");R(a,w,u("stage.0.in.weight"),c,{T:te,O:r.d,IC:r.inDim,rnd:G.acc});let p=a.finish(),h=[],y=new Float32Array(16+ee);for(let g of e){let x=new Float32Array(Be*te*r.d);{let _=i.device.createCommandEncoder();for(let k of l)_.clearBuffer(k);i.device.queue.submit([_.finish()])}for(let _=0;_<Be;_++){let k=_*ee;y.fill(0,0,16),_>0&&y.set(g.subarray(k-16,k),0),y.set(g.subarray(k,k+ee),16),i.write(m,0,y),x.set((await Pe(i,p,[{buf:c,offset:0,bytes:te*r.d*4}],_t/Be))[0],_*te*r.d)}h.push(x)}return p.destroy(),Me(o),h}var Bt=(i,t)=>Q[t]*(4*i.d*i.d+2*i.d*i.ff)*2/1e9;async function Wt(i,t,n,r,e){let o=r.flatMap((u,a)=>Array.from({length:u.nl},(l,m)=>({st:u,si:a,l:m}))),s=({st:u,si:a,l})=>m=>m.startsWith(`stage.${a}.l${l}.`)||l===0&&a>0&&m===`stage.${a}.in.weight`||l===u.nl-1&&m===`stage.${a}.out.weight`;for(let[u,a]of wt(o.map(l=>yt(n,s(l))))){let l=o.slice(u,a),m=await ae(i,t,n,v=>l.some($=>s($)(v))),b=v=>m.get(v).buf,f=v=>m.get(v),d=new J(i),w=v=>Math.max(...l.map(v)),c=w(v=>Q[v.si]*v.st.d),p=d.buf(c*4,"enc.xa"),h=d.buf(c*4,"enc.xb"),y=d.buf(c*4,"enc.xn"),g=d.buf(c*4,"enc.q"),x=d.buf(c*4,"enc.ao"),_=d.buf(c*4,"enc.k"),k=d.buf(c*4,"enc.v"),T=d.buf(3*c*4,"enc.qkv"),P=d.buf(w(v=>Q[v.si]*v.st.ff)*4,"enc.f1"),F=d.buf(Math.max(w(v=>Q[v.si]*v.st.outDim),w(v=>v.si?Q[v.si-1]*r[v.si-1].outDim:0))*4,"enc.sout"),j=d.buf(w(v=>v.si?Q[v.si]*v.st.inDim:4)*4,"enc.spd"),H=i.upload(tt(w(v=>Q[v.si]),1e4,Oe),"enc.rope"),X=[],I,W=-1;for(let{st:v,si:$,l:E}of l){let A=Q[$],L=v.d,Ae=v.nh,Ge=`stage.${$}.`,V=`${Ge}l${E}.`;$!==W&&(I=i.uniform(16,`enc.dyn${$}`),i.write(I,0,new Uint32Array([0,A,0,0])),X.push(I),W=$),E===0&&$>0&&(Ce(d,F,j,A,r[$-1].outDim,v.patch),R(d,j,f(Ge+"in.weight"),p,{T:A,O:L,IC:v.inDim,rnd:G.acc})),se(d,p,b(V+"norm1.weight"),b(V+"norm1.bias"),y,A,L,dt),R(d,y,f(V+"qkv.weight"),T,{T:A,O:3*L,IC:L,rnd:G.acc}),et(d,T,H,g,_,k,{n:A,nh:Ae,nkv:Ae,hd:Oe,in_stride:3*L,qkNorm:!1,ring:A,pos0:0,bf16:!0}),A>1500&&d.split(),Ze(d,g,_,k,x,{n:A,nh:Ae,window:v.ctx,ring:A,scale:1/Math.sqrt(Oe),posMul:1},I),R(d,x,f(V+"wo.weight"),h,{T:A,O:L,IC:L,rnd:G.acc},{scale:b(V+"attn_scale"),res:p}),A>700&&d.split(),se(d,h,b(V+"norm2.weight"),b(V+"norm2.bias"),y,A,L,dt),R(d,y,f(V+"ffn1.weight"),P,{T:A,O:v.ff,IC:L,act:ne.gelu,rnd:G.acc|G.act}),A>1500&&d.split(),R(d,P,f(V+"ffn2.weight"),p,{T:A,O:L,IC:v.ff,rnd:G.acc},{scale:b(V+"ffn_scale"),res:h}),d.split(),E===v.nl-1&&R(d,p,f(Ge+"out.weight"),F,{T:A,O:v.outDim,IC:L,rnd:G.acc})}let C=l[0],O=l[l.length-1],S=C.l===0&&C.si>0?F:p,q=O.l===O.st.nl-1,U=d.finish(),K=[];for(let v of e)i.write(S,0,v),K.push((await Pe(i,U,[q?{buf:F,offset:0,bytes:Q[O.si]*O.st.outDim*4}:{buf:p,offset:0,bytes:Q[O.si]*O.st.d*4}],l.reduce(($,E)=>$+Bt(E.st,E.si),0)))[0]);e=K,U.destroy(),H.destroy(),X.forEach(v=>v.destroy()),Me(m)}return e}function mt(i,t,n){let r=new J(i),e=y=>t.get(y).buf,o=y=>t.get(y),s=Y,u=r.buf(s*(n?ce:z)*4,"sem.in"),a=[r.buf((6+s)*z*4,"sem.x0"),r.buf((6+s)*z*4,"sem.x1")],l=6*z;for(let y of a)r.clear(y,0,6*z*4);let m=0;n?R(r,u,o("sem_enc.in.weight"),a[0],{T:s,O:z,IC:ce,y_off:l,rnd:ie},{bias:e("sem_enc.in.bias")}):r.copy(u,0,a[0],l*4,s*z*4);let b=r.buf(s*z*4,"sem.h"),f=r.buf(s*z*4,"sem.hn"),d=r.buf(s*Ie*4,"sem.h1");for(let y=0;y<4;y++){let g=`${n?"sem_enc":"sem_head"}.${y}.`,x=a[m],_=a[m^1];be(r,x,e(g+"dw.weight"),b,s,z,7,e(g+"dw.bias"),0,7),se(r,b,e(g+"norm.weight"),e(g+"norm.bias"),f,s,z,$t),R(r,f,o(g+"pw1.weight"),d,{T:s,O:Ie,IC:z,act:ne.gelu,rnd:G.bias|G.act},{bias:e(g+"pw1.bias")}),R(r,d,o(g+"pw2.weight"),_,{T:s,O:z,IC:Ie,r_off:l,y_off:l,rnd:G.bias|(n?G.out:0)},{bias:e(g+"pw2.bias"),res:x}),m^=1}let w=a[m],c=l*4,p=s*z*4;n||(w=r.buf(s*ce*4,"sem.out"),c=0,p=s*ce*4,R(r,a[m],o("sem_head.out.weight"),w,{T:s,O:ce,IC:z,x_off:l,rnd:ie},{bias:e("sem_head.out.bias")}));let h=r.finish();return{run:async y=>(i.write(u,0,y),(await Pe(i,h,[{buf:w,offset:c,bytes:p}],8))[0]),destroy:()=>h.destroy()}}async function Lt(i,t,n=()=>{}){if(i.length<1||!i.every(Number.isFinite))throw new Error("reference audio encoding failed");let[r,e]=await Promise.all([pt(t,"teacher"),pt(t,"encoder")]),o=e.meta,s=o["stage.d_model"].map((f,d)=>({inDim:o["stage.in_dim"][d],outDim:o["stage.out_dim"][d],d:f,nh:o["stage.n_head"][d],nl:o["stage.n_layer"][d],ff:o["stage.n_ff"][d],ctx:o["stage.context"][d],patch:o["stage.patch"][d]}));if(Number(e.meta.lane_frames)!==Y||Number(e.meta.context_frames)!==lt||s.length!==5)throw new Error("encoder: unsupported model");let u=i.length,a=Math.ceil(u/Te),l=[];for(let f=0;f<a;){let d=f===0?0:lt,w=Math.min(a-f,Y-d);l.push({start:f,context:d,count:w,left:f-d}),f+=w}le=0,Se=0,ke=l.length*(vt+_t+s.reduce((f,d,w)=>f+d.nl*Bt(d,w),0)+60),xe(0);let m=new de(await Ve(n)),b=t+"encoder/";try{let f=(await jt(m,t,r,l.map(P=>{let F=new Float32Array(ft),j=P.left*Te;return F.set(i.subarray(j,j+Math.min(u-j,(P.context+P.count)*Te))),F}))).map(P=>rt(P,De,Number(e.meta.window_ratio??2))),d=await ae(m,b,e,P=>P==="resample.kernel"),w=new oe(d.host.get("resample.kernel"),735,736,17),c=w.push(i),p=w.flush(),h=new Float32Array(a*_e);h.set(c.subarray(0,h.length)),h.set(p.subarray(0,Math.max(0,h.length-c.length)),Math.min(c.length,h.length));let y=await Wt(m,b,e,s,await zt(m,b,e,s[0],l.map(P=>{let F=new Float32Array(bt);return F.set(h.subarray(P.left*_e,(P.left+P.context+P.count)*_e)),F}))),g=await ae(m,b,e,P=>P.startsWith("sem_")||P.startsWith("rvq.")),x=mt(m,g,!0),_=mt(m,g,!1),k=Array.from({length:fe},(P,F)=>new ge(g.host,F)),T=new Int32Array(a*fe);for(let[P,{start:F,context:j,count:H}]of l.entries()){let X=k[0].quantize(await x.run(f[P]),Y);for(let C=0;C<H;C++)T[(F+C)*fe]=X.ids[j+C];let I=await _.run(X.quantized),W=Float32Array.from(y[P],(C,O)=>C-I[O]);for(let C=1;C<fe;C++){let O=k[C].quantize(W,Y);for(let S=0;S<H;S++)T[(F+S)*fe+C]=O.ids[j+S];for(let S=0;S<W.length;S++)W[S]-=O.quantized[S];xe(4),await gt(0)}}return x.destroy(),_.destroy(),Me(g),le=ke,xe(0),T}finally{m.device.destroy()}}typeof WorkerGlobalScope<"u"&&self instanceof WorkerGlobalScope&&(self.onmessage=async i=>{try{let t=await Lt(i.data.pcm,i.data.base,n=>postMessage({type:"error",message:n}));postMessage({type:"done",codes:t},{transfer:[t.buffer]})}catch(t){postMessage({type:"error",message:t instanceof Error?t.message:String(t)})}});export{Lt as encode};
