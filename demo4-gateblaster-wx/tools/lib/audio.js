'use strict';
const RATE = 44100;
function tone (sec, fn) { const a = new Float32Array(Math.round(sec * RATE)); for (let i = 0; i < a.length; i++) { a[i] = Math.max(-1, Math.min(1, fn(i / RATE))); } return a; }
const sq = (x) => (x % 1 < 0.5 ? 1 : -1), tri = (x) => Math.abs((x % 1) * 4 - 2) - 1;
const BASS = [55, 55, 65.4, 49], LEAD = [220, 261.6, 329.6, 261.6, 392, 329.6, 261.6, 196];
const SOUNDS = {
    bgm: tone(16, (t) => { const b = Math.floor(t * 2), e = 1 - (t * 4) % 1, k = (t * 2) % 1; return 0.25 * tri(t * BASS[(b >> 2) % 4]) + 0.1 * sq(t * LEAD[Math.floor(t * 4) % 8]) * e + 0.35 * Math.sin(60 * Math.exp(-k * 12)) * Math.exp(-k * 9) + 0.04 * (Math.random() * 2 - 1) * (1 - k); }),
    shoot: tone(0.12, (t) => 0.25 * sq(t * (900 - 4000 * t)) * (1 - t / 0.12)),
    boom: tone(0.45, (t) => 0.6 * (Math.random() * 2 - 1) * Math.exp(-t * 9)),
    gate: tone(0.5, (t) => 0.35 * tri(t * [523, 659, 784, 1046][Math.min(3, Math.floor(t * 10))]) * (1 - t / 0.5)),
};
function wavStereo (pcm) {
    const b = Buffer.alloc(44 + pcm.length * 4);
    b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
    b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length * 4, 40);
    pcm.forEach((v, i) => { const s = Math.round(v * 32767); b.writeInt16LE(s, 44 + i * 4); b.writeInt16LE(s, 46 + i * 4); });
    return b;
}
async function mp3Mono (pcm, kbps) {
    const { Mp3Encoder } = await import('@breezystack/lamejs');
    const half = new Int16Array(pcm.length >> 1); // 22.05 kHz mono is plenty for phone speakers
    for (let i = 0; i < half.length; i++) { half[i] = (pcm[i * 2] + pcm[i * 2 + 1]) * 0.5 * 32767; }
    const enc = new Mp3Encoder(1, RATE / 2, kbps), out = [];
    for (let i = 0; i < half.length; i += 1152) { out.push(Buffer.from(enc.encodeBuffer(half.subarray(i, i + 1152)))); }
    out.push(Buffer.from(enc.flush()));
    return Buffer.concat(out);
}
module.exports = { SOUNDS, wavStereo, mp3Mono };
