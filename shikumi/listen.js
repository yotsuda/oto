// 音のページ（Hatsuzuri、DESIGN §14）。譜例の音符の並び（拍）を、ピアノの音のサンプル（piano.js の PIANO）で鳴らす。
(() => {
  "use strict";
  const SLOW = 0.55;
  let ctx = null, samples = null, playing = null;

  // 端末は、押されるまで音を出させない。最初に押したときに用意する。
  async function ready() {
    if (!ctx) {
      // iPhone の消音スイッチが入っていても鳴らす（対応する Safari だけ）。
      if (navigator.audioSession) navigator.audioSession.type = "playback";
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (ctx.state !== "running") await ctx.resume();
    if (!samples) {
      samples = await Promise.all(Object.entries(PIANO).map(async ([pitch, base64]) => {
        const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
        return { pitch: Number(pitch), buffer: await ctx.decodeAudioData(bytes.buffer) };
      }));
    }
  }

  function note(out, at, seconds, pitch, volume) {
    const near = samples.reduce((a, b) => Math.abs(b.pitch - pitch) < Math.abs(a.pitch - pitch) ? b : a);
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = near.buffer;
    source.playbackRate.value = 2 ** ((pitch - near.pitch) / 12);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.setValueAtTime(volume, at + seconds);
    gain.gain.exponentialRampToValueAtTime(0.001, at + seconds + 0.25);
    source.connect(gain).connect(out);
    source.start(at);
    source.stop(at + seconds + 0.3);
  }

  function stop() {
    if (!playing) return;
    const { out, button, marks, frame } = playing;
    cancelAnimationFrame(frame);
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    setTimeout(() => out.disconnect(), 200);
    marks.forEach(m => m.classList.remove("on"));
    button.textContent = "聞く";
    button.classList.remove("on");
    playing = null;
  }

  async function play(figure, data, marks, button) {
    stop();
    // 用意を待つ間にほかのボタンが押されたら、あとのほうだけを鳴らす。
    const token = play.token = {};
    await ready();
    if (play.token !== token) return;
    const slow = figure.querySelector(".slow").checked;
    const withChords = figure.querySelector(".chords")?.checked;
    const beat = 60 / (data.bpm * (slow ? SLOW : 1));
    const start = ctx.currentTime + 0.1;
    const out = ctx.createGain();
    out.gain.value = 0.7;
    out.connect(ctx.destination);
    for (const [at, beats, pitch, velocity] of data.notes) note(out, start + at * beat, beats * beat * 0.97, pitch, velocity / 127);
    if (withChords) for (const [at, beats, pitch, velocity] of data.chords) note(out, start + at * beat, beats * beat * 0.97, pitch, velocity / 127 * 0.6);
    button.textContent = "止める";
    button.classList.add("on");
    playing = { out, button, marks, frame: 0 };
    const late = ctx.outputLatency || 0;
    const tick = () => {
      const now = (ctx.currentTime - late - start) / beat;
      data.marks.forEach(([at, beats], i) => marks[i].classList.toggle("on", now >= at && now < at + beats));
      if (now > data.beats + 0.3 / beat) stop();
      else playing.frame = requestAnimationFrame(tick);
    };
    tick();
  }

  for (const figure of document.querySelectorAll("figure")) {
    const data = JSON.parse(figure.querySelector("script").textContent);
    const svg = figure.querySelector("svg");
    const marks = data.marks.map(([, , left, top, right, bottom]) => {
      const e = document.createElementNS("http://www.w3.org/2000/svg", "ellipse");
      e.setAttribute("cx", (left + right) / 2);
      e.setAttribute("cy", (top + bottom) / 2);
      e.setAttribute("rx", (right - left) / 2 + 0.55);
      e.setAttribute("ry", (bottom - top) / 2 + 0.55);
      e.setAttribute("class", "mark");
      svg.append(e);
      return e;
    });
    const button = figure.querySelector(".play");
    button.addEventListener("click", () => {
      if (playing?.button === button) { play.token = null; stop(); }
      else play(figure, data, marks, button);
    });
    // 鳴っている間に速さやコードを替えたら、はじめから鳴らし直す。
    figure.querySelectorAll("input").forEach(i => i.addEventListener("change", () => {
      if (playing?.button === button) play(figure, data, marks, button);
    }));
  }
})();
