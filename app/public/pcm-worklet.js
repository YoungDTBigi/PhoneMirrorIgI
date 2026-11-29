// Odtwarzacz PCM z płynną synchronizacją.
// Zamiast „przeskakiwać” (co było słychać jako szarpnięcia), lekko przyspiesza albo zwalnia
// odtwarzanie (maks. ±0,8% — niesłyszalne), żeby bufor trzymał się ~120 ms.
// Dopiero przy dużym zatorze (> 0,7 s, np. po długim przycięciu Wi‑Fi) pomija nadmiar od razu.
class PCMPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = sampleRate * 4;
    this.L = new Float32Array(this.size); this.R = new Float32Array(this.size);
    this.w = 0;          // pozycja zapisu
    this.r = 0;          // pozycja odczytu (całkowita)
    this.frac = 0;       // część ułamkowa odczytu
    this.count = 0;      // próbki w buforze
    this.started = false;
    this.minTarget = Math.round(sampleRate * 0.10);   // bufor dopasowuje się do jakości Wi‑Fi:
    this.maxTarget = Math.round(sampleRate * 0.35);   // rośnie po „dziurze”, powoli maleje, gdy jest stabilnie
    this.target = Math.round(sampleRate * 0.12);
    this.hard = Math.round(sampleRate * 0.7);
    this.avg = this.target;                 // wygładzony poziom bufora
    this.gainRamp = 0;                      // łagodne wejście po przerwie (bez trzasków)
    this.port.onmessage = e => {
      const d = e.data;
      if (d === 'flush') { this.count = 0; this.r = this.w; this.frac = 0; this.started = false; return; }
      const n = d.length >> 1;
      for (let i = 0; i < n; i++) {
        this.L[this.w] = d[2 * i]; this.R[this.w] = d[2 * i + 1];
        this.w = (this.w + 1) % this.size;
      }
      this.count = Math.min(this.count + n, this.size - 2);
      if (this.count > this.hard) {         // ogromny zator → wróć na żywo
        const drop = this.count - this.target;
        this.r = (this.r + drop) % this.size; this.count -= drop; this.avg = this.target;
      }
    };
  }
  process(_inputs, outputs) {
    const out = outputs[0], L = out[0], R = out[1] || out[0], n = L.length;
    if (!this.started) {
      if (this.count >= this.target) { this.started = true; this.gainRamp = 0; }
      else { L.fill(0); R.fill(0); return true; }
    }
    this.avg += (this.count - this.avg) * 0.02;
    if (this.target > this.minTarget) this.target -= n / 500;         // ok. −2 ms na sekundę stabilnej pracy
    let ratio = 1 + (this.avg - this.target) / sampleRate * 0.04;   // 100 ms nadmiaru → +0,4%
    if (ratio > 1.008) ratio = 1.008; else if (ratio < 0.992) ratio = 0.992;

    for (let i = 0; i < n; i++) {
      if (this.count < 2) {                 // pusto – cisza i czekamy na zapas
        for (let j = i; j < n; j++) { L[j] = 0; R[j] = 0; }
        this.started = false;
        this.target = Math.min(this.maxTarget, Math.round(this.target * 1.4));
        break;
      }
      const i0 = this.r, i1 = (this.r + 1) % this.size, f = this.frac;
      const g = this.gainRamp < 1 ? (this.gainRamp += 1 / 256) : 1;
      L[i] = (this.L[i0] + (this.L[i1] - this.L[i0]) * f) * g;
      R[i] = (this.R[i0] + (this.R[i1] - this.R[i0]) * f) * g;
      this.frac += ratio;
      const step = this.frac | 0;
      if (step) { this.frac -= step; this.r = (this.r + step) % this.size; this.count -= step; }
    }
    return true;
  }
}
registerProcessor('pcm', PCMPlayer);
