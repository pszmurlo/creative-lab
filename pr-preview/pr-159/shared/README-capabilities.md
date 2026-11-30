# Shared capability probes

`shared/capabilities.js` provides small, defensive feature probes for Creative Lab experiments.

## Usage

```html
<script src="../shared/capabilities.js"></script>
<script>
  if (!window.labCapabilities.webSerial()) {
    status.textContent = window.labCapabilities.message('webSerial');
  }
</script>
```

## API

- `labCapabilities.all()` returns booleans for known capabilities.
- Individual probes: `audioContext()`, `camera()`, `wakeLock()`, `webSerial()`, `webNFC()`, `webMIDI()`, `offscreenCanvas()`, `webGPU()`, `storage()`, `serviceWorker()`, `filePicker()`.
- `message(key)` returns a human-readable fallback message.

The module is dependency-free and safe when globals are missing.
