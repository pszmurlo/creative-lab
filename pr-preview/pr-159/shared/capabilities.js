// Shared browser capability probes for Creative Lab experiments.
// Dependency-free, defensive, safe to import as a plain script.
(() => {
  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  const has = (obj, prop) => !!obj && prop in obj;
  const nav = g.navigator || {};
  const doc = g.document || {};

  function safe(fn, fallback = false) {
    try { return !!fn(); } catch { return fallback; }
  }

  function audioContext() {
    return safe(() => has(g, 'AudioContext') || has(g, 'webkitAudioContext'));
  }

  function camera() {
    return safe(() => !!(nav.mediaDevices && nav.mediaDevices.getUserMedia));
  }

  function wakeLock() {
    return safe(() => !!(nav.wakeLock && nav.wakeLock.request));
  }

  function webSerial() {
    return safe(() => has(nav, 'serial'));
  }

  function webNFC() {
    return safe(() => has(g, 'NDEFReader'));
  }

  function webMIDI() {
    return safe(() => !!(nav.requestMIDIAccess));
  }

  function offscreenCanvas() {
    return safe(() => has(g, 'OffscreenCanvas'));
  }

  function webGPU() {
    return safe(() => !!(nav.gpu && nav.gpu.requestAdapter));
  }

  function storage() {
    return safe(() => {
      const k = '__lab_cap_test__';
      g.localStorage.setItem(k, '1');
      g.localStorage.removeItem(k);
      return true;
    });
  }

  function serviceWorker() {
    return safe(() => !!(nav.serviceWorker && g.isSecureContext));
  }

  function filePicker() {
    return safe(() => has(g, 'showOpenFilePicker'));
  }

  function all() {
    return {
      audioContext: audioContext(),
      camera: camera(),
      wakeLock: wakeLock(),
      webSerial: webSerial(),
      webNFC: webNFC(),
      webMIDI: webMIDI(),
      offscreenCanvas: offscreenCanvas(),
      webGPU: webGPU(),
      storage: storage(),
      serviceWorker: serviceWorker(),
      filePicker: filePicker(),
    };
  }

  const messages = {
    audioContext: 'Web Audio is not available in this browser.',
    camera: 'Camera access is not available in this browser.',
    wakeLock: 'Screen Wake Lock is not available in this browser.',
    webSerial: 'Web Serial is not available. Try Chrome/Edge on desktop with a supported device.',
    webNFC: 'Web NFC is not available. Try Chrome on Android.',
    webMIDI: 'Web MIDI is not available in this browser.',
    offscreenCanvas: 'OffscreenCanvas is not available in this browser.',
    webGPU: 'WebGPU is not available in this browser.',
    storage: 'Local storage is unavailable. Changes may not be saved in this browser.',
    serviceWorker: 'Service workers are unavailable. Offline install features need a secure context.',
    filePicker: 'File picker API is unavailable; file input fallback can be used.',
  };

  function message(key) { return messages[key] || 'This feature is not available in this browser.'; }

  g.labCapabilities = { has: safe, all, message, messages, audioContext, camera, wakeLock, webSerial, webNFC, webMIDI, offscreenCanvas, webGPU, storage, serviceWorker, filePicker };
})();
