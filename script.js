/* ============================================================================
   THE LAST ROOM - script.js
   A complete, offline, browser-playable psychological horror story.
   Plain JavaScript, no modules, no fetch, no external assets, no backend.
   Systems: state, scene manager, dialogue/choices, clues, puzzles, audio,
   save/load, endings, UI.
   ========================================================================== */
(function () {
  "use strict";

  /* ==========================================================================
     1. CONSTANTS AND DATA
     ======================================================================== */

  var SAVE_KEY = "the_last_room_save_v1";
  var ENDINGS_KEY = "the_last_room_endings_v1";
  var SETTINGS_KEY = "the_last_room_settings_v1";
  var DRAWER_CODE = "1947";

  var CLUES = {
    note: {
      title: "The Note",
      detail: "It is in your hand. \"You have been here before.\" and \"Whatever happens, do not open the last room.\""
    },
    clock: {
      title: "The Bedroom Clock",
      detail: "Stopped at 2:13. The second hand rests on the twelve, as if it is waiting."
    },
    clock_moved: {
      title: "The Clock Moves",
      detail: "It reads 2:14 now. It did not tick. It simply moved."
    },
    phone: {
      title: "The One Ring",
      detail: "The telephone rang exactly once, then the house went quiet again."
    },
    phone_digit: {
      title: "A Stuck Dial",
      detail: "The rotary dial is stuck on the number 9."
    },
    mirror: {
      title: "The Hallway Mirror",
      detail: "Your reflection settles a half-second after you do."
    },
    painting: {
      title: "Four Figures",
      detail: "A painting of four figures at a table, signed in the corner with only the number 4."
    },
    calendar: {
      title: "A Circled Day",
      detail: "The first day of the month is circled in red on an old calendar that has not been turned."
    },
    notebook: {
      title: "Seven Summers",
      detail: "The last entry is seven summers old. In fading pencil: kitchen, hallway, living room, study."
    },
    footsteps: {
      title: "Footsteps Above",
      detail: "Measured, unhurried steps cross a second floor that does not exist."
    },
    photo_changed: {
      title: "The Changed Photograph",
      detail: "The father is gone. The three who remain have turned toward the camera."
    },
    photo_213: {
      title: "The Last Photograph",
      detail: "In the last photograph the clock reads 2:13, and the last room stands open."
    },
    basement_key: {
      title: "The Basement Key",
      detail: "A small brass key found in the study drawer."
    },
    last_room_key: {
      title: "The Last Key",
      detail: "An iron key, from a compartment behind the photographs."
    }
  };

  var DIGIT_CLUES = { calendar: "1", phone_digit: "9", painting: "4", notebook: "7" };
  var DIGIT_ORDER = ["calendar", "phone_digit", "painting", "notebook"];
  var DIGIT_HINT_LOC = {
    calendar: "the kitchen calendar",
    phone_digit: "the hallway telephone",
    painting: "the living room painting",
    notebook: "the study notebook"
  };

  var ENDINGS = {
    escape: {
      name: "Escape",
      kicker: "Ending one",
      tagline: "Some doors stay shut.",
      body: "You walk out into a night that has no 2:13. The house grows small behind you, a dark shape with one lit window. You do not look back. Whatever was in the last room stays there. You are not sure if that is freedom or forgetting.",
      desc: "You left before the last room opened."
    },
    house: {
      name: "The House",
      kicker: "Ending two",
      tagline: "The house keeps its keeper.",
      body: "You take the key and stay. The house settles around you like a coat that fits. You keep the lamps trimmed, the note folded, the clock at 2:13. Years pass in rooms that do not change. One morning a stranger wakes in the bedroom, and you leave the note in your own hand, and shut the last room, and begin again.",
      desc: "You stayed to keep the rooms, and the house kept you."
    },
    memory: {
      name: "The Memory",
      kicker: "Ending three",
      tagline: "You become what the house remembers.",
      body: "You sit in the chair and remember everything at once: the porch, the four of them, the birthday, the door left open. You become a place in the house where the past lives. The next visitor finds the chair warm, and a photograph of a family that was never yours.",
      desc: "You sat in the chair and remembered everything."
    },
    last_room: {
      name: "The Last Room",
      kicker: "Ending four",
      tagline: "The room was never empty.",
      body: "You step inside and close the door behind you. There is no last room anymore - only you, and the dark that knows your name. You were always what the house kept at the end of the hallway. Now you are home.",
      desc: "You stepped inside and closed the door behind you."
    },
    true_213: {
      name: "2:13",
      kicker: "True ending",
      tagline: "The clock moves. Time resumes.",
      body: "You set the clock to 2:13 and wait. The second hand does not move. Then, at last, it does. It is 2:14. The house exhales. The loop is broken. You step through the front door into a dawn that has not been allowed to come for a very long time. Behind you, the last room is just a room. You leave the key on the porch.",
      desc: "You set the clock to 2:13 and waited for it to move."
    }
  };

  var ART = {
    bedroom: [
      { c: "wall" }, { c: "wall-paper" }, { c: "baseboard" }, { c: "floor" },
      { c: "window", l: "back" }, { c: "moonbeam", l: "back" }, { c: "rug", l: "back" },
      { c: "nightstand", l: "mid" }, { c: "bed", l: "mid" }, { c: "pillow", l: "mid" },
      { c: "blanket", l: "mid" }, { c: "lamp", l: "mid" }, { c: "lamp-shade", l: "mid" },
      { c: "lamp-glow", l: "mid" }, { c: "door-panel", l: "front" }
    ],
    hallway: [
      { c: "wall" }, { c: "baseboard" }, { c: "floor-hall" },
      { c: "hall-arch", l: "back" }, { c: "hall-light", l: "back" }, { c: "stairs", l: "back" },
      { c: "door-panel door-left", l: "mid" }, { c: "door-panel door-right", l: "mid" }
    ],
    living: [
      { c: "wall" }, { c: "wall-paper" }, { c: "baseboard" }, { c: "floor" },
      { c: "window", l: "back" }, { c: "rug", l: "back" }, { c: "sofa-back", l: "back" },
      { c: "sofa", l: "mid" }, { c: "table", l: "mid" }, { c: "painting-frame", l: "mid" },
      { c: "lamp", l: "mid" }, { c: "lamp-shade", l: "mid" }, { c: "lamp-glow", l: "mid" }
    ],
    kitchen: [
      { c: "wall" }, { c: "wall-paper" }, { c: "baseboard" },
      { c: "window", l: "back" }, { c: "counter", l: "mid" },
      { c: "table", l: "mid" }, { c: "chair", l: "mid" }, { c: "calendar-frame", l: "mid" },
      { c: "lamp", l: "mid" }, { c: "lamp-shade", l: "mid" }, { c: "lamp-glow", l: "mid" }
    ],
    study: [
      { c: "wall" }, { c: "wall-paper" }, { c: "baseboard" }, { c: "floor" },
      { c: "window", l: "back" }, { c: "bookshelf", l: "back" }, { c: "photo-wall", l: "back" },
      { c: "desk", l: "mid" }, { c: "desk-drawer", l: "mid" },
      { c: "lamp", l: "mid" }, { c: "lamp-shade", l: "mid" }, { c: "lamp-glow", l: "mid" }
    ],
    basement: [
      { c: "wall" }, { c: "basement-stairs", l: "back" }, { c: "basement-glow", l: "back" },
      { c: "bulb", l: "mid" }, { c: "basement-dark", l: "front" }
    ],
    final: [
      { c: "wall" }, { c: "empty-floor" }, { c: "moonbeam", l: "back" },
      { c: "empty-chair", l: "mid" }
    ]
  };

  var LOCATIONS = {
    bedroom: { id: "bedroom", name: "Bedroom", sub: "2:13 AM", objects: ["note", "clock", "photograph", "door_hall"] },
    hallway: { id: "hallway", name: "Hallway", sub: "The long dark", objects: ["door_living", "door_spare", "door_basement", "stairs", "telephone", "mirror", "front_door"] },
    living: { id: "living", name: "Living Room", sub: "A dying lamp", objects: ["painting", "door_kitchen", "door_study", "lamp_living"] },
    kitchen: { id: "kitchen", name: "Kitchen", sub: "Cold grease and dust", objects: ["calendar", "back_door"] },
    study: { id: "study", name: "Study", sub: "Dust that does not move", objects: ["notebook", "drawer", "photo_wall", "door_living_back"] },
    basement: { id: "basement", name: "Basement", sub: "The weight below", objects: ["steps_basement", "last_door"] },
    final: { id: "final", name: "The Last Room", sub: "2:13 AM", objects: [] }
  };

  /* ==========================================================================
     2. GAME STATE
     ======================================================================== */

  var S = null;

  function freshState() {
    return {
      scene: "bedroom",
      started: false,
      clues: [],
      choices: [],
      inventory: [],
      visited: [],
      solved: { drawer: false, photo: false },
      events: {},
      state: { trust: 30, curiosity: 25, fear: 20, memory: 10 },
      photoSeen: false,
      drawerAttempts: 0,
      photoAttempts: 0
    };
  }

  var settings = loadSettings();
  var endingsUnlocked = loadEndings();

  function addClue(id) {
    if (!S || S.clues.indexOf(id) !== -1) return;
    S.clues.push(id);
    AudioManager.play("discovery");
    saveGame();
    renderClueCount();
  }

  function addChoice(id) {
    if (!S) return;
    if (S.choices.indexOf(id) === -1) S.choices.push(id);
    saveGame();
  }

  function addInventory(id) {
    if (!S || S.inventory.indexOf(id) !== -1) return;
    S.inventory.push(id);
    saveGame();
  }

  function setEvent(id) {
    if (!S) return;
    S.events[id] = true;
    saveGame();
  }

  function adjustState(key, delta) {
    if (!S) return;
    S.state[key] = Math.max(0, Math.min(100, S.state[key] + delta));
    saveGame();
  }

  function hasClue(id) { return S && S.clues.indexOf(id) !== -1; }
  function hasChoice(id) { return S && S.choices.indexOf(id) !== -1; }
  function hasItem(id) { return S && S.inventory.indexOf(id) !== -1; }

  /* ==========================================================================
     3. AUDIO MANAGER (optional files, safe to be missing)
     ======================================================================== */

  var AudioManager = {
    ctx: null,
    master: null,
    buses: null,
    volume: 0.7,
    muted: false,
    currentRoom: "bedroom",
    ambienceTimer: null,
    musicTimer: null,
    voiceAudio: null,
    voiceDefs: {
      "You wake at 2:13 AM.": "assets/audio/efb235c0-8b7f-4299-a595-221351c669f4_tts_you_wake_at_2_13_am__1786569331579.mp3",
      "The photograph has changed.": "assets/audio/efb235c0-8b7f-4299-a595-221351c669f4_tts_the_photograph_has_changed__1786569331711.mp3",
      "The photographs fall into order: 1947, 1951, 1963, then the last.": "assets/audio/efb235c0-8b7f-4299-a595-221351c669f4_tts_the_photographs_fall_into_orde__1786569334137.mp3",
      "You open the last room.": "assets/audio/efb235c0-8b7f-4299-a595-221351c669f4_tts_you_open_the_last_room__1786569331508.mp3"
    },
    ensure: function () {
      if (this.ctx) {
        if (this.ctx.state === "suspended") this.ctx.resume().catch(function (e) { if (window.console) console.error("AudioManager: context resume failed:", e); });
        return true;
      }
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      try {
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.buses = {
          music: this.ctx.createGain(),
          voice: this.ctx.createGain(),
          sfx: this.ctx.createGain(),
          ambience: this.ctx.createGain()
        };
        this.buses.music.connect(this.master);
        this.buses.voice.connect(this.master);
        this.buses.sfx.connect(this.master);
        this.buses.ambience.connect(this.master);
        this.master.connect(this.ctx.destination);
        this.applyMix();
        if (this.ctx.state === "suspended") this.ctx.resume().catch(function (e) { if (window.console) console.error("AudioManager: context resume failed:", e); });
        return true;
      } catch (e) {
        if (window.console) console.error("AudioManager: failed to create AudioContext:", e);
        this.ctx = null;
        return false;
      }
    },
    applyMix: function () {
      if (!this.ctx || !this.master || !this.buses) return;
      var now = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, now, 0.04);
      this.buses.music.gain.setTargetAtTime(0.16, now, 0.08);
      this.buses.voice.gain.setTargetAtTime(0.92, now, 0.04);
      this.buses.sfx.gain.setTargetAtTime(0.42, now, 0.04);
      this.buses.ambience.gain.setTargetAtTime(0.28, now, 0.12);
    },
    unlock: function () {
      if (!this.ensure()) return;
      this.startMusic();
      this.startAmbience(this.currentRoom);
      this.play("ui");
    },
    setVolume: function (v) {
      this.volume = Math.max(0, Math.min(1, Number(v) || 0));
      this.applyMix();
    },
    setMuted: function (m) {
      this.muted = !!m;
      this.applyMix();
      if (this.muted) this.stopVoice();
      else if (typeof gameStarted !== "undefined" && gameStarted) this.unlock();
    },
    tone: function (freq, duration, type, gain, bus) {
      if (this.muted || !this.ensure()) return;
      var osc = this.ctx.createOscillator();
      var amp = this.ctx.createGain();
      var now = this.ctx.currentTime;
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, now);
      amp.gain.setValueAtTime(0.0001, now);
      amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain || 0.05), now + 0.015);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.04, duration || 0.15));
      osc.connect(amp);
      amp.connect(this.buses[bus || "sfx"]);
      osc.start(now);
      osc.stop(now + Math.max(0.06, duration || 0.15) + 0.03);
    },
    noise: function (duration, gain, bus) {
      if (this.muted || !this.ensure()) return;
      var length = Math.max(1, Math.floor(this.ctx.sampleRate * (duration || 0.2)));
      var buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      var data = buffer.getChannelData(0);
      for (var i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      var source = this.ctx.createBufferSource();
      var amp = this.ctx.createGain();
      var now = this.ctx.currentTime;
      amp.gain.setValueAtTime(Math.max(0.0001, gain || 0.03), now);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + (duration || 0.2));
      source.buffer = buffer;
      source.connect(amp);
      amp.connect(this.buses[bus || "sfx"]);
      source.start(now);
    },
    play: function (name) {
      if (this.muted) return;
      if (name === "ambience") { this.startAmbience(this.currentRoom); return; }
      if (name === "door") { this.tone(92, 0.35, "triangle", 0.18, "sfx"); this.tone(47, 0.5, "sine", 0.12, "sfx"); return; }
      if (name === "locked") { this.tone(120, 0.08, "square", 0.08, "sfx"); this.tone(74, 0.2, "triangle", 0.09, "sfx"); return; }
      if (name === "clock") { this.tone(920, 0.05, "sine", 0.08, "sfx"); return; }
      if (name === "telephone") { this.tone(520, 0.18, "sine", 0.16, "sfx"); setTimeout(function () { AudioManager.tone(430, 0.22, "sine", 0.13, "sfx"); }, 240); return; }
      if (name === "whisper") { this.noise(0.7, 0.04, "voice"); this.tone(180, 0.7, "sine", 0.025, "voice"); return; }
      if (name === "footsteps") { this.tone(72, 0.1, "triangle", 0.07, "sfx"); setTimeout(function () { AudioManager.tone(64, 0.1, "triangle", 0.06, "sfx"); }, 130); return; }
      if (name === "discovery" || name === "puzzle") { this.tone(320, 0.12, "sine", 0.08, "sfx"); setTimeout(function () { AudioManager.tone(480, 0.18, "sine", 0.07, "sfx"); }, 100); return; }
      if (name === "ui") { this.tone(680, 0.06, "sine", 0.04, "sfx"); return; }
      if (name === "tension") { this.tone(38, 1.5, "sine", 0.08, "ambience"); return; }
      this.tone(180, 0.1, "sine", 0.04, "sfx");
    },
    startAmbience: function (room) {
      this.currentRoom = room || this.currentRoom;
      if (!this.ensure() || this.muted) return;
      if (this.ambienceTimer) clearInterval(this.ambienceTimer);
      var self = this;
      var interval = this.currentRoom === "basement" || this.currentRoom === "final" ? 4200 : 6800;
      this.ambienceTimer = setInterval(function () {
        if (!self.muted) {
          self.noise(self.currentRoom === "basement" ? 0.9 : 0.55, self.currentRoom === "final" ? 0.045 : 0.025, "ambience");
          if (Math.random() > 0.68) self.tone(self.currentRoom === "basement" ? 55 : 78, 0.65, "sine", 0.025, "ambience");
        }
      }, interval);
    },
    startMusic: function () {
      if (!this.ensure() || this.muted || this.musicTimer) return;
      var self = this;
      var step = 0;
      var notes = [146.83, 174.61, 130.81, 196.0];
      this.musicTimer = setInterval(function () {
        if (!self.muted) self.tone(notes[step++ % notes.length], 2.6, "sine", 0.018, "music");
      }, 2600);
    },
    speak: function (text) {
      if (this.muted || !text || !this.voiceDefs[text]) return;
      this.stopVoice();
      try {
        this.voiceAudio = new Audio(this.voiceDefs[text]);
        this.voiceAudio.preload = "auto";
        this.voiceAudio.volume = Math.max(0, Math.min(1, this.volume * 0.9));
        this.voiceAudio.onerror = function () {
          if (window.console) console.error("AudioManager: voice file failed to load:", this.src, this.error);
        };
        var p = this.voiceAudio.play();
        if (p && p.catch) p.catch(function (e) { if (window.console) console.error("AudioManager: voice playback failed:", e); });
      } catch (e) { if (window.console) console.error("AudioManager: speak() failed:", e); this.voiceAudio = null; }
    },
    stopVoice: function () {
      if (this.voiceAudio) { try { this.voiceAudio.pause(); this.voiceAudio.currentTime = 0; } catch (e) {} }
      this.voiceAudio = null;
    },
    stop: function (name) {
      if (name === "ambience" && this.ambienceTimer) { clearInterval(this.ambienceTimer); this.ambienceTimer = null; }
      if (name === "music" && this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
    },
    silence: function () { this.stop("ambience"); this.stopVoice(); }
  };
  window.LastRoomAudio = AudioManager;

  /* ==========================================================================
     4. SAVE / LOAD
     ======================================================================== */

  function saveGame() {
    if (!S) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {}
  }

  function loadGame() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      return data;
    } catch (e) {
      return null;
    }
  }

  function saveEndings() {
    try { localStorage.setItem(ENDINGS_KEY, JSON.stringify(endingsUnlocked)); } catch (e) {}
  }

  function loadEndings() {
    try {
      var raw = localStorage.getItem(ENDINGS_KEY);
      if (!raw) return {};
      return JSON.parse(raw) || {};
    } catch (e) {
      return {};
    }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
  }

  function loadSettings() {
    try {
      var raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { volume: 70, muted: false, reducedMotion: false };
      var d = JSON.parse(raw) || {};
      return {
        volume: typeof d.volume === "number" ? d.volume : 70,
        muted: !!d.muted,
        reducedMotion: !!d.reducedMotion
      };
    } catch (e) {
      return { volume: 70, muted: false, reducedMotion: false };
    }
  }

  function clearProgress() {
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
  }

  function clearAllProgress() {
    clearProgress();
    try { localStorage.removeItem(ENDINGS_KEY); } catch (e) {}
    endingsUnlocked = {};
  }

  /* ==========================================================================
     5. DOM HELPERS AND UI REFS
     ======================================================================== */

  function el(id) { return document.getElementById(id); }

  function show(node) { if (node) node.hidden = false; }
  function hide(node) { if (node) node.hidden = true; }

  function setScreen(name) {
    var screens = ["title-screen", "game-screen", "ending-screen"];
    screens.forEach(function (id) {
      var node = el(id);
      if (id === name) { node.classList.add("is-active"); show(node); }
      else { node.classList.remove("is-active"); hide(node); }
    });
  }

  /* ==========================================================================
     6. SCENE MANAGER
     ======================================================================== */

  var currentHotspots = [];
  var hotspotIndex = 0;

  function isUnlocked(locId) {
    switch (locId) {
      case "bedroom": return true;
      case "hallway": return true;
      case "living": case "kitchen": case "study": return S.visited.indexOf("hallway") !== -1;
      case "basement": return hasItem("basement_key");
      default: return false;
    }
  }

  function renderRail(currentLoc) {
    var rail = el("rail");
    rail.innerHTML = "";
    var order = ["bedroom", "hallway", "living", "kitchen", "study", "basement"];
    order.forEach(function (locId) {
      var loc = LOCATIONS[locId];
      var btn = document.createElement("button");
      btn.className = "rail-btn";
      btn.type = "button";
      btn.textContent = loc.name;
      btn.dataset.loc = locId;
      if (locId === currentLoc) btn.classList.add("is-current");
      if (!isUnlocked(locId)) {
        btn.classList.add("is-locked");
        btn.textContent = loc.name + " (locked)";
        btn.disabled = true;
      }
      btn.addEventListener("click", function () { goTo(locId); });
      rail.appendChild(btn);
    });
  }

  function renderScene(locId) {
    var scene = el("scene");
    var loc = LOCATIONS[locId];
    scene.classList.remove("visible");
    scene.innerHTML = "";

    var art = document.createElement("div");
    art.className = "scene-art room room-" + locId;
    art.id = "scene-art";

    (ART[locId] || []).forEach(function (d) {
      var node = document.createElement("div");
      node.className = "art " + d.c;
      if (d.l) node.classList.add("layer", "layer-" + d.l);
      art.appendChild(node);
    });

    (loc.objects || []).forEach(function (objId) {
      var o = OBJECTS[objId];
      if (!o) return;
      var b = document.createElement("button");
      b.className = "hotspot";
      b.type = "button";
      b.dataset.obj = objId;
      b.style.left = o.x + "%";
      b.style.top = o.y + "%";
      b.style.width = o.w + "%";
      b.style.height = o.h + "%";
      b.setAttribute("aria-label", o.label);
      var label = document.createElement("span");
      label.className = "hotspot-label";
      label.textContent = o.label;
      b.appendChild(label);
      b.addEventListener("click", function () { onHotspotClick(b); });
      art.appendChild(b);
    });

    scene.appendChild(art);

    el("hud-location").textContent = loc.name;
    el("hud-sub").textContent = loc.sub || "";

    renderRail(locId);

    window.requestAnimationFrame(function () { scene.classList.add("visible"); });

    currentHotspots = scene.querySelectorAll(".hotspot");
    hotspotIndex = 0;
    updatePrompt();

    window.LastRoomBridge._notifyRoomChange(locId);
  }

  function updatePrompt() {
    var prompt = el("interact-prompt");
    var text = el("interact-text");
    var key = el("interact-key");
    if (!currentHotspots.length) { hide(prompt); return; }
    var h = currentHotspots[hotspotIndex];
    var o = OBJECTS[h.dataset.obj];
    text.textContent = o ? o.prompt : "Look";
    key.textContent = isTouch() ? "Tap" : "Enter";
    show(prompt);
  }

  function setActiveHotspot(index) {
    if (!currentHotspots.length) return;
    hotspotIndex = (index + currentHotspots.length) % currentHotspots.length;
    currentHotspots.forEach(function (h, i) {
      if (i === hotspotIndex) { h.classList.add("hotspot-active"); h.focus(); }
      else h.classList.remove("hotspot-active");
    });
    updatePrompt();
  }

  function cycleHotspot(dir) {
    setActiveHotspot(hotspotIndex + dir);
  }

  function activateHotspot() {
    if (!currentHotspots.length) return;
    var h = currentHotspots[hotspotIndex];
    onHotspotClick(h);
  }

  function onHotspotClick(hotspotBtn) {
    var id = hotspotBtn.dataset.obj;
    var o = OBJECTS[id];
    if (!o) return;
    currentHotspots.forEach(function (h, i) {
      h.classList.toggle("hotspot-active", h === hotspotBtn);
    });
    if (o.interact) o.interact();
  }

  function goTo(locId) {
    if (!isUnlocked(locId)) return;
    closeDialogue();
    closeAllPanels();
    var prev = S.scene;
    S.scene = locId;
    if (S.visited.indexOf(locId) === -1) S.visited.push(locId);
    saveGame();
    document.body.classList.remove("dim-room");
    if (locId !== "basement" && locId !== "final") AudioManager.play("door");
    renderScene(locId);
    onEnter(locId, prev);
  }

  function onEnter(locId, prev) {
    if (locId === "hallway" && !S.events.hallway_intro) {
      setEvent("hallway_intro");
      showDialogue([
        { t: "The hallway is longer than you remember. The carpet runs toward the dark like a road." }
      ]);
    } else if (locId === "living" && !S.events.living_flicker) {
      setEvent("living_flicker");
      triggerFlicker();
      showDialogue([
        { t: "A floor lamp gutters once, twice, then steadies. The room settles into a sickly amber." }
      ]);
    } else if (locId === "kitchen" && !S.events.kitchen_intro) {
      setEvent("kitchen_intro");
      showDialogue([
        { t: "The kitchen smells of cold grease and dust. A calendar on the wall is open to a month that no longer exists." }
      ]);
    } else if (locId === "study" && !S.events.study_intro) {
      setEvent("study_intro");
      showDialogue([
        { t: "The study is the quietest room in the house. Dust hangs in the lamplight and does not move." }
      ]);
    } else if (locId === "basement" && !S.events.silence) {
      AudioManager.silence();
      document.body.classList.add("dim-room");
      setEvent("silence");
      showDialogue([
        { t: "The stairs descend into a darkness with weight. A single bulb hums at the bottom." },
        { t: "The house goes quiet, as if it is holding its breath." }
      ]);
    }
  }

  function triggerFlicker() {
    var body = document.body;
    body.classList.remove("flicker-once");
    void body.offsetWidth;
    body.classList.add("flicker-once");
    window.setTimeout(function () { body.classList.remove("flicker-once"); }, 1800);
  }

  /* ==========================================================================
     7. DIALOGUE SYSTEM
     ======================================================================== */

  var dialogueActive = false;
  var dialogueQueue = [];
  var dialogueIndex = 0;
  var dialogueChoices = null;
  var dialogueAfter = null;
  var typeInterval = null;
  var fullLineText = "";
  var choicesVisible = false;

  function showDialogue(lines, opts) {
    opts = opts || {};
    dialogueActive = true;
    dialogueQueue = lines.map(function (l) {
      if (typeof l === "string") return { speaker: "", text: l };
      return { speaker: l.speaker || "", text: l.t };
    });
    dialogueIndex = 0;
    dialogueChoices = opts.choices || null;
    dialogueAfter = opts.after || null;
    choicesVisible = false;
    var card = el("dialogue-card");
    show(card);
    el("dialogue-choices").innerHTML = "";
    el("dialogue-advance").hidden = false;
    renderLine();
    if (window.LastRoomBridge) { window.LastRoomBridge._notifyDialogue(true); }
  }

  function renderLine() {
    var line = dialogueQueue[dialogueIndex];
    var speaker = el("dialogue-speaker");
    var text = el("dialogue-line");
    if (line.speaker) { speaker.textContent = line.speaker; show(speaker); }
    else { speaker.textContent = ""; hide(speaker); }

    stopTyping();
    fullLineText = line.text;
    AudioManager.speak(fullLineText);
    if (reducedMotionActive()) {
      text.innerHTML = escapeHtml(fullLineText);
      el("dialogue-advance").textContent = "Enter to continue";
    } else {
      text.innerHTML = "";
      var i = 0;
      typeInterval = window.setInterval(function () {
        i += 1;
        text.innerHTML = escapeHtml(fullLineText.slice(0, i)) + '<span class="cursor"></span>';
        if (i >= fullLineText.length) { stopTyping(); text.innerHTML = escapeHtml(fullLineText); el("dialogue-advance").textContent = "Enter to continue"; }
      }, 16);
    }
    el("dialogue-advance").textContent = reducedMotionActive() ? "Enter to continue" : "";
    el("dialogue-skip").hidden = false;
  }

  function stopTyping() {
    if (typeInterval) { window.clearInterval(typeInterval); typeInterval = null; }
  }

  function completeCurrentLine() {
    stopTyping();
    el("dialogue-line").innerHTML = escapeHtml(fullLineText);
    el("dialogue-advance").textContent = "Enter to continue";
  }

  function advanceDialogue() {
    if (typeInterval) { completeCurrentLine(); return; }
    if (choicesVisible) return;
    if (dialogueIndex < dialogueQueue.length - 1) {
      dialogueIndex += 1;
      renderLine();
      return;
    }
    if (dialogueChoices && dialogueChoices.length && !choicesVisible) {
      choicesVisible = true;
      renderChoices();
      return;
    }
    closeDialogue();
    if (dialogueAfter) { var fn = dialogueAfter; dialogueAfter = null; fn(); }
  }

  function skipDialogue() {
    if (typeInterval) completeCurrentLine();
    else advanceDialogue();
  }

  function renderChoices() {
    stopTyping();
    el("dialogue-line").innerHTML = escapeHtml(fullLineText);
    el("dialogue-advance").hidden = true;
    el("dialogue-skip").hidden = true;
    var wrap = el("dialogue-choices");
    wrap.innerHTML = "";
    dialogueChoices.forEach(function (choice, i) {
      var b = document.createElement("button");
      b.className = "choice-btn";
      b.type = "button";
      b.innerHTML = '<span class="choice-key">' + (i + 1) + "</span>" + escapeHtml(choice.label);
      b.addEventListener("click", function () { selectChoice(i); });
      wrap.appendChild(b);
    });
  }

  function selectChoice(i) {
    if (!choicesVisible || !dialogueChoices || !dialogueChoices[i]) return;
    var choice = dialogueChoices[i];
    var run = choice.run;
    closeDialogue();
    if (run) run();
  }

  function closeDialogue() {
    dialogueActive = false;
    choicesVisible = false;
    stopTyping();
    hide(el("dialogue-card"));
    dialogueQueue = [];
    dialogueChoices = null;
    if (window.LastRoomBridge) { window.LastRoomBridge._notifyDialogue(false); }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function reducedMotionActive() {
    return settings.reducedMotion || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  /* ==========================================================================
     8. OBJECTS AND INTERACTIONS
     ======================================================================== */

  var OBJECTS = {
    /* --- Bedroom --- */
    note: {
      id: "note", label: "A folded note", prompt: "Read the note",
      x: 34.5, y: 34, w: 7, h: 7,
      interact: function () {
        addClue("note");
        var lines;
        if (hasClue("clock_moved")) {
          lines = [
            { t: "\"You have been here before.\"" },
            { t: "\"Whatever happens, do not open the last room.\"" },
            { t: "The ink has not faded. It never fades. You wrote this, the last time. Or the time before." }
          ];
        } else {
          lines = [
            { t: "The note is folded once. The paper is warm, as if it has been held." },
            { t: "\"You have been here before.\"" },
            { t: "\"Whatever happens, do not open the last room.\"" },
            { t: "It is written in your own hand." }
          ];
        }
        showDialogue(lines, {
          choices: [
            { label: "Keep the note.", run: function () { addChoice("keep_note"); adjustState("trust", 5); } },
            { label: "Fold it and put it down.", run: function () { addChoice("note_down"); adjustState("fear", 5); } }
          ]
        });
      }
    },

    clock: {
      id: "clock", label: "A stopped clock", prompt: "Look at the clock",
      x: 31, y: 42, w: 7, h: 9,
      interact: function () {
        if (!hasClue("clock_moved") && S.events.phone) {
          addClue("clock_moved");
          setEvent("clock_moved");
          AudioManager.play("clock");
          showDialogue([
            { t: "The clock reads 2:14." },
            { t: "It was 2:13. You did not hear it tick. It simply moved." }
          ]);
        } else if (hasClue("clock_moved")) {
          showDialogue([
            { t: "The clock holds at 2:14 now, but it feels less like a time and more like a permission." }
          ]);
        } else {
          addClue("clock");
          showDialogue([
            { t: "The clock on the nightstand has stopped at 2:13. The second hand rests exactly on the twelve, as if it is waiting." }
          ]);
        }
      }
    },

    photograph: {
      id: "photograph", label: "A photograph", prompt: "Look at the photograph",
      x: 62, y: 26, w: 8, h: 10,
      interact: function () {
        var othersVisited = S.visited.filter(function (l) { return l !== "bedroom"; }).length;
        if (hasClue("photo_changed")) {
          showDialogue([
            { t: "The photograph has not changed again. The three figures still watch the camera, and the empty space where the father stood is the loudest thing in the room." }
          ]);
        } else if (S.photoSeen && othersVisited >= 2) {
          addClue("photo_changed");
          setEvent("photo_changed");
          AudioManager.play("whisper");
          showDialogue([
            { t: "The photograph has changed." },
            { t: "The father is gone. The three who remain have turned toward the camera, and one of them is holding a key you have not seen before." }
          ], {
            choices: [
              { label: "It was not like this before.", run: function () { addChoice("photo_doubt"); adjustState("curiosity", 6); adjustState("fear", 3); } },
              { label: "You must be tired.", run: function () { addChoice("photo_believe"); adjustState("fear", 4); } }
            ]
          });
        } else {
          S.photoSeen = true;
          saveGame();
          showDialogue([
            { t: "A photograph in a thin black frame: four people on a porch. The father's face is soft, slightly out of focus, as if he moved when the shutter fell." }
          ], {
            choices: [
              { label: "Something is wrong with it.", run: function () { addChoice("photo_doubt"); adjustState("curiosity", 4); } },
              { label: "Just a photograph.", run: function () { addChoice("photo_believe"); } }
            ]
          });
        }
      }
    },

    door_hall: {
      id: "door_hall", label: "The bedroom door", prompt: "Open the door",
      x: 86, y: 34, w: 10, h: 22,
      interact: function () {
        AudioManager.play("door");
        showDialogue([
          { t: "The bedroom door is ajar, which you do not remember leaving." }
        ], { after: function () { goTo("hallway"); } });
      }
    },

    /* --- Hallway --- */
    door_living: {
      id: "door_living", label: "A door to the living room", prompt: "Enter the living room",
      x: 78, y: 34, w: 11, h: 24,
      interact: function () { goTo("living"); }
    },

    door_spare: {
      id: "door_spare", label: "A slightly open door", prompt: "Look inside",
      x: 20, y: 34, w: 11, h: 24,
      interact: function () {
        setEvent("door_ajar");
        AudioManager.play("door");
        showDialogue([
          { t: "A door stands slightly open to a room you do not remember. Inside: a single chair, facing the wall." }
        ], {
          choices: [
            { label: "Step closer.", run: function () { addChoice("look_spare"); adjustState("fear", 5); showDialogue([{ t: "The chair is warm, as if someone only just left it." }]); } },
            { label: "Leave it be.", run: function () { addChoice("leave_spare"); } }
          ]
        });
      }
    },

    door_basement: {
      id: "door_basement", label: "The basement door", prompt: "Try the basement door",
      x: 40, y: 40, w: 10, h: 18,
      interact: function () {
        if (hasItem("basement_key")) {
          AudioManager.play("door");
          showDialogue([
            { t: "The brass key turns in the basement lock without a sound." }
          ], { after: function () { goTo("basement"); } });
        } else {
          showDialogue([
            { t: "The basement door is shut. A brass lock glints in the dark." },
            { t: "It is locked. The key is not here." }
          ]);
        }
      }
    },

    stairs: {
      id: "stairs", label: "A staircase going up", prompt: "Look at the stairs",
      x: 30, y: 24, w: 12, h: 18,
      interact: function () {
        if (hasClue("footsteps")) {
          showDialogue([
            { t: "The staircase ends at a wall. But somewhere above it, a floorboard settles under a weight you cannot see." }
          ]);
        } else {
          addClue("footsteps");
          setEvent("footsteps");
          AudioManager.play("footsteps");
          showDialogue([
            { t: "There is no upstairs. The staircase ends at a wall where a second floor should be." },
            { t: "But you hear footsteps above - measured, unhurried, crossing a room that does not exist." }
          ], {
            choices: [
              { label: "Listen.", run: function () { addChoice("listen_upstairs"); adjustState("curiosity", 5); } },
              { label: "Move on.", run: function () { addChoice("ignore_upstairs"); adjustState("fear", 4); } }
            ]
          });
        }
      }
    },

    telephone: {
      id: "telephone", label: "A telephone", prompt: "Look at the telephone",
      x: 60, y: 46, w: 8, h: 8,
      interact: function () {
        if (hasClue("phone_digit")) {
          showDialogue([
            { t: "The telephone is silent now. The rotary dial is still stuck on 9." }
          ]);
        } else if (S.events.phone) {
          addClue("phone_digit");
          showDialogue([
            { t: "You look again. The rotary dial is stuck on the number 9." }
          ]);
        } else {
          setEvent("phone");
          AudioManager.play("telephone");
          showDialogue([
            { t: "The telephone rings once - a single, dry ring - and then the hallway is quiet again." }
          ], {
            choices: [
              {
                label: "Answer it.",
                run: function () {
                  addChoice("phone_answer");
                  adjustState("trust", 3);
                  AudioManager.play("whisper");
                  showDialogue([
                    { t: "You lift the receiver. There is no dial tone. Only breathing, slow and patient, then a click." },
                    { t: "Before you set it down, you notice the rotary dial is stuck on the number 9." }
                  ], { after: function () { addClue("phone_digit"); } });
                }
              },
              {
                label: "Let it ring out.",
                run: function () {
                  addChoice("phone_ignore");
                  adjustState("fear", 5);
                  showDialogue([
                    { t: "You do not move. The silence after the ring is worse than the ring." },
                    { t: "Later, you notice the rotary dial is stuck on the number 9." }
                  ], { after: function () { addClue("phone_digit"); } });
                }
              }
            ]
          });
        }
      }
    },

    mirror: {
      id: "mirror", label: "A crooked mirror", prompt: "Look in the mirror",
      x: 88, y: 24, w: 8, h: 13,
      interact: function () {
        if (hasClue("mirror")) {
          showDialogue([
            { t: "Your reflection is still a half-second late. It always settles just after you do." }
          ]);
        } else {
          addClue("mirror");
          showDialogue([
            { t: "The mirror hangs slightly crooked. Your reflection is a half-second late - you see it settle after you do." }
          ], {
            choices: [
              {
                label: "Look closer.",
                run: function () {
                  addChoice("mirror_look");
                  adjustState("memory", 6);
                  showDialogue([
                    { t: "The reflection is yours, except the eyes are watching the hallway behind you, not you." }
                  ]);
                }
              },
              { label: "Turn away.", run: function () { addChoice("mirror_away"); adjustState("fear", 3); } }
            ]
          });
        }
      }
    },

    front_door: {
      id: "front_door", label: "The front door", prompt: "Go to the front door",
      x: 50, y: 22, w: 12, h: 22,
      interact: function () {
        showDialogue([
          { t: "The front door. The night outside is a color you cannot name." }
        ], {
          choices: [
            {
              label: "Leave the house.",
              run: function () {
                showDialogue([
                  { t: "Are you sure? The last room is still shut." }
                ], {
                  choices: [
                    { label: "Walk out into the night.", run: function () { endGame("escape"); } },
                    { label: "Stay a little longer.", run: function () { addChoice("stay"); } }
                  ]
                });
              }
            },
            { label: "Step back.", run: function () { addChoice("step_back"); } }
          ]
        });
      }
    },

    /* --- Living room --- */
    painting: {
      id: "painting", label: "A painting", prompt: "Study the painting",
      x: 26, y: 26, w: 10, h: 13,
      interact: function () {
        addClue("painting");
        showDialogue([
          { t: "A painting of four figures seated at a long table. In the lower corner, the painter has signed only the number 4." }
        ]);
      }
    },

    lamp_living: {
      id: "lamp_living", label: "A guttering lamp", prompt: "Watch the lamp",
      x: 88, y: 40, w: 8, h: 12,
      interact: function () {
        triggerFlicker();
        showDialogue([
          { t: "The light will not stay still. It flickers at the edge of your sight, like a memory trying to surface." }
        ]);
      }
    },

    door_kitchen: {
      id: "door_kitchen", label: "A door to the kitchen", prompt: "Enter the kitchen",
      x: 62, y: 40, w: 10, h: 20,
      interact: function () { goTo("kitchen"); }
    },

    door_study: {
      id: "door_study", label: "A door to the study", prompt: "Enter the study",
      x: 12, y: 40, w: 10, h: 20,
      interact: function () { goTo("study"); }
    },

    /* --- Kitchen --- */
    calendar: {
      id: "calendar", label: "An old calendar", prompt: "Look at the calendar",
      x: 15, y: 28, w: 9, h: 12,
      interact: function () {
        addClue("calendar");
        showDialogue([
          { t: "The first day of the month is circled in red. The page has not been turned in a very long time." }
        ]);
      }
    },

    back_door: {
      id: "back_door", label: "The back door", prompt: "Try the back door",
      x: 86, y: 36, w: 10, h: 22,
      interact: function () {
        showDialogue([
          { t: "The back door is locked from the outside. The keyhole is dark, and the darkness seems to be looking back." }
        ]);
      }
    },

    /* --- Study --- */
    notebook: {
      id: "notebook", label: "A notebook", prompt: "Read the notebook",
      x: 45, y: 36, w: 8, h: 8,
      interact: function () {
        addClue("notebook");
        showDialogue([
          { t: "A notebook lies open on the desk. The last entry is seven summers old." },
          { t: "Beneath it, in fading pencil: kitchen, hallway, living room, study." }
        ]);
      }
    },

    drawer: {
      id: "drawer", label: "A locked drawer", prompt: "Open the drawer",
      x: 44, y: 46, w: 10, h: 8,
      interact: function () {
        if (S.solved.drawer) {
          showDialogue([
            { t: "The drawer is empty now, except for a faint brass-colored mark where the key used to lie." }
          ]);
        } else {
          openDrawerPuzzle();
        }
      }
    },

    photo_wall: {
      id: "photo_wall", label: "Photographs on the wall", prompt: "Examine the photographs",
      x: 68, y: 26, w: 9, h: 13,
      interact: function () {
        if (S.solved.photo) {
          showDialogue([
            { t: "The photographs are in order now. Behind the frame, the hidden compartment is empty." }
          ]);
        } else {
          openPhotoPuzzle();
        }
      }
    },

    door_living_back: {
      id: "door_living_back", label: "The study door", prompt: "Return to the living room",
      x: 88, y: 40, w: 10, h: 20,
      interact: function () { goTo("living"); }
    },

    /* --- Basement --- */
    steps_basement: {
      id: "steps_basement", label: "Worn steps", prompt: "Look at the steps",
      x: 20, y: 30, w: 14, h: 24,
      interact: function () {
        showDialogue([
          { t: "The steps are worn in the middle, by feet you cannot account for. Above you, in the hallway you just left, the footsteps have started again." }
        ]);
      }
    },

    last_door: {
      id: "last_door", label: "The last room", prompt: "Approach the last room",
      x: 62, y: 34, w: 14, h: 30,
      interact: function () {
        showDialogue([
          { t: "At the end of the basement is a door you have always known was there. The last room." },
          { t: "The house is suddenly, completely silent - as if it is holding its breath." }
        ], {
          choices: [
            {
              label: "Open the door.",
              run: function () {
                if (hasItem("last_room_key")) {
                  AudioManager.play("door");
                  openFinalRoom();
                } else {
                  showDialogue([
                    { t: "It is locked. The lock is iron and very old." },
                    { t: "The key is somewhere the photographs watch over." }
                  ]);
                }
              }
            },
            {
              label: "Listen at the door.",
              run: function () {
                addChoice("listen_door");
                adjustState("fear", 4);
                showDialogue([
                  { t: "There is no sound on the other side. No breath, no wind, no settling. Nothing." }
                ]);
              }
            },
            { label: "Turn back.", run: function () { goTo("hallway"); } }
          ]
        });
      }
    }
  };

  /* ==========================================================================
     9. PUZZLES
     ======================================================================== */

  /* --- Drawer code (1947) --- */
  var drawerEntry = "";

  function openDrawerPuzzle() {
    drawerEntry = "";
    updateDrawerDisplay();
    el("drawer-hint").textContent = "Four marks. The house remembers a number.";
    el("drawer-hint").classList.remove("is-warn");
    var keypad = el("drawer-keypad");
    keypad.innerHTML = "";
    var keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
    keys.forEach(function (k) {
      var b = document.createElement("button");
      b.className = "keypad-key";
      b.type = "button";
      b.textContent = k;
      b.addEventListener("click", function () { pressDrawerKey(k); });
      keypad.appendChild(b);
    });
    var clear = document.createElement("button");
    clear.className = "keypad-key is-wide";
    clear.type = "button";
    clear.textContent = "Clear";
    clear.addEventListener("click", function () { drawerEntry = ""; updateDrawerDisplay(); });
    keypad.appendChild(clear);
    var zero = document.createElement("button");
    zero.className = "keypad-key";
    zero.type = "button";
    zero.textContent = "0";
    zero.addEventListener("click", function () { pressDrawerKey("0"); });
    keypad.appendChild(zero);

    openPanel("panel-drawer");
  }

  function pressDrawerKey(k) {
    if (drawerEntry.length >= 4) return;
    drawerEntry += k;
    updateDrawerDisplay();
  }

  function updateDrawerDisplay() {
    var spans = el("drawer-display").querySelectorAll("span");
    spans.forEach(function (s, i) {
      var ch = drawerEntry[i] || "_";
      s.textContent = ch;
      s.classList.toggle("is-filled", !!drawerEntry[i]);
    });
  }

  function confirmDrawer() {
    if (drawerEntry.length < 4) {
      el("drawer-hint").textContent = "Four digits. The notebook tells you the order.";
      el("drawer-hint").classList.add("is-warn");
      return;
    }
    if (drawerEntry === DRAWER_CODE) {
      S.solved.drawer = true;
      S.drawerAttempts = 0;
      addInventory("basement_key");
      addClue("basement_key");
      closeAllPanels();
      showDialogue([
        { t: "The drawer opens with a soft click." },
        { t: "Inside: a small brass key, and nothing else. The key is cold, and it fits the basement door." }
      ]);
    } else {
      S.drawerAttempts += 1;
      saveGame();
      var hint = "The drawer will not move. That is not it.";
      if (S.drawerAttempts >= 2) hint = drawerMissingHint();
      el("drawer-hint").textContent = hint;
      el("drawer-hint").classList.add("is-warn");
      drawerEntry = "";
      updateDrawerDisplay();
    }
  }

  function drawerMissingHint() {
    var missing = DIGIT_ORDER.filter(function (clueId) { return !hasClue(clueId); });
    if (!missing.length) {
      return "You have all four marks. The notebook gives the order: kitchen, hallway, living room, study.";
    }
    var parts = missing.map(function (id) { return DIGIT_HINT_LOC[id]; });
    return "You are missing a mark. Look again at " + parts.join(", ") + ".";
  }

  /* --- Photograph order --- */
  var PHOTOS = [
    { id: "photo_1947", year: "1947", title: "The house, finished", detail: "New paint, a clean porch. Dust already gathers on the sill." },
    { id: "photo_1951", year: "1951", title: "The family", detail: "Four chairs at the table, five names on the back of the frame." },
    { id: "photo_1963", year: "1963", title: "The birthday", detail: "Eleven candles on the cake. It should have been twelve." },
    { id: "photo_1972", year: "?", title: "The last photograph", detail: "The last room, its door ajar. In the glass, a clock reads 2:13." }
  ];
  var PHOTO_ORDER = ["photo_1947", "photo_1951", "photo_1963", "photo_1972"];

  var photoPlaced = [];
  var photoTrayIds = [];

  function openPhotoPuzzle() {
    photoPlaced = [null, null, null, null];
    photoTrayIds = shuffle(PHOTOS.map(function (p) { return p.id; }));
    el("photo-hint").textContent = "Arrange the photographs in the order they were taken.";
    el("photo-hint").classList.remove("is-warn");
    renderPhotoPuzzle();
    openPanel("panel-photo");
  }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function renderPhotoPuzzle() {
    var slots = el("photo-slots");
    slots.innerHTML = "";
    for (var i = 0; i < 4; i++) {
      var slot = document.createElement("button");
      slot.className = "photo-slot";
      slot.type = "button";
      if (photoPlaced[i]) {
        var p = photoById(photoPlaced[i]);
        slot.classList.add("is-filled");
        slot.textContent = (i + 1) + ". " + p.title;
        slot.addEventListener("click", (function (idx) {
          return function () {
            photoTrayIds.push(photoPlaced[idx]);
            photoPlaced[idx] = null;
            renderPhotoPuzzle();
          };
        })(i));
      } else {
        slot.textContent = (i + 1) + ". (empty)";
      }
      slots.appendChild(slot);
    }

    var tray = el("photo-tray");
    tray.innerHTML = "";
    photoTrayIds.forEach(function (id) {
      var p = photoById(id);
      var card = document.createElement("button");
      card.className = "photo-card";
      card.type = "button";
      card.innerHTML = '<span class="photo-year">' + p.year + "</span> - " + escapeHtml(p.title) + "<br>" + escapeHtml(p.detail);
      card.addEventListener("click", function () {
        var slotIdx = photoPlaced.indexOf(null);
        if (slotIdx === -1) return;
        photoPlaced[slotIdx] = id;
        photoTrayIds = photoTrayIds.filter(function (x) { return x !== id; });
        renderPhotoPuzzle();
      });
      tray.appendChild(card);
    });
  }

  function photoById(id) {
    for (var i = 0; i < PHOTOS.length; i++) if (PHOTOS[i].id === id) return PHOTOS[i];
    return { id: id, year: "?", title: id, detail: "" };
  }

  function confirmPhoto() {
    if (photoPlaced.indexOf(null) !== -1) {
      el("photo-hint").textContent = "Place all four photographs before you confirm.";
      el("photo-hint").classList.add("is-warn");
      return;
    }
    var correct = photoPlaced.every(function (id, i) { return id === PHOTO_ORDER[i]; });
    if (correct) {
      S.solved.photo = true;
      S.photoAttempts = 0;
      addClue("photo_213");
      addInventory("last_room_key");
      addClue("last_room_key");
      closeAllPanels();
      showDialogue([
        { t: "The photographs fall into order: 1947, 1951, 1963, then the last." },
        { t: "In the last photograph, the clock reads 2:13, and the door to the last room stands open." },
        { t: "A compartment clicks open behind the frame. Inside: an iron key." }
      ]);
    } else {
      S.photoAttempts += 1;
      saveGame();
      var hint = "The order is wrong. The photographs shift under your hand.";
      if (S.photoAttempts >= 2) hint = "Three photographs are dated. The last one has no date - but it is the last.";
      el("photo-hint").textContent = hint;
      el("photo-hint").classList.add("is-warn");
    }
  }

  /* ==========================================================================
     10. ENDINGS
     ======================================================================== */

  function canTrueEnding() {
    return S.solved.drawer &&
      S.solved.photo &&
      hasClue("note") &&
      hasClue("clock_moved") &&
      hasClue("photo_213") &&
      hasChoice("mirror_look") &&
      hasChoice("phone_answer") &&
      hasChoice("photo_doubt");
  }

  function openFinalRoom() {
    S.scene = "final";
    if (S.visited.indexOf("final") === -1) S.visited.push("final");
    saveGame();
    AudioManager.silence();
    document.body.classList.add("dim-room");
    renderScene("final");
    showFinalRoomDialogue();
  }

  function showFinalRoomDialogue() {
    showDialogue([
      { t: "You open the last room." },
      { t: "It is your bedroom." },
      { t: "The same note. The same clock, stopped at 2:13. The same photograph - except now there is only one figure in it, and it is you." },
      { t: "You have been here before. Each time, you open the last room or you do not, and the house begins again at 2:13." },
      { t: "The note is in your own hand because the last one to leave it was you." }
    ], { after: finalChoices });
  }

  function finalChoices() {
    var lines = [];
    var choices = [];
    if (canTrueEnding()) {
      choices.push({
        label: "Set the clock to 2:13 and wait for it to move.",
        run: function () { endGame("true_213"); }
      });
    } else {
      lines.push({ t: "There is something about 2:13 you have not yet understood. The bedroom clock, the photographs, the drawer, the moments you looked away from." });
    }
    choices.push({ label: "Sit in the chair and remember.", run: function () { endGame("memory"); } });
    choices.push({ label: "Step inside and close the door behind you.", run: function () { endGame("last_room"); } });
    choices.push({ label: "Take the key and stay, to keep the house.", run: function () { endGame("house"); } });
    lines.push({ t: "The room waits." });
    showDialogue(lines, { choices: choices });
  }

  function endGame(id) {
    var ending = ENDINGS[id];
    if (!ending) return;
    closeDialogue();
    closeAllPanels();
    if (window.LastRoomBridge) { window.LastRoomBridge._notifyStopped(); }
    AudioManager.silence();
    document.body.classList.remove("dim-room");
    if (endingsUnlocked[id] !== true) {
      endingsUnlocked[id] = true;
      saveEndings();
    }
    el("ending-kicker").textContent = ending.kicker;
    el("ending-title").textContent = ending.name;
    el("ending-tagline").textContent = ending.tagline;
    el("ending-body").textContent = ending.body;
    setScreen("ending-screen");
  }

  function renderGallery() {
    var list = el("endings-list");
    list.innerHTML = "";
    var order = ["escape", "house", "memory", "last_room", "true_213"];
    order.forEach(function (id) {
      var ending = ENDINGS[id];
      var unlocked = !!endingsUnlocked[id];
      var item = document.createElement("li");
      item.className = "ending-item " + (unlocked ? "is-unlocked" : "is-locked");
      var name = document.createElement("span");
      name.className = "ending-name";
      name.textContent = unlocked ? ending.name : "???";
      var desc = document.createElement("span");
      desc.className = "ending-desc";
      desc.textContent = unlocked ? ending.desc : "Locked. Play to reveal.";
      item.appendChild(name);
      item.appendChild(desc);
      if (id === "true_213" && unlocked) {
        var badge = document.createElement("span");
        badge.className = "ending-true-badge";
        badge.textContent = "TRUE";
        item.appendChild(badge);
      }
      list.appendChild(item);
    });
  }

  /* ==========================================================================
     11. CLUES PANEL
     ======================================================================== */

  function renderClueCount() {
    el("clue-count").textContent = S ? S.clues.length : 0;
  }

  function renderClues() {
    var list = el("clues-list");
    var hint = el("clues-hint");
    list.innerHTML = "";
    if (!S || !S.clues.length) {
      hint.textContent = "You have not noticed anything yet. Look closely.";
      return;
    }
    hint.textContent = S.clues.length + " thing" + (S.clues.length === 1 ? "" : "s") + " noticed so far.";
    S.clues.forEach(function (id) {
      var c = CLUES[id];
      if (!c) return;
      var item = document.createElement("li");
      item.className = "clue-item";
      var title = document.createElement("span");
      title.className = "clue-title";
      title.textContent = c.title;
      var detail = document.createElement("span");
      detail.className = "clue-detail";
      detail.textContent = c.detail;
      item.appendChild(title);
      item.appendChild(detail);
      list.appendChild(item);
    });
  }

  /* ==========================================================================
     12. PANELS
     ======================================================================== */

  var panelStack = [];

  function openPanel(id) {
    closeAllPanels();
    el("panel-backdrop").hidden = false;
    var panel = el(id);
    show(panel);
    panelStack.push(id);
    var focusTarget = panel.querySelector("[data-autofocus]");
    if (focusTarget) focusTarget.focus();
  }

  function closeTopPanel() {
    var id = panelStack.pop();
    if (id) hide(el(id));
    if (!panelStack.length) el("panel-backdrop").hidden = true;
  }

  function closeAllPanels() {
    panelStack.forEach(function (id) { hide(el(id)); });
    panelStack = [];
    el("panel-backdrop").hidden = true;
  }

  function openPause() {
    if (S && S.scene) openPanel("panel-pause");
  }

  /* ==========================================================================
     13. SETTINGS / MUTE / MOTION
     ======================================================================== */

  function applySettings() {
    el("volume-slider").value = String(settings.volume);
    AudioManager.setVolume(settings.volume / 100);
    AudioManager.setMuted(settings.muted);
    updateMuteButton();
    updateMotionButton();
    document.body.classList.toggle("reduced-motion", settings.reducedMotion);
  }

  function updateMuteButton() {
    el("mute-label").textContent = settings.muted ? "SOUND OFF" : "SOUND ON";
    el("mute-toggle").textContent = "Mute: " + (settings.muted ? "ON" : "OFF");
    el("mute-toggle").setAttribute("aria-pressed", settings.muted ? "true" : "false");
  }

  function updateMotionButton() {
    el("motion-toggle").textContent = "Reduced motion: " + (settings.reducedMotion ? "ON" : "OFF");
    el("motion-toggle").setAttribute("aria-pressed", settings.reducedMotion ? "true" : "false");
  }

  function toggleMute() {
    settings.muted = !settings.muted;
    saveSettings();
    applySettings();
  }

  function toggleMotion() {
    settings.reducedMotion = !settings.reducedMotion;
    saveSettings();
    applySettings();
  }

  /* ==========================================================================
     14. START / RESTART / RESET
     ======================================================================== */

  var gameStarted = false;

  function begin() {
    var saved = loadGame();
    if (saved && saved.started) {
      S = saved;
      resumeGame();
    } else {
      startNewStory();
    }
  }

  function startNewStory() {
    S = freshState();
    S.started = true;
    S.visited = ["bedroom"];
    saveGame();
    gameStarted = true;
    closeAllPanels();
    document.body.classList.remove("dim-room");
    setScreen("game-screen");
    renderScene("bedroom");
    AudioManager.unlock();
    window.LastRoomBridge._notifyStarted("bedroom");
    renderClueCount();
    showDialogue([
      { t: "You wake at 2:13 AM." },
      { t: "The room is cold in the way rooms are cold before dawn. Moonlight lies across the floor in a long gray strip." },
      { t: "On the nightstand, a note is folded once. It is written in your own hand." }
    ]);
  }

  function resumeGame() {
    gameStarted = true;
    closeAllPanels();
    document.body.classList.remove("dim-room");
    setScreen("game-screen");
    renderScene(S.scene);
    AudioManager.unlock();
    if (window.LastRoomBridge) { window.LastRoomBridge._notifyStarted(S.scene); }
    renderClueCount();
    if (S.scene === "basement") document.body.classList.add("dim-room");
    if (S.scene === "final") {
      document.body.classList.add("dim-room");
      showFinalRoomDialogue();
    }
  }

  function restartStory() {
    if (S && !confirm("Restart the story? Your current progress will be cleared, but unlocked endings are kept.")) return;
    clearProgress();
    S = null;
    closeAllPanels();
    gameStarted = false;
    if (window.LastRoomBridge) { window.LastRoomBridge._notifyStopped(); }
    setScreen("title-screen");
    updateCoverSaveNote();
  }

  function resetAllProgress() {
    if (!confirm("Reset all progress? This clears your story, your unlocked endings, and everything saved on this device.")) return;
    clearAllProgress();
    S = null;
    closeAllPanels();
    gameStarted = false;
    if (window.LastRoomBridge) { window.LastRoomBridge._notifyStopped(); }
    setScreen("title-screen");
    updateCoverSaveNote();
  }

  function updateCoverSaveNote() {
    var note = el("cover-save-note");
    var saved = loadGame();
    if (saved && saved.started) {
      note.textContent = "A story is in progress. BEGIN will continue where you left off.";
      show(note);
    } else {
      note.textContent = "";
      hide(note);
    }
  }

  /* ==========================================================================
     15. PARALLAX AND POINTER
     ======================================================================== */

  var parallaxArmed = false;

  function isTouch() {
    return window.matchMedia && window.matchMedia("(hover: none)").matches;
  }

  function armParallax() {
    if (isTouch() || reducedMotionActive()) return;
    var stage = el("stage");
    stage.addEventListener("pointermove", onPointerMove);
  }

  function onPointerMove(e) {
    var stage = el("stage");
    var art = el("scene-art");
    if (!art) return;
    var rect = stage.getBoundingClientRect();
    var x = (e.clientX - rect.left) / rect.width - 0.5;
    var y = (e.clientY - rect.top) / rect.height - 0.5;
    art.style.setProperty("--px", String(x));
    art.style.setProperty("--py", String(y));
  }

  /* ==========================================================================
     16. KEYBOARD SUPPORT
     ======================================================================== */

  document.addEventListener("keydown", function (e) {
    var t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;

    if (panelStack.length) {
      if (e.key === "Escape") { closeTopPanel(); e.preventDefault(); }
      return;
    }

    if (document.body.contains(el("title-screen")) && el("title-screen").classList.contains("is-active")) {
      if (e.key === "Enter") { begin(); e.preventDefault(); }
      return;
    }

    if (document.body.contains(el("ending-screen")) && el("ending-screen").classList.contains("is-active")) {
      if (e.key === "Enter") { toTitleFromEnding(); e.preventDefault(); }
      return;
    }

    if (!el("game-screen").classList.contains("is-active")) return;

    if (dialogueActive) {
      if (choicesVisible && e.key >= "1" && e.key <= "9") {
        selectChoice(parseInt(e.key, 10) - 1);
        e.preventDefault();
      } else if (e.key === "Enter" || e.key === " ") {
        advanceDialogue();
        e.preventDefault();
      } else if (e.key === "Escape") {
        closeDialogue();
      }
      return;
    }

    if (window.LastRoomBridge && window.LastRoomBridge.is3DActive()) {
      if (e.key === "Escape") {
        var pointerLockedNow = !!(document.pointerLockElement || document.webkitPointerLockElement);
        if (!pointerLockedNow) { openPause(); }
      } else if (e.key === "c" || e.key === "C") {
        renderClues(); openPanel("panel-clues");
      }
      return;
    }

    if (e.key === "ArrowRight") { cycleHotspot(1); e.preventDefault(); }
    else if (e.key === "ArrowLeft") { cycleHotspot(-1); e.preventDefault(); }
    else if (e.key === "Enter" || e.key === " ") { activateHotspot(); e.preventDefault(); }
    else if (e.key >= "1" && e.key <= "9") { setActiveHotspot(parseInt(e.key, 10) - 1); }
    else if (e.key === "Escape") { openPause(); }
    else if (e.key === "c" || e.key === "C") { renderClues(); openPanel("panel-clues"); }
  });

  /* ==========================================================================
     17. EVENT WIRING
     ======================================================================== */

  function toTitleFromEnding() {
    S = null;
    gameStarted = false;
    if (window.LastRoomBridge) { window.LastRoomBridge._notifyStopped(); }
    setScreen("title-screen");
    updateCoverSaveNote();
  }

  function wireEvents() {
    el("btn-begin").addEventListener("click", begin);
    el("btn-settings").addEventListener("click", function () { openPanel("panel-settings"); });
    el("btn-credits").addEventListener("click", function () { openPanel("panel-credits"); });
    el("btn-gallery").addEventListener("click", function () { renderGallery(); openPanel("panel-gallery"); });

    el("btn-pause").addEventListener("click", openPause);
    el("btn-clues").addEventListener("click", function () { renderClues(); openPanel("panel-clues"); });
    el("btn-mute").addEventListener("click", toggleMute);

    el("dialogue-skip").addEventListener("click", skipDialogue);
    el("dialogue-card").addEventListener("click", function (e) {
      if (e.target === el("dialogue-skip")) return;
      if (choicesVisible) return;
      advanceDialogue();
    });

    el("volume-slider").addEventListener("input", function (e) {
      settings.volume = parseInt(e.target.value, 10);
      saveSettings();
      AudioManager.setVolume(settings.volume / 100);
      updateMuteButton();
    });
    el("mute-toggle").addEventListener("click", toggleMute);
    el("motion-toggle").addEventListener("click", toggleMotion);

    el("btn-restart").addEventListener("click", restartStory);
    el("btn-reset-all").addEventListener("click", resetAllProgress);

    el("btn-resume").addEventListener("click", function () { closeAllPanels(); });
    el("btn-pause-settings").addEventListener("click", function () { closeAllPanels(); openPanel("panel-settings"); });
    el("btn-pause-gallery").addEventListener("click", function () { renderGallery(); openPanel("panel-gallery"); });
    el("btn-pause-restart").addEventListener("click", restartStory);

    el("btn-end-again").addEventListener("click", function () { startNewStory(); });
    el("btn-end-title").addEventListener("click", toTitleFromEnding);

    el("drawer-confirm").addEventListener("click", confirmDrawer);
    el("photo-confirm").addEventListener("click", confirmPhoto);

    var backdrop = el("panel-backdrop");
    backdrop.addEventListener("click", function () { closeTopPanel(); });

    document.querySelectorAll("[data-close]").forEach(function (b) {
      b.addEventListener("click", function () { closeTopPanel(); });
    });
  }

  /* ==========================================================================
     17b. 3D WORLD BRIDGE (world3d.js)
     Bridges the first-person WebGL layer onto this story without duplicating
     state. world3d.js loads after this file and reads window.LastRoomBridge.
     ======================================================================== */

  var LastRoomBridge = {
    _roomHandlers: [],
    _startedHandlers: [],
    _dialogueHandlers: [],
    _stoppedHandlers: [],
    _threeDActive: false,

    set3DActive: function (active) {
      this._threeDActive = !!active;
      document.body.classList.toggle("is-3d", this._threeDActive);
    },

    is3DActive: function () {
      return this._threeDActive;
    },

    isStarted: function () {
      return gameStarted && !!S && !!S.started;
    },

    getRoom: function () {
      return S ? S.scene : null;
    },

    getObjectPrompt: function (objectId) {
      var o = OBJECTS[objectId];
      if (!o) { return "Examine"; }
      return o.prompt || o.label || "Examine";
    },

    interact: function (objectId) {
      var o = OBJECTS[objectId];
      if (o && typeof o.interact === "function") { o.interact(); }
    },

    enterRoom: function (target) {
      goTo(target);
    },

    onRoomChange: function (cb) { this._roomHandlers.push(cb); },
    onStarted: function (cb) { this._startedHandlers.push(cb); },
    onDialogue: function (cb) { this._dialogueHandlers.push(cb); },
    onStopped: function (cb) { this._stoppedHandlers.push(cb); },

    _notifyRoomChange: function (locId) {
      for (var i = 0; i < this._roomHandlers.length; i++) {
        try { this._roomHandlers[i](locId); } catch (e) { if (window.console) console.error("LastRoomBridge onRoomChange handler failed:", e); }
      }
    },
    _notifyStarted: function (roomId) {
      for (var j = 0; j < this._startedHandlers.length; j++) {
        try { this._startedHandlers[j](roomId); } catch (e) { if (window.console) console.error("LastRoomBridge onStarted handler failed:", e); }
      }
    },
    _notifyDialogue: function (open) {
      for (var k = 0; k < this._dialogueHandlers.length; k++) {
        try { this._dialogueHandlers[k](open); } catch (e) { if (window.console) console.error("LastRoomBridge onDialogue handler failed:", e); }
      }
    },
    _notifyStopped: function () {
      for (var m = 0; m < this._stoppedHandlers.length; m++) {
        try { this._stoppedHandlers[m](); } catch (e) { if (window.console) console.error("LastRoomBridge onStopped handler failed:", e); }
      }
    }
  };

  window.LastRoomBridge = LastRoomBridge;

  /* ==========================================================================
     18. BOOT
     ======================================================================== */

  function boot() {
    applySettings();
    armParallax();
    wireEvents();
    renderClueCount();
    updateCoverSaveNote();
    setScreen("title-screen");
    var focus = document.querySelector("[data-autofocus]");
    if (focus) focus.focus();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
