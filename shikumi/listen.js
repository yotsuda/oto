// 音のページ（Hatsuzuri、DESIGN §14）。譜例の音符の並び（拍）を、ピアノの音のサンプル（piano.js の PIANO）で鳴らす。
(() => {
  "use strict";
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

  // 拍と秒の換算（はじめの拍を 0 秒とする）。tempos は [拍, その拍からの速さ] の並び、speed は「ゆっくり」「はやく」の倍率。
  function clockOf(tempos, speed) {
    let time = 0;
    const parts = tempos.map(([beat, bpm], i) => {
      if (i > 0) time += (beat - tempos[i - 1][0]) * 60 / (tempos[i - 1][1] * speed);
      return { beat, time, seconds: 60 / (bpm * speed) };
    });
    const part = (key, value) => parts.filter(p => p[key] <= value).pop() ?? parts[0];
    return {
      time: beat => { const p = part("beat", beat); return p.time + (beat - p.beat) * p.seconds; },
      beat: time => { const p = part("time", time); return p.beat + (time - p.time) / p.seconds; },
    };
  }

  // elapsed は、もう鳴り始めている音の、鳴ってからの秒数。サンプルのその先から鳴らすので、打ち直して聞こえない。
  function note(out, at, seconds, pitch, volume, elapsed) {
    const near = samples.reduce((a, b) => Math.abs(b.pitch - pitch) < Math.abs(a.pitch - pitch) ? b : a);
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = near.buffer;
    source.playbackRate.value = 2 ** ((pitch - near.pitch) / 12);
    if (elapsed > 0) {
      gain.gain.setValueAtTime(0.001, at);
      gain.gain.linearRampToValueAtTime(volume, at + Math.min(0.03, seconds / 2));
    }
    else gain.gain.setValueAtTime(volume, at);
    gain.gain.setValueAtTime(volume, at + seconds);
    gain.gain.exponentialRampToValueAtTime(0.001, at + seconds + 0.25);
    source.connect(gain).connect(out);
    source.start(at, elapsed * source.playbackRate.value);
    source.stop(at + seconds + 0.3);
  }

  // 鳴らしている音を、時刻 at で消す。
  function silence(out, at) {
    out.gain.setTargetAtTime(0, at, 0.02);
    setTimeout(() => out.disconnect(), 300);
  }

  function stop() {
    if (!playing) return;
    const { out, button, marks, frame } = playing;
    cancelAnimationFrame(frame);
    silence(out, ctx.currentTime);
    marks.forEach(m => m.classList.remove("on"));
    button.textContent = "聞く";
    button.classList.remove("on");
    playing = null;
  }

  // 時刻 from から先の音を並べる。ほかの速さで鳴っていれば（before はその換算）、鳴りかけの音も途中から続ける。
  function schedule(from, before) {
    const { figure, data, position } = playing;
    const speed = figure.querySelector(".speed");
    const clock = playing.clock = clockOf(data.tempos, speed.checked ? Number(speed.value) : 1);
    const start = playing.start = from - clock.time(position);
    const out = playing.out = ctx.createGain(), chords = playing.chords = ctx.createGain();
    out.gain.value = 0.7;
    out.connect(ctx.destination);
    // コードはいつも並べておき、チェックでは音量だけを変える。
    chords.gain.value = figure.querySelector(".chords")?.checked ? 1 : 0;
    chords.connect(out);
    const add = (to, notes, volume) => {
      for (const [at, beats, pitch, velocity] of notes) {
        const first = Math.max(at, position), seconds = clock.time(at + beats * 0.97) - clock.time(first);
        const elapsed = before && first > at ? before.time(first) - before.time(at) : 0;
        if (seconds > 0) note(to, start + clock.time(first), seconds, pitch, velocity / 127 * volume, elapsed);
      }
    };
    add(out, data.notes, 1);
    add(chords, data.chords, 0.6);
  }

  // 速さを替える: 今の拍の所から、新しい速さで続ける。
  function retime() {
    const { out, start, clock } = playing, from = ctx.currentTime + 0.05;
    playing.position = clock.beat(from - start);
    schedule(from, clock);
    silence(out, from);
  }

  async function play(figure, data, marks, button) {
    stop();
    // 用意を待つ間にほかのボタンが押されたら、あとのほうだけを鳴らす。
    const token = play.token = {};
    await ready();
    if (play.token !== token) return;
    playing = { figure, data, marks, button, position: 0, frame: 0 };
    schedule(ctx.currentTime + 0.1);
    button.textContent = "止める";
    button.classList.add("on");
    const late = ctx.outputLatency || 0;
    const tick = () => {
      const { start, clock } = playing, seconds = ctx.currentTime - late - start, now = clock.beat(seconds);
      data.marks.forEach(([at, beats], i) => marks[i].classList.toggle("on", now >= at && now < at + beats));
      if (seconds > clock.time(data.beats) + 0.3) stop();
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
    // 鳴っている間に替えても、今の所から続ける。
    figure.querySelector(".speed").addEventListener("change", () => { if (playing?.button === button) retime(); });
    figure.querySelector(".chords")?.addEventListener("change", e => {
      if (playing?.button === button) playing.chords.gain.setTargetAtTime(e.target.checked ? 1 : 0, ctx.currentTime, 0.03);
    });
  }
})();
